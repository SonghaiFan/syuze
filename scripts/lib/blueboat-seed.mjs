import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const root = process.cwd();
const fixtureRoot = resolve(root, "fixtures/demo/chen-yuanzhou");
const pack = JSON.parse(readFileSync(resolve(root, "src/domain/demo/blueboat.json"), "utf8"));
const manifest = {...pack, items: pack.assets};
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
function stableId(value) {
  const hex = digest(value);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
function result(response, label) {
  if (response.error) throw new Error(`${label} failed (${response.error.code || response.error.status || "unknown"}).`);
  return response.data;
}
function row(response, label) {
  const data = result(response, label);
  const value = Array.isArray(data) ? data[0] : data;
  if (!value?.id) throw new Error(`${label} returned no record.`);
  return value;
}
function loadFiles() {
  if (manifest.fictional !== true) throw new Error("Only explicitly fictional demo packs are accepted.");
  return manifest.items.map((item) => {
    if (item.kind === "text") return item;
    const path = resolve(fixtureRoot, item.file);
    if (!path.startsWith(fixtureRoot + sep)) throw new Error("Demo media must stay inside the fixture pack.");
    const bytes = readFileSync(path);
    if (bytes.length <= 44 || bytes.length > 50 * 1024 * 1024) throw new Error(`Invalid demo file: ${item.file}`);
    let durationMs = null;
    if (item.kind === "audio") {
      if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") throw new Error("Demo audio must be PCM WAV.");
      let byteRate = 0, dataBytes = 0;
      for (let offset = 12; offset + 8 <= bytes.length;) {
        const tag = bytes.toString("ascii", offset, offset + 4), size = bytes.readUInt32LE(offset + 4);
        if (offset + 8 + size > bytes.length) throw new Error("Truncated WAV.");
        if (tag === "fmt " && size >= 16) byteRate = bytes.readUInt32LE(offset + 16);
        if (tag === "data") dataBytes += size;
        offset += 8 + size + (size % 2);
      }
      if (!byteRate || !dataBytes) throw new Error("Demo speech contains no audio samples.");
      durationMs = Math.round(dataBytes / byteRate * 1000);
    }
    return { ...item, bytes, sha256: digest(bytes), durationMs };
  });
}
async function seedItem(client, projectId, folder, prompt, item) {
  const captureId = stableId(`${manifest.id}:${projectId}:${item.key}:capture`);
  row(await client.rpc("create_capture", {
    target_project: projectId, capture_id: captureId, target_prompt: prompt.id,
    content: item.kind === "text" ? item.text : "", media_count: item.kind === "text" ? 0 : 1,
    capture_time: manifest.capturedAt,
  }), "Saving demo capture");
  if (item.kind === "text") return;
  const mediaId = stableId(`${manifest.id}:${projectId}:${item.key}:media`);
  const asset = row(await client.rpc("create_asset", {
    target_project: projectId, asset_kind: item.kind, capture_id: mediaId, asset_title: item.title,
    context: { capture_id: captureId, prompt_id: prompt.id, folder_id: folder.id, media_position: 0, demo_seed: manifest.id, synthetic: true },
    capture_time: manifest.capturedAt,
  }), "Preparing demo original");
  const objectKey = `${projectId}/${asset.id}/original`;
  const original = result(await client.from("asset_files").select("sha256,state").eq("asset_id", asset.id).eq("variant", "original").maybeSingle(), "Reading original receipt");
  if (original && original.sha256 !== item.sha256) throw new Error("Existing demo original differs; use a new seed version.");
  if (!original) {
    const upload = await client.storage.from("fabula-assets").upload(objectKey, item.bytes, { contentType: item.mime, upsert: false });
    if (upload.error) {
      // A previous interrupted seed may already have uploaded the same immutable file.
      const recovered = result(await client.storage.from("fabula-assets").download(objectKey), "Recovering demo upload");
      if (digest(Buffer.from(await recovered.arrayBuffer())) !== item.sha256) throw new Error("Stored original differs from the demo fixture.");
    }
  }
  result(await client.rpc("complete_asset_upload", {
    target_asset: asset.id, target_object_key: objectKey, file_mime: item.mime,
    file_bytes: item.bytes.length, file_sha256: item.sha256, audio_duration_ms: item.durationMs,
  }), "Verifying demo upload");
  result(await client.rpc("attach_capture_media", { target_capture: captureId, media_capture_id: mediaId, media_position: 0 }), "Linking demo original");
  const downloaded = result(await client.storage.from("fabula-assets").download(objectKey), "Checking stored original");
  if (digest(Buffer.from(await downloaded.arrayBuffer())) !== item.sha256) throw new Error("Demo original hash check failed.");
}

export async function seedBlueboat(client, mode) {
 const files=loadFiles();

  // "personal": the account's own project (what signing in opens). "start"/"example": separate demo projects.
  const projectId=mode==="personal"?row(await client.rpc("create_personal_project",{project_title:"Fabula Family Memories"}),"Demo workspace").id:result(await client.rpc("prepare_demo_project",{mode}),"Demo workspace");
  result(await client.rpc("ensure_development_table",{target_project:projectId}),"Folders");
  if(mode!=="personal")result(await client.rpc("prepare_development_demo",{target_project:projectId}),"Demo table");
  const folders=result(await client.from("folders").select("*").eq("project_id",projectId),"Folders");
  const folder=key=>{const f=folders.find(f=>f.step_key===key);if(!f)throw Error("Unknown folder "+key);return f;};
  const id=key=>stableId(`${pack.id}:${projectId}:${key}`);
  const prompts=new Map();
  for(const item of files){
   const f=folder(item.folder);
   if(!prompts.has(f.id))prompts.set(f.id,row(await client.rpc("save_interview_prompt",{target_folder:f.id,question_text:"What do you remember about this?",question_source:"fallback"}),"Prompt"));
   await seedItem(client,projectId,f,prompts.get(f.id),item);
  }
  const media=result(await client.from("capture_media").select("capture_id,asset_id").eq("project_id",projectId),"Media");
  const layouts=result(await client.from("capture_item_layouts").select("*").eq("project_id",projectId),"Layouts");
  const arrangements=[];
  for(const [index,item] of files.entries()){
   const captureId=id(item.key+":capture"), itemKey=item.kind==="text"?"note":media.find(m=>m.capture_id===captureId).asset_id;
   if(layouts.some(l=>l.capture_id===captureId&&l.item_key===itemKey))continue;
   const fragment=pack.fragments.find(f=>f.sources.includes(item.key));
   const f=folder(item.folder);
   // Start: independent captures scattered on the board, in no folder. Sorting them into folders and stacks is the visitor's.
   const loose=mode!=="example",groupIndex=pack.fragments.indexOf(fragment),memberIndex=fragment.sources.indexOf(item.key);
   const target=mode==="example"?folder(files.find(a=>a.key===fragment.sources[0]).folder):f;
   const position=mode==="example"?groupIndex:index;
   arrangements.push({captureId,itemKey,version:0,folderId:loose?null:target.id,
    x:loose?-1450+(groupIndex%2)*680+(memberIndex%2)*270+(index%3-1)*24:(position%3)*290,
    y:loose?80+Math.floor(groupIndex/2)*460+Math.floor(memberIndex/2)*210+(index%4-1)*18:Math.floor(position/3)*250,
    parentStack:mode==="example"?id("stack:"+fragment.key):null,stackRestore:mode==="example"?{x:(index%4)*290,y:Math.floor(index/4)*250,rotation:0}:null,rotation:loose?(index%5-2)*2:0,zIndex:index+1});
  }
  if(arrangements.length)result(await client.rpc("arrange_capture_items",{target_project:projectId,command_id:crypto.randomUUID(),items:arrangements}),"Arrange originals");
  if(mode==="example"){
   let nodes=result(await client.from("story_nodes").select("*").eq("project_id",projectId),"Stories");
   for(const item of pack.fragments){
    if(nodes.some(n=>n.id===id(item.key)))continue;
    const sources=item.sources.map(key=>item.kind==="fragment"?{id:id(key+":capture"),itemKeys:[files.find(f=>f.key===key).kind==="text"?"note":media.find(m=>m.capture_id===id(key+":capture")).asset_id]}:{id:id(key),revisionId:nodes.find(n=>n.id===id(key)).adopted_revision_id});
    let n=result(await client.rpc("write_story",{target_project:projectId,command_id:crypto.randomUUID(),payload:{op:"create",id:id(item.key),kind:item.kind,title:item.title,body:item.body,source:"demo",sources,stackId:item.kind==="fragment"?id("stack:"+item.key):undefined,originFolderId:item.originFolder?folder(item.originFolder).id:null}}),"Create "+item.key);
    n=result(await client.rpc("write_story",{target_project:projectId,command_id:crypto.randomUUID(),payload:{op:"move",id:n.id,version:n.version,folderId:null,x:-750+(pack.fragments.indexOf(item)%2)*320,y:180+Math.floor(pack.fragments.indexOf(item)/2)*440}}),"Place story");
    nodes.push(n);
   }

  }
 return projectId;
}
