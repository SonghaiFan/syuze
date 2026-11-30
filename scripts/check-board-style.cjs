const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadSource(relative, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", relative), "utf8");
  if(relative.endsWith(".json"))return JSON.parse(source);
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop:true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", compiled)(name => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if(name.startsWith("@/"))return loadSource("src/"+name.slice(2)+".ts",dependencies);
    if(name.startsWith("."))return loadSource(path.join(path.dirname(relative),name)+(path.extname(name)?"":".ts"),dependencies);
    throw new Error(`Unexpected dependency: ${name}`);
  }, module, module.exports);
  return module.exports;
}

async function main() {
  global.window = { addEventListener() {}, removeEventListener() {} };
  global.Image = class { set src(value) {} };
  let state={items:[]};
  const store={getState:()=>state,setState:update=>{state={...state,...update(state)};},subscribe:()=>()=>{}};
  const persistence=loadSource("src/domain/board/persistence.ts");
  const {createBridge}=loadSource("src/spatial/bridge.ts",{"@/lib/store":{useWhiteboardStore:store},"@/domain/board/persistence":persistence});
  const folders=[{id:"hero",stage:"assets",step_key:"hero",title:"Hero",position:0}];
  const captures=[{id:"capture",folder_id:"hero",x:10,y:20,version:1,note:"Original text",note_asset:{capture_id:"capture",title:"",body:"Original text",version:1,presentation:{}},expected_media:3,layouts:[],media:[
    {asset_id:"photo-a",position:0,kind:"image",url:"photo-a-url"},
    {asset_id:"photo-b",position:1,kind:"image",url:null},
    {asset_id:"voice",position:2,kind:"audio",url:"voice-url"},
  ]}];
  const bridge=createBridge({stories:()=>[],revisions:()=>[],openStory(){},moveStory(){throw Error("Unexpected story move");},actions:()=>({}),phase:()=>"assets",projectTitle:()=>"Regression",folders:()=>folders,captures:()=>captures,openFolders(){},moveFolder(){throw Error("Unexpected folder move");},
    async moveItem(id,key,version,folder_id,x,y){captures[0].layouts.push({capture_id:id,item_key:key,folder_id,x,y,version:version+1});return version+1;}});
  let doc=bridge.read(),raw=doc.items.filter(i=>i.captureId);
  assert.equal(raw.length,4);
  assert.equal(raw.filter(i=>i.type==="image").length,2);
  assert.equal(raw.filter(i=>i.noteType==="voice").length,1);
  assert.equal(raw.find(i=>i.itemKey==="note").text,"Original text");
  assert.ok(raw.filter(i=>i.type==="image").every(i=>!i.audioUrl&&!i.text&&!i.photoCount));
  const photo=raw.find(i=>i.itemKey==="photo-a");photo.x=500;photo.folderId=null;
  await bridge.save(doc);doc=bridge.read();
  assert.equal(doc.items.find(i=>i.itemKey==="photo-a").x,500);
  assert.equal(doc.items.find(i=>i.itemKey==="photo-b").folderId,"folder:hero");
  assert.equal(captures[0].note,"Original text");assert.equal(captures[0].x,10);
  captures[0].media[1].url="photo-b-url";
  assert.equal(bridge.read().items.find(i=>i.itemKey==="photo-b").id,"capture:capture:photo-b");
  doc=bridge.read();doc.items.push({id:"note",type:"note",x:12,y:34,width:180,height:132,text:"Editable",title:"",folderId:"folder:hero",canvasId:"home",color:"neutral",rotation:0,radiusKind:1,zIndex:4,parentStack:null});
  await bridge.save(doc);assert.equal(state.items[0].folderId,"folder:hero");assert.equal(state.items[0].text,"Editable");
  assert.ok(!("placedCards" in state));assert.equal(bridge.read().items.find(i=>i.id==="note").x,12);
  bridge.dispose();
  let phase="development";
  const story={id:"fragment",kind:"fragment",title:"Fragment",folder_id:null,x:-360,y:0,version:2,adopted_revision_id:"revision"};
  const narrative=createBridge({actions:()=>({}),phase:()=>phase,projectTitle:()=>"Story",folders:()=>[{id:"develop",stage:"development",title:"Step",position:0}],captures:()=>captures,
    stories:()=>[story],revisions:()=>[{id:"revision",body:"Adopted demo"}],openFolders(){},openStory(){},moveItem(){throw Error("Unexpected capture move");},moveFolder(){throw Error("Unexpected folder move");},
    async moveStory(id,version,folderId,x,y){assert.equal(id,story.id);assert.equal(version,story.version);Object.assign(story,{folder_id:folderId,x,y,version:version+1});return story.version;}});
  const before=JSON.stringify(state.items);
  const projected=narrative.read();const card=projected.items.find(i=>i.storyId);assert.equal(card.text,"Adopted demo");
  card.folderId="folder:develop";card.x=20;await narrative.save(projected);
  assert.equal(story.folder_id,"develop");assert.equal(story.version,3);assert.equal(JSON.stringify(state.items),before,"Narrative projections must not overwrite raw Spatial notes");
  phase="editing";assert.ok(!narrative.read().items.some(i=>i.storyId));narrative.dispose();
  const {demoDocument,sourcesChanged}=loadSource("src/domain/story/types.ts");
  assert.equal(demoDocument("fragment","Demo",[{title:"Voice",body:""}]), "", "Untranscribed media must not insert instructions into story prose");
  assert.equal(sourcesChanged({sources:[{id:"f",revisionId:"old"}]},[{id:"f",adopted_revision_id:"new"}]),true);
  assert.equal(sourcesChanged({sources:[{id:"f",revisionId:"old"}]},[{id:"f",adopted_revision_id:"old"}]),false);

  const {saveNoteCommand}=loadSource("src/domain/capture/note-commands.ts");
  const cache=new Map(), storage={getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)};
  const first={captureId:"draft",version:0,body:"First"},newer={...first,body:"Newer"};
  let committedId;
  await assert.rejects(saveNoteCommand(storage,"notes",[first],async command=>{committedId=command.id;throw Error("Response lost");}),/Response lost/);
  const sent=[];
  const recovered=await saveNoteCommand(storage,"notes",[newer],async command=>{sent.push(command);return [{capture_id:"draft",body:command.notes[0].body,version:command.id===committedId?1:2}];});
  assert.equal(sent[0].id,committedId,"Retry must recover original receipt");
  assert.equal(sent[1].notes[0].version,1,"Newer draft must use recovered version");
  assert.equal(recovered[0].body,"Newer");assert.equal(cache.size,0);

  const {buildQuestionPrompt}=loadSource("src/lib/interviewPrompts.ts");
  assert.match(buildQuestionPrompt({themeKey:"subplot",description:"A friendship across cities"}),/Interview topic: A friendship across cities/);
  assert.match(buildQuestionPrompt({themeKey:"subplot"}),/parallel thread/);
  const {prepareInterviewQuestion}=loadSource("src/lib/server/interviewQuestion.ts");
  const priorKey=process.env.OPENROUTER_API_KEY,priorModel=process.env.OPENROUTER_INTERVIEW_MODEL;
  try {
    process.env.OPENROUTER_API_KEY="test-only";process.env.OPENROUTER_INTERVIEW_MODEL="test-model";
    let requests=0;
    const request=async(url,init)=>{requests++;assert.match(JSON.parse(init.body).messages[0].content,/A friendship across cities/);return {ok:true,json:async()=>({choices:[{message:{content:"Which moment brought this friendship closer?"}}]})};};
    const input={cardName:"Subplot",description:"A friendship across cities"};
    assert.equal((await prepareInterviewQuestion(input,false,request)).source,"fallback");assert.equal(requests,0);
    assert.equal((await prepareInterviewQuestion(input,true,request)).source,"ai");assert.equal(requests,1);
    assert.equal((await prepareInterviewQuestion(input,true,async()=>{throw Error("offline");})).source,"fallback");
  } finally {
    if(priorKey===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=priorKey;
    if(priorModel===undefined)delete process.env.OPENROUTER_INTERVIEW_MODEL;else process.env.OPENROUTER_INTERVIEW_MODEL=priorModel;
  }
  let completed=0, uploadError=null;
  const {uploadPendingMedia}=loadSource("src/lib/media/upload.ts");
  const bytes=new Uint8Array([1,2,3,4]);
  const upload={id:"media",projectId:"project",kind:"image",blob:new Blob([bytes],{type:"image/jpeg"}),mimeType:"image/jpeg",fileName:"Photo.jpg"};
  const client={
    async rpc(name){if(name==="create_asset")return {data:{id:"asset",state:"uploading"}};if(name==="complete_asset_upload"){completed++;return {};}throw Error(name);},
    storage:{from(){return {
      async upload(key,body,options){assert.ok(body instanceof ArrayBuffer);assert.deepEqual(new Uint8Array(body),bytes);assert.equal(options.contentType,"image/jpeg");return {error:uploadError};},
      async createSignedUrl(){return {data:{signedUrl:"preview"}};},
    };}},
  };
  await uploadPendingMedia(client,"project",upload);
  assert.equal(completed,1);
  uploadError={statusCode:400,message:"No content provided"};
  await assert.rejects(uploadPendingMedia(client,"project",upload),/No content provided/);
  assert.equal(completed,1);
  uploadError={statusCode:400,message:"The resource already exists"};
  await uploadPendingMedia(client,"project",upload);
  assert.equal(completed,2);
  console.log("PASS: independent Spatial items, source protection, native persistence, immutable uploads.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
