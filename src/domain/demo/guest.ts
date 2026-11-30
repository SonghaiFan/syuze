import {folderThemes,themeByKey} from "@/domain/capture/themes";
import type { NoteWrite, SavedNote, NoteAsset } from "@/domain/capture/notes";
import { assertFragmentCreation, assertFragmentOwnership, fragmentCandidates } from "@/domain/story/ownership";
import { acceptsStory } from "@/domain/board/containers";
import { pack, demoId, preparedDraft } from "./blueboat";
import type { CaptureAsset, CaptureArrangement, CaptureItemLayout, InterviewFolder } from "@/domain/capture/types";
import { demoDocument } from "@/domain/story/types";
import type { StoryNode, StoryRevision, StorySource, StoryKind } from "@/domain/story/types";
export const GUEST_PROJECT="blueboat-guest";
const assets=folderThemes.map(t=>[t.key,t.title]);
export const steps=[['dev_ordinary','Ordinary World'],['dev_call','Call to Action'],['dev_anxiety','Refusal of the Call'],['dev_mentor',"Mentor’s Aid"],['dev_threshold','Through the Threshold'],['dev_newworld','New World'],['dev_trials','Trials'],['dev_fulfillment','Fulfillment'],['dev_nightfall','Nightfall'],['dev_central','Central Trial'],['dev_outcome','Outcome'],['dev_relapse','Relapse'],['dev_resurrection','Resurrection'],['dev_conclusion','Conclusion']];
export type DemoOrganization = { ids:string[]; folderId:string; stackId?:string; label:string };
export const readerSteps = [['editing_prologue','Prologue'],['editing_setup','Set Up'],['editing_catalyst','Catalyst'],['editing_rising','Rising Action'],['editing_midpoint','Mid Point'],['editing_crisis','Crisis'],['editing_climax','Climax'],['editing_solution','Solution'],['editing_epilogue','Epilogue']];
type Snapshot={folders:InterviewFolder[];captures:CaptureAsset[];nodes:StoryNode[];revisions:StoryRevision[]};
export class GuestWorkspace {
 private listeners=new Set<()=>void>();
 constructor(public state:Snapshot){}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return()=>{this.listeners.delete(fn);};};
 snapshot=()=>this.state;
 private update(patch:Partial<Snapshot>){this.state={...this.state,...patch};this.listeners.forEach(fn=>fn());}
 refresh=async()=>{};
 addCharacter=async(name:string)=>{if(!name.trim())throw Error("请输入人物名字");const people=new Set(this.state.folders.map(f=>f.character_id).filter(Boolean));const position=people.size;const character={id:crypto.randomUUID(),name:name.trim(),position};this.update({folders:[...this.state.folders,...steps.map(([key,title],col)=>({id:`${character.id}:${key}`,stage:"development" as const,step_key:`${key}:${character.id}`,hero_step:key,title,position:position*14+col,character_id:character.id,character,version:1,is_visible:true}))]});};
 saveNotes=async(notes:NoteWrite[]):Promise<SavedNote[]>=>{
  const captures=structuredClone(this.state.captures),saved:SavedNote[]=[];
  for(const input of notes){
   let capture=captures.find(c=>c.id===input.captureId);
   if(capture&&capture.note_asset?.version!==input.version)throw Error("NOTE_CONFLICT: shared note changed; local text retained");
   if(!capture){
    if(input.version!==0)throw Error("Invalid new note identity");
    if(input.folderId&&!this.state.folders.some(f=>f.id===input.folderId&&f.stage==="assets"))throw Error("Invalid folder");
    capture={id:input.captureId,folder_id:input.folderId,prompt_id:null,note:input.body,created_at:new Date().toISOString(),expected_media:0,x:input.x,y:input.y,version:1,media:[],layouts:[{capture_id:input.captureId,item_key:"note",folder_id:input.folderId,x:input.x,y:input.y,parent_stack:input.parentStack,rotation:input.rotation,z_index:input.zIndex,stack_restore:input.stackRestore,version:1}]};
    captures.push(capture);
   }
   const note:NoteAsset={capture_id:capture.id,title:input.title,body:input.body,version:input.version+1,presentation:input.presentation};
   capture.note=input.body;capture.note_asset=note;saved.push({...note,layout:capture.layouts?.find(l=>l.item_key==="note")??null});
  }
  this.update({captures});return saved;
 };
 // The guest demo has no speech recognition: "transcribing" reveals the scripted words of the recording.
 // TODO(ai): real projects run request_transcription and read the adopted transcript annotation instead.
 transcribe=async(captureId:string,itemKey:string):Promise<string|null>=>{
  const media=this.state.captures.find(c=>c.id===captureId)?.media.find(m=>m.asset_id===itemKey);
  if(!media?.transcript_preset)return null;
  await new Promise(resolve=>setTimeout(resolve,1400));
  this.update({captures:this.state.captures.map(c=>c.id===captureId?{...c,media:c.media.map(m=>m.asset_id===itemKey?{...m,transcript:m.transcript_preset}:m)}:c)});
  return media.transcript_preset;
 };
 saveCaption=async(captureId:string,itemKey:string,caption:string):Promise<void>=>{
  const text=caption.trim().slice(0,500);
  this.update({captures:this.state.captures.map(c=>c.id===captureId?{...c,media:c.media.map(m=>m.asset_id===itemKey?{...m,caption:text}:m)}:c)});
 };
 arrangeItems=async(items:CaptureArrangement[])=>{
  const results:CaptureItemLayout[]=items.map(i=>{const c=this.state.captures.find(c=>c.id===i.captureId);if(!c)throw Error("Original missing");const old=c.layouts?.find(l=>l.item_key===i.itemKey);if((old?.version||0)!==i.version)throw Error("请重试这次排列");return {capture_id:i.captureId,item_key:i.itemKey,folder_id:i.folderId,x:i.x,y:i.y,parent_stack:i.parentStack,stack_restore:i.stackRestore,rotation:i.rotation,z_index:i.zIndex,version:i.version+1};});
  this.update({captures:this.state.captures.map(c=>({...c,layouts:[...(c.layouts||[]).filter(l=>!results.some(r=>r.capture_id===c.id&&r.item_key===l.item_key)),...results.filter(l=>l.capture_id===c.id)]}))});return results;
 };
 moveItem=async(id:string,key:string,version:number,folderId:string|null,x:number,y:number)=>{const rows=await this.arrangeItems([{captureId:id,itemKey:key,version,folderId,x,y,parentStack:null,rotation:0,zIndex:0}]);return rows[0].version;};
 createFolder=async(key:string,x:number,y:number)=>{
  const theme=themeByKey(key);if(!theme)throw Error("Unknown theme");
  const id=crypto.randomUUID(),position=Math.max(-1,...this.state.folders.filter(f=>f.stage==="assets").map(f=>f.position))+1;
  const folder:InterviewFolder={id,stage:"assets",step_key:id,theme_key:key,title:theme.title,description:theme.description,position,x,y,is_visible:true,version:1};
  this.update({folders:[...this.state.folders,folder]});return folder;
 };
 deleteFolder=async(folder:InterviewFolder)=>{
  if(folder.stage!=="assets")throw Error("Choose a theme folder");
  const current=this.state.folders.find(f=>f.id===folder.id);if(!current)return;
  if(current.version!==folder.version)throw Error("Folder changed. Please retry.");
  if(this.state.captures.some(c=>(c.layouts||[]).some(l=>l.folder_id===folder.id)))throw Error("Empty the folder before deleting it.");
  this.update({folders:this.state.folders.filter(f=>f.id!==folder.id)});
 };
 updateFolder=async(id:string,version:number,x:number|null,y:number|null,visible?:boolean|null)=>{const folder=this.state.folders.find(f=>f.id===id);if(!folder)throw Error("Folder missing");this.update({folders:this.state.folders.map(f=>f.id===id?{...f,x:x??f.x,y:y??f.y,is_visible:visible??f.is_visible,version:version+1}:f)});return version+1;};
 write=async(payload?:Record<string,unknown>):Promise<StoryNode>=>{
  if(!payload)throw Error("没有待重试的操作");const id=String(payload.id),old=this.state.nodes.find(n=>n.id===id);let node:StoryNode;
  if(payload.op==="create"){
   if(old)return old;
   node={id,kind:payload.kind as StoryKind,title:String(payload.title),folder_id:null,origin_folder_id:payload.originFolderId as string||null,origin_stack_id:payload.stackId as string||null,adopted_revision_id:null,version:1,x:-750+(this.state.nodes.length%2)*320,y:180+Math.floor(this.state.nodes.length/2)*440,created_at:pack.capturedAt};
  }else{if(!old||old.version!==payload.version)throw Error("文稿已变化，请重新打开");node={...old,version:old.version+1,...(typeof payload.title==="string"?{title:payload.title}:{})};}
  let revisions=this.state.revisions;
  if(payload.op==="create"||payload.op==="revise"){
   const sources=payload.sources as StorySource[];
   if(node.kind==="fragment"){
    assertFragmentOwnership(this.state,node.id,sources);
    if(payload.op==="create")assertFragmentCreation(this.state,String(payload.stackId||""),sources);
   }else{
    const expected=node.kind==="plot"?"fragment":node.kind==="chapter"?"plot":"chapter";
    for(const source of sources){
     const upstream=this.state.nodes.find(n=>n.id===source.id);
     if(upstream?.kind!==expected||!this.state.revisions.some(r=>r.id===source.revisionId&&r.node_id===source.id))throw Error("Choose a saved source revision");
     if(node.kind==="plot"&&upstream.folder_id!==node.origin_folder_id)throw Error("Plot sources must belong to its Development folder");
    }
   }
   const revision:StoryRevision={id:crypto.randomUUID(),node_id:id,body:String(payload.body),source:payload.source as "demo"|"human",sources:(payload.sources as StorySource[]).map(s=>({...s,...(node.kind==="fragment"?{note:this.state.captures.find(c=>c.id===s.id)?.note??""}:{}),kind:node.kind==="fragment"?"asset":this.state.nodes.find(n=>n.id===s.id)?.kind,title:this.state.nodes.find(n=>n.id===s.id)?.title})),created_at:new Date().toISOString()};
   revisions=[...revisions,revision];if(payload.op==="create")node.adopted_revision_id=revision.id;
  }else if(payload.op==="move"){
   const folder=this.state.folders.find(f=>f.id===payload.folderId);
   if(payload.folderId&&(!folder||!acceptsStory(folder.stage,node.kind)))throw Error("Invalid stage folder");
   node.folder_id=payload.folderId as string||null;node.x=Number(payload.x);node.y=Number(payload.y);}else if(payload.op==="adopt"){
   if(!revisions.some(r=>r.id===payload.revisionId&&r.node_id===node.id))throw Error("Revision not found");
   node.adopted_revision_id=String(payload.revisionId);
  }
  this.update({nodes:[...this.state.nodes.filter(n=>n.id!==id),node],revisions});return node;
 };
 move=async(id:string,version:number,folderId:string|null,x:number,y:number)=>(await this.write({op:"move",id,version,folderId,x,y})).version;
 needsOrganization=(group:DemoOrganization)=>group.ids.some(id=>{
  if(id.startsWith("story:"))return this.state.nodes.find(n=>`story:${n.id}`===id)?.folder_id!==group.folderId.slice(7);
  const [,captureId,itemKey]=id.split(":");const layout=this.state.captures.find(c=>c.id===captureId)?.layouts?.find(l=>l.item_key===itemKey);
  return layout?.folder_id!==group.folderId.slice(7)||layout?.parent_stack!==group.stackId;
 });
 // Plans use stable source identities, so manual moves do not change the demo story.
 assetPlan=async():Promise<DemoOrganization[]>=>Promise.all(pack.fragments.filter(f=>this.state.folders.some(folder=>folder.id===`assets:${pack.assets.find(a=>a.key===f.sources[0])!.folder}`)).map(async f=>({
  label:f.title,stackId:`demo-stack:${f.key}`,folderId:`folder:assets:${pack.assets.find(a=>a.key===f.sources[0])!.folder}`,
  ids:await Promise.all(f.sources.map(async key=>{const a=pack.assets.find(a=>a.key===key)!;return `capture:${await demoId(GUEST_PROJECT,key+":capture")}:${a.kind==="text"?"note":await demoId(GUEST_PROJECT,key+":media")}`;}))
 })));
 developmentPlan=():DemoOrganization[]=>pack.plots.map(p=>({label:p.title,folderId:`folder:${this.state.folders.find(f=>f.stage==="development"&&f.hero_step===p.originFolder&&f.character?.position===0)!.id}`,ids:p.sources.flatMap(key=>{const n=this.state.nodes.find(n=>n.origin_stack_id===`demo-stack:${key}`);return n?[`story:${n.id}`]:[];})}));
 editingPlan=():DemoOrganization[]=>pack.plots.map(p=>({label:p.title,folderId:`folder:editing:0:${p.folder}`,ids:this.state.nodes.filter(n=>n.kind==="plot"&&n.origin_folder_id===this.state.folders.find(f=>f.stage==="development"&&f.hero_step===p.originFolder&&f.character?.position===0)?.id).map(n=>`story:${n.id}`)}));
 // Fragments are written when Development opens (the board's own drafting, with a simulated AI wait); this resolves once they exist.
 untilFragments=()=>new Promise<void>((resolve,reject)=>{
  const timer=setTimeout(()=>{off();reject(Error("Writing the Fragments took too long. Please retry."));},90000);
  const check=()=>{if(fragmentCandidates("development",this.state).length===0){clearTimeout(timer);off();resolve();}};
  const off=this.subscribe(check);check();
 });
 prepareFragments=async()=>{
  for(const candidate of fragmentCandidates("development",this.state)){
   const preset=pack.fragments.find(f=>`demo-stack:${f.key}`===candidate.stackId);
   await this.ensureStack(candidate.stackId,preset?.title||"Memory",preset?.body||demoDocument("fragment","Memory",candidate.sources.map(s=>({title:"Original note",body:this.state.captures.find(c=>c.id===s.id)?.note||""}))));
  }

 };
 preparePlots=async()=>{
  const cells=this.state.folders.filter(f=>f.stage==="development");let index=0;
  for(const cell of cells){
   const sources=this.state.nodes.filter(n=>n.kind==="fragment"&&n.folder_id===cell.id);
   if(!sources.length)continue;
   const preset=await preparedDraft(GUEST_PROJECT,"plot",sources.map(n=>n.id),sources);
   const existing=this.state.nodes.find(n=>n.kind==="plot"&&n.origin_folder_id===cell.id);
   const title=preset?.title||sources.map(n=>n.title).join(" · ");
   const node=await this.write({op:existing?"revise":"create",id:existing?.id||crypto.randomUUID(),version:existing?.version,kind:"plot",title,originFolderId:cell.id,source:"demo",sources:sources.map(n=>({id:n.id,revisionId:n.adopted_revision_id})),body:preset?.body||demoDocument("plot",title,sources.map(n=>({title:n.title,body:this.state.revisions.find(r=>r.id===n.adopted_revision_id)?.body||""})))});
   const revision=this.state.revisions.filter(r=>r.node_id===node.id).at(-1)!;
   this.update({nodes:this.state.nodes.map(n=>n.id===node.id?{...n,title,adopted_revision_id:revision.id,folder_id:null,x:-750+(index%2)*320,y:180+Math.floor(index/2)*440}:n)});index++;
  }
 };
 ensureStack=async(stack:string,title:string,body:string)=>{
  if(this.state.nodes.some(n=>n.origin_stack_id===stack))return;
  const candidate=fragmentCandidates("development",this.state).find(c=>c.stackId===stack);
  if(!candidate)throw Error("File an unassigned stack in an Assets folder first");
  const sources=candidate.sources;
  await this.write({op:"create",id:crypto.randomUUID(),kind:"fragment",title,body,sources,stackId:stack,source:"demo"});
 };
}
export async function createGuestWorkspace(mode:"start"|"example"){
 const ids=new Map<string,string>();for(const a of pack.assets){ids.set(a.key+":capture",await demoId(GUEST_PROJECT,a.key+":capture"));ids.set(a.key+":media",await demoId(GUEST_PROJECT,a.key+":media"));}
 const folders:InterviewFolder[]=assets.map(([key,title],position)=>({id:`assets:${key}`,stage:"assets",step_key:key,theme_key:key,description:themeByKey(key)?.description,title,position,version:1,is_visible:true}));
 const captures:CaptureAsset[]=pack.assets.map((a,index)=>{
  const id=ids.get(a.key+":capture")!,mediaId=ids.get(a.key+":media")!,fragment=pack.fragments.find(f=>f.sources.includes(a.key))!;
  const folder=mode==="example"?pack.assets.find(a=>a.key===fragment.sources[0])!.folder:a.folder;
  const groupIndex=pack.fragments.indexOf(fragment),memberIndex=fragment.sources.indexOf(a.key);
  const key=a.kind==="text"?"note":mediaId;
  const siblings=pack.assets.filter(v=>v.folder===a.folder);const pos=siblings.findIndex(v=>v.key===a.key);
  return {id,...(a.kind==="text"?{note_asset:{capture_id:id,title:"",body:"text" in a?a.text||"":"",version:1,presentation:{width:240,height:190,color:"neutral",radiusKind:1}}}:{}),folder_id:mode==="start"?null:`assets:${folder}`,prompt_id:null,note:a.kind==="text"&&"text" in a?a.text||"":"",expected_media:a.kind==="text"?0:1,created_at:pack.capturedAt,x:0,y:0,version:1,media:a.kind==="text"?[]:[{id:mediaId,asset_id:mediaId,position:0,kind:a.kind as "image"|"audio",state:"ready",url:`/api/demo/media/${a.key}`,caption:a.title,...("transcript" in a?{transcript_preset:a.transcript}:{})}],layouts:[{capture_id:id,item_key:key,folder_id:mode==="start"?null:`assets:${folder}`,x:mode==="start"?-1450+(groupIndex%2)*680+(memberIndex%2)*270+(index%3-1)*24:(pos%3)*290,y:mode==="start"?80+Math.floor(groupIndex/2)*460+Math.floor(memberIndex/2)*210+(index%4-1)*18:Math.floor(pos/3)*250,version:1,parent_stack:mode==="example"?`demo-stack:${fragment.key}`:null,rotation:mode==="start"?(index%5-2)*2:0,z_index:index+1}]};
 });
 for(const [row,name] of ["主线","回忆","补充"].entries())for(const [column,[key,title]] of readerSteps.entries())folders.push({id:`editing:${row}:${key}`,stage:"editing",step_key:key,title,position:row*9+column,character:{id:`level:${row}`,name,position:row},version:1,is_visible:true});
 const workspace=new GuestWorkspace({folders,captures,nodes:[],revisions:[]});
 for(const name of ["陈远舟","桂兰","安安"])await workspace.addCharacter(name);
 if(mode==="example")for(const f of pack.fragments)await workspace.ensureStack(`demo-stack:${f.key}`,f.title,f.body);
 return workspace;
}
