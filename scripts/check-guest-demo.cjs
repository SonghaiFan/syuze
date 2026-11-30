const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const cache = new Map();
function load(file) {
 file = path.resolve(file);
 if (cache.has(file)) return cache.get(file).exports;
 if(file.endsWith(".json"))return JSON.parse(fs.readFileSync(file,"utf8"));
 const module={exports:{}};cache.set(file,module);
 const code=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function("require","module","exports",code)(name=>{
  const resolved=name.startsWith("@/")?path.resolve("src",name.slice(2)):path.resolve(path.dirname(file),name);
  return load(resolved.endsWith(".json")?resolved:resolved+".ts");
 },module,module.exports);return module.exports;
}
(async()=>{
 global.fetch=()=>{throw Error("Guest model must never use network persistence or AI");};
 const {demoDocument}=load("src/domain/story/types.ts");
 const original="安安问，船怎么走。\n\n远舟说，靠风，也靠耐心。";
 let compiled=demoDocument("fragment","Memory",[{title:"Note",body:original},{title:"Voice",body:""}]);
 assert.equal(compiled,original,"Media-only sources must not insert editorial instructions");
 for(const kind of ["plot","chapter","memoir"]){
  compiled=demoDocument(kind,"",[{title:"小蓝船",body:`# 小蓝船\n\n${compiled}`}]);
  assert.equal(compiled,original,"Aggregation must preserve prose without duplicating titles or adding prompts");
 }
 assert.equal(demoDocument("fragment","Memory",[{title:"Voice",body:""}]),"");
 // Every authored demo output must be reachable through the actual drafting resolver.
 const {pack,demoId,preparedDraft}=load("src/domain/demo/blueboat.ts");
 const {draftDocument}=load("src/domain/story/draft.ts");
 const project="blueboat-guest";
 for(const kind of ["fragment","plot","chapter","memoir"]){
  const upstream=kind==="plot"?pack.fragments:kind==="chapter"?[...pack.plots,...pack.plotVariants]:[...pack.chapters,...pack.chapterVariants];
  const rows=kind==="fragment"?pack.fragments:kind==="plot"?[...pack.plots,...pack.plotVariants]:kind==="chapter"?[...pack.chapters,...pack.chapterVariants]:[pack.memoir];
  for(const row of rows){
   const nodes=upstream.map((item,i)=>({id:`runtime-${i}`,title:item.title}));
   const sourceIds=await Promise.all(row.sources.map(key=>kind==="fragment"?demoId(project,key+":capture"):Promise.resolve(nodes[upstream.findIndex(item=>item.key===key)].id)));
   const draft=await draftDocument({projectId:project,kind,title:"Fallback must not be used",sourceIds,nodes,inputs:[],quick:true});
   assert.equal(draft.title,row.title);
   assert.equal(draft.body,row.body,`${kind} ${row.key} must use finished prepared copy`);
  }
 }
 for(let count=1;count<pack.chapters.length;count++){
  const nodes=pack.chapters.slice(0,count).map((c,i)=>({id:`chapter-${i}`,title:c.title}));
  const draft=await preparedDraft(project,"memoir",nodes.map(n=>n.id),nodes);
  assert.equal(draft.title,pack.memoir.title,"Streaming book retains its prepared title");
  assert.ok(draft.body.includes("河边起了一阵不大的风"));
 }
 const {createGuestWorkspace}=load("src/domain/demo/guest.ts");
 {
 const notesModel=await createGuestWorkspace("start");
 const phone=notesModel.state.captures.find(c=>c.note_asset),folder=notesModel.state.folders.find(f=>f.stage==="assets");
 const desktop={captureId:crypto.randomUUID(),version:0,title:"Desktop",body:"Desktop text",presentation:{width:240,height:190},folderId:folder.id,x:0,y:0,parentStack:"mixed",rotation:0,zIndex:1};
 await notesModel.saveNotes([desktop]);
 await notesModel.saveNotes([{...desktop,captureId:phone.id,version:phone.note_asset.version,body:"Edited phone text"}]);
 const layout=phone.layouts.find(l=>l.item_key==="note");
 await notesModel.arrangeItems([{...desktop,captureId:phone.id,itemKey:"note",version:layout.version}]);
 await notesModel.ensureStack("mixed","Mixed notes","Summary");
 const mixedFragment=notesModel.state.nodes.find(n=>n.origin_stack_id==="mixed");
 const snapshot=notesModel.state.revisions.find(r=>r.id===mixedFragment.adopted_revision_id);
 assert.deepEqual(snapshot.sources.map(s=>s.note).sort(),["Desktop text","Edited phone text"]);
 await notesModel.saveNotes([{...desktop,version:1,body:"Later desktop text"}]);
 assert.ok(snapshot.sources.some(s=>s.note==="Desktop text"));
 await assert.rejects(notesModel.saveNotes([{...desktop,version:1,body:"Stale"}]),/NOTE_CONFLICT/);
 }
 {
  const themes=await createGuestWorkspace("start");
  assert.equal(themes.state.folders.filter(f=>f.stage==="assets").length,10);
  const a=await themes.createFolder("subplot",10,20),b=await themes.createFolder("subplot",30,40);
  assert.notEqual(a.id,b.id);assert.equal(a.description,b.description);
  await themes.deleteFolder(a);assert.ok(!themes.state.folders.some(f=>f.id===a.id));
  const full=await createGuestWorkspace("example");
  const folder=full.state.folders.find(f=>full.state.captures.some(c=>c.layouts.some(l=>l.folder_id===f.id)));
  await assert.rejects(full.deleteFolder(folder),/Empty the folder/);
 }
 const model=await createGuestWorkspace("start");
 assert.ok(model.state.captures.every(c=>c.folder_id===null&&c.layouts.every(l=>l.folder_id===null&&!l.parent_stack)));
 assert.ok((await model.assetPlan()).every(model.needsOrganization));
 const originals=JSON.stringify(model.state.captures.map(c=>({note:c.note,media:c.media})));
 for(const g of await model.assetPlan())await model.arrangeItems(g.ids.map(id=>{
  const [,captureId,itemKey]=id.split(":"),c=model.state.captures.find(c=>c.id===captureId),l=c.layouts.find(l=>l.item_key===itemKey);
  return {captureId,itemKey,version:l.version,folderId:g.folderId.slice(7),x:20,y:30,parentStack:g.stackId,rotation:0,zIndex:1};
 }));
 assert.ok((await model.assetPlan()).every(g=>!model.needsOrganization(g)));
 await model.prepareFragments();await model.prepareFragments();
 assert.equal(model.state.nodes.filter(n=>n.kind==="fragment").length,8);
 for(const g of model.developmentPlan())for(const id of g.ids){const n=model.state.nodes.find(n=>n.id===id.slice(6));await model.move(n.id,n.version,g.folderId.slice(7),0,0);}
 assert.ok(model.developmentPlan().every(g=>!model.needsOrganization(g)));
 const movedGroup=model.developmentPlan()[0],moved=model.state.nodes.find(n=>`story:${n.id}`===movedGroup.ids[0]);
 await model.move(moved.id,moved.version,null,0,0);assert.ok(model.needsOrganization(movedGroup));
 await model.move(moved.id,model.state.nodes.find(n=>n.id===moved.id).version,movedGroup.folderId.slice(7),0,0);
 await model.preparePlots();
 assert.equal(model.state.nodes.filter(n=>n.kind==="plot").length,5);
 assert.equal(model.state.folders.filter(f=>f.stage==="editing").length,27);
 const plotIds=model.state.nodes.filter(n=>n.kind==="plot").map(n=>n.id).sort();
 // Manual rearrangement is replaced by the predefined plan, without duplicates.
 for(const g of model.editingPlan())for(const id of g.ids){const n=model.state.nodes.find(n=>n.id===id.slice(6));await model.move(n.id,n.version,g.folderId.slice(7),42,50);}
 assert.equal(model.state.nodes.filter(n=>n.kind==="plot"&&n.folder_id).length,5);
 await model.preparePlots();
 assert.deepEqual(model.state.nodes.filter(n=>n.kind==="plot").map(n=>n.id).sort(),plotIds);
 for(const p of model.state.nodes.filter(n=>n.kind==="plot")){
  const rev=model.state.revisions.find(r=>r.id===p.adopted_revision_id);
  assert.ok(rev.sources.every(s=>s.revisionId&&model.state.revisions.some(r=>r.id===s.revisionId)));
 }
 assert.equal(JSON.stringify(model.state.captures.map(c=>({note:c.note,media:c.media}))),originals);
 // Preparing Plots files them away again; the visitor's Editing arrangement is what chapters read.
 for(const g of model.editingPlan())for(const id of g.ids){const n=model.state.nodes.find(n=>n.id===id.slice(6));await model.move(n.id,n.version,g.folderId.slice(7),42,50);}
 // Chapters follow the Editing columns, written by the same code a signed-in project runs.
 const {ensureMemoir}=load("src/domain/story/generate.ts"),{editingColumns}=load("src/domain/story/columns.ts"),{readMemoir}=load("src/domain/story/memoir.ts"),{GUEST_PROJECT}=load("src/domain/demo/guest.ts");
 const access={read:()=>({nodes:model.state.nodes,revisions:model.state.revisions,folders:model.state.folders}),write:model.write};
 const labels={chapter:(n,title)=>`Chapter ${n}: ${title}`,memoir:"My memoir"};
 assert.deepEqual(editingColumns(model.state.nodes,model.state.folders).map(c=>c.key),["editing_prologue","editing_setup","editing_rising","editing_crisis","editing_solution"]);
 const made=await ensureMemoir(access,GUEST_PROJECT,labels);
 assert.equal(made.bind,true);
 assert.equal(model.state.nodes.filter(n=>n.kind==="chapter").length,5);
 const again=await ensureMemoir(access,GUEST_PROJECT,labels);
 assert.deepEqual([again.id,again.bind],[made.id,false],"An up-to-date memoir must be reused, not rewritten");
 assert.equal(model.state.nodes.filter(n=>n.kind==="chapter").length,5);
 assert.equal(model.state.nodes.filter(n=>n.kind==="memoir").length,1);
 const book=model.state.nodes.find(n=>n.id===made.id);
 const bookRevision=model.state.revisions.find(r=>r.id===book.adopted_revision_id);
 assert.equal(bookRevision.sources.length,5);
 assert.ok(bookRevision.sources.every(s=>model.state.revisions.some(r=>r.id===s.revisionId)));
 const printed=readMemoir(model.state,book.id);
 assert.deepEqual(printed.chapters.map(c=>c.node.title),["第一章：它认识路","第二章：木纹","第三章：茶与小船","第四章：换一个地方","第五章：重新开始"]);
 assert.ok(printed.chapters.every(c=>c.revision));
 assert.deepEqual(printed.chapters.map(c=>c.revision.body),pack.chapters.map(c=>c.body));
 assert.equal(bookRevision.body,pack.memoir.body);
 for(const chapter of printed.chapters)assert.doesNotMatch(chapter.revision.body,/Read through this draft|Add the connections|Original media attached/);

 // Photos and recordings follow Chapter → Plot → Fragment → original, each once, with captions.
 assert.deepEqual(printed.chapters.map(c=>c.media.length),[2,3,3,0,0]);
 assert.ok(printed.chapters.flatMap(c=>c.media).every(m=>m.url.startsWith("/api/demo/media/")&&m.caption));
 // Moving a Plot to another column rewrites the memoir as a new adopted revision; the old text stays in history.
 const crisis=model.state.nodes.find(n=>n.kind==="plot"&&n.title==="离开熟悉的地方");
 await model.move(crisis.id,crisis.version,"editing:1:editing_prologue",0,0);
 const rewritten=await ensureMemoir(access,GUEST_PROJECT,labels);
 assert.deepEqual([rewritten.id,rewritten.bind],[made.id,true]);
 const versions=model.state.revisions.filter(r=>r.node_id===made.id);
 assert.equal(versions.length,2);
 assert.equal(model.state.nodes.find(n=>n.id===made.id).adopted_revision_id,versions[1].id);
 assert.equal(versions[1].sources.length,4);
 const rearranged=readMemoir(model.state,book.id);
 for(const chapter of rearranged.chapters){
  assert.doesNotMatch(chapter.revision.body,/Read through this draft|Add the connections|Original media attached|^#\s*$/m);
 }
 const combined=rearranged.chapters[0].revision.body;
 assert.ok(combined.includes("小船"));
 assert.ok(combined.includes("二〇一八年"),"Unmatched chapter keeps the moved Plot's source prose");

 // Full-view access retains candidate/adoption and immutable source-snapshot contracts.
 const {createDocumentAccess}=load("src/domain/story/document.ts");
 const documents=createDocumentAccess(()=>({...model.state,canEdit:true,ephemeral:true,draftKey:"guest",pending:false,error:"",write:model.write,dismiss(){}}));
 const fragment=model.state.nodes.find(n=>n.kind==="fragment"),before=documents.read(fragment.id);
 assert.equal(documents.references([{id:model.state.captures[0].id,kind:"asset",note:"Frozen original note",itemKeys:["note"]}])[0].text,"Frozen original note");
 const source=documents.references([{id:fragment.id,revisionId:fragment.adopted_revision_id}])[0].text;
 const revised=await documents.write({op:"revise",id:fragment.id,version:fragment.version,title:fragment.title,body:"Human full-view revision",source:"human",sources:before.history[0].sources});
 assert.equal(revised.adopted_revision_id,fragment.adopted_revision_id,"Saving a candidate must not adopt it");
 const history=documents.read(fragment.id).history,candidate=history.at(-1);
 assert.equal(history.length,before.history.length+1);
 await documents.write({op:"adopt",id:fragment.id,version:revised.version,revisionId:candidate.id});
 assert.equal(documents.read(fragment.id).node.adopted_revision_id,candidate.id);
 assert.equal(documents.references([{id:fragment.id,revisionId:fragment.adopted_revision_id}])[0].text,source,"Saved references must keep their original revision after adoption");
 assert.notEqual(documents.references([{id:fragment.id,revisionId:"missing-snapshot"}])[0].text,candidate.body,"An unavailable saved revision must not silently use current text");
 await assert.rejects(documents.write({op:"revise",id:fragment.id,version:fragment.version,title:fragment.title,body:"stale",sources:[],source:"human"}));
 assert.equal((await createGuestWorkspace("start")).state.nodes.length,0);
 // Ownership is per displayed original, including history, not per capture envelope.
 const {fragmentCandidates}=load("src/domain/story/ownership.ts");
 const fresh=await createGuestWorkspace("start"),group=(await fresh.assetPlan())[0];
 const arrange=async(folderId,stackId)=>fresh.arrangeItems(group.ids.map(id=>{
  const [,captureId,itemKey]=id.split(":"),l=fresh.state.captures.find(c=>c.id===captureId).layouts.find(l=>l.item_key===itemKey);
  return {captureId,itemKey,version:l.version,folderId,x:0,y:0,parentStack:stackId,rotation:0,zIndex:0};
 }));
 await arrange(null,group.stackId);
 assert.equal(fragmentCandidates("development",fresh.state).length,0,"Root stacks never become Fragments");
 await assert.rejects(fresh.ensureStack(group.stackId,"Loose","Text"));
 await arrange(group.folderId.slice(7),group.stackId);
 assert.equal(fragmentCandidates("assets",fresh.state).length,0,"Assets phase never materializes Fragments");
 assert.equal(fragmentCandidates("editing",fresh.state).length,0);
 assert.equal(fragmentCandidates("development",fresh.state).length,1);
 await fresh.ensureStack(group.stackId,"Filed","Text");
 const owner=fresh.state.nodes[0],ownerSources=fresh.state.revisions[0].sources;
 await arrange(group.folderId.slice(7),"renamed-stack");
 assert.equal(fragmentCandidates("development",fresh.state).length,0,"Renaming a stack cannot reclaim its assets");
 await assert.rejects(fresh.write({op:"create",id:crypto.randomUUID(),kind:"fragment",title:"Duplicate",body:"Text",sources:ownerSources,stackId:"renamed-stack",source:"human"}),/already belongs/);
 assert.equal(fresh.state.nodes.length,1,"Rejected writes are atomic");
 await assert.rejects(fresh.move(owner.id,owner.version,"editing:0:editing_prologue",0,0),/Invalid stage folder/);
 const beforePrepare=JSON.stringify(fresh.state.nodes);await fresh.prepareFragments();
 assert.equal(JSON.stringify(fresh.state.nodes),beforePrepare,"Preparation preserves existing Fragment identity and placement");
 const {assertFragmentOwnership,fragmentAssetOwners}=load("src/domain/story/ownership.ts");
 const mixed={...fresh.state.captures[0],id:"mixed",note:"Note",expected_media:1,media:[{id:"media-row",asset_id:"photo",kind:"image",position:0,url:"photo"}]};
 const ownershipState={folders:[],captures:[mixed],nodes:[{id:"one",kind:"fragment"},{id:"two",kind:"fragment"}],revisions:[{node_id:"one",sources:[{id:"mixed",itemKeys:["note"]}]}]};
 assert.doesNotThrow(()=>assertFragmentOwnership(ownershipState,"two",[{id:"mixed",itemKeys:["photo"]}]),"Different cards in one capture can have different owners");
 assert.throws(()=>assertFragmentOwnership(ownershipState,"two",[{id:"mixed",itemKeys:["note"]}]),/already belongs/);
 ownershipState.revisions.push({node_id:"one",sources:[{id:"mixed",itemKeys:["photo"]}]});
 assert.equal(fragmentAssetOwners(ownershipState).get("mixed:note").has("one"),true,"Earlier revisions keep ownership");
 const snapshot=documents.references([{id:fragment.id,revisionId:fragment.adopted_revision_id}])[0];
 assert.equal(snapshot.kind,"document");assert.equal(snapshot.storyId,fragment.id);
 assert.equal(documents.read(fragment.id,fragment.adopted_revision_id).canEdit,false,"Upstream snapshot is read-only");
 assert.equal(documents.read(fragment.id,fragment.adopted_revision_id).history.length,1);
 console.log("PASS: loose initial assets, guest grouping, memoir snapshots, Plot sources, 3x9 Editing grid, replay identity, protected originals, refresh reset; no network calls");
})().catch(e=>{console.error(e);process.exitCode=1;});
