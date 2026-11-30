import {createDocumentSourceFan} from './document-source-fan.js';
// Document-local tools. They never participate in the paper's presentation geometry.
const drafts = new Map();
const element=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};

export function createStoryDocument({dialog,host,item,view,access,createSource,prepareReference,previewForm,onLayout,sheet}) {
 const toolbar=element('nav','document-actions image-info');toolbar.setAttribute('aria-label','Document actions');toolbar.hidden=true;
 const content=element('div','document-attachment-list');host.replaceChildren(content);host.className='document-accessories';host.hidden=true;host.style.cssText='';
 const bottom=element('nav','toolbar document-bottom-toolbar');bottom.setAttribute('aria-label','Document tools');bottom.hidden=true;
 host.parentElement.append(toolbar,bottom);
 const fan=createDocumentSourceFan(host.parentElement,{dialog,createSource,prepareReference,previewForm,sheet,documents:{...access,createSource}});let sourcesOpen=false;
 let active=true,ready=false,busy=false,editing=false,tab=null,previewId=null,draft=null,confirmed=null,message='';
 let snapshot=access.read(item.storyId,item.sourceRevisionId,item.sourceRevisionId?item.title:undefined);
 if(!snapshot){toolbar.remove();bottom.remove();fan.destroy();return null;}
 const key=snapshot.draftKey;previewId=snapshot.node.adopted_revision_id;
 const current=()=>snapshot.history.find(r=>r.id===snapshot.node.adopted_revision_id);
 const shown=()=>snapshot.history.find(r=>r.id===previewId)||current();
 const action=(text,fn)=>{const b=element('button','',text);b.type='button';b.disabled=busy;b.onclick=()=>{void fn();};return b;};
 function stored(){try{return drafts.get(key)||(!snapshot.ephemeral&&JSON.parse(localStorage.getItem(key)||'null'));}catch{return null;}}
 function remember(){
  if(!editing)return;
  draft={...draft,title:view.title.value,body:view.editor.value()};drafts.set(key,draft);
  if(!snapshot.ephemeral)try{localStorage.setItem(key,JSON.stringify(draft));}catch{message='Local draft storage is full. Keep this editor open until saved.';}
 }
 function forget(){drafts.delete(key);if(!snapshot.ephemeral)try{localStorage.removeItem(key);}catch{}}
 function load(revision){
  view.title.value=snapshot.node.title;view.editor.load(revision?.body||'');
  view.title.readOnly=true;view.editor.setEditable(false);view.editor.unmountToolbar();
  onLayout();
 }
 function begin(){
  if(busy||!snapshot.canEdit)return;
  draft=stored()||{title:snapshot.node.title,body:shown()?.body||'',sources:shown()?.sources||[],version:snapshot.node.version};
  editing=true;tab=null;message='';
  view.title.value=draft.title;view.editor.load(draft.body);view.title.readOnly=false;view.editor.setEditable(true);
  // The existing shared text toolbar is mounted only after the paper has settled.
  view.editor.mountToolbar(dialog,{id:'story-notes-toolbar'});render();onLayout();
  view.body.focus({preventScroll:true});
 }
 async function waitForWrite(node,oldCount,expectRevision){
  const deadline=performance.now()+6000;
  while(active){
   const next=access.read(item.storyId,item.sourceRevisionId,item.sourceRevisionId?item.title:undefined);
   if(next&&next.node.version>=node.version&&(!expectRevision||next.history.length>oldCount)){snapshot=next;return;}
   if(performance.now()>deadline)throw Error('Revision saved; history is refreshing.');
   await new Promise(resolve=>setTimeout(resolve,60));
  }
 }
 async function run(fn){
  if(busy)return;busy=true;message='';if(editing){view.editor.setEditable(false);view.title.readOnly=true;}render();
  try{await fn();}catch(e){message=e instanceof Error?e.message:'Could not save; draft retained';}
  finally{busy=false;if(active){if(editing){view.editor.setEditable(!confirmed&&snapshot.canEdit);view.title.readOnly=!!confirmed||!snapshot.canEdit;}refresh();render();onLayout();}}
 }
 function completeSave(){if(!active||!confirmed)return;confirmed=null;previewId=snapshot.history.at(-1)?.id;editing=false;forget();load(shown());message='Revision saved';}
 const save=()=>run(async()=>{
  remember();if(!draft.title.trim()||!draft.body.trim())throw Error('Add a title and some text.');
  const before=snapshot.history.length;
  const node=await access.write({op:'revise',id:item.storyId,kind:snapshot.node.kind,version:draft.version,title:draft.title,body:draft.body,sources:draft.sources,source:'human'});
  // The write is confirmed even if refreshing history subsequently fails.
  confirmed={node,count:before};draft.version=node.version;
  drafts.set(key,draft);
  if(!snapshot.ephemeral)localStorage.setItem(key,JSON.stringify(draft));
  await waitForWrite(node,before,true);if(!active)return;
  completeSave();
 });
 const adopt=()=>run(async()=>{
  const revision=shown();if(!revision||editing)return;
  const node=await access.write({op:'adopt',id:item.storyId,version:snapshot.node.version,revisionId:revision.id});
  await waitForWrite(node,snapshot.history.length,false);if(!active)return;
  previewId=snapshot.node.adopted_revision_id;load(current());message='Current version';
 });
 function render(){
  if(!active)return;
  toolbar.replaceChildren();bottom.replaceChildren();
  fan.update(access.references(shown()?.sources||[]));
  if(editing){
   const saveButton=action(confirmed?'Refresh history':'Save revision',confirmed?()=>run(async()=>{await waitForWrite(confirmed.node,confirmed.count,true);completeSave();}):save);saveButton.disabled=busy||!snapshot.canEdit;
   bottom.append(saveButton,action('Cancel',()=>{editing=false;confirmed=null;forget();draft=null;load(shown());render();}));
  }else{
   if(snapshot.canEdit)bottom.append(action(stored()?'Resume draft':'Edit',begin));
   for(const [id,label]of [['history','History']]){
    const b=action(label,()=>{tab=tab===id?null:id;render();onLayout();});b.setAttribute('aria-expanded',String(tab===id));toolbar.append(b);if(tab===id)toolbar.append(host);
   }
   if(previewId&&previewId!==snapshot.node.adopted_revision_id){
    if(snapshot.canEdit)toolbar.append(action('Use this version',adopt));
    toolbar.append(action('Back to current',()=>{previewId=snapshot.node.adopted_revision_id;load(current());render();}));
   }
  }
  const sources=action('Sources',()=>{sourcesOpen=!sourcesOpen;sources.setAttribute('aria-expanded',String(sourcesOpen));void fan.toggle(sourcesOpen);});sources.setAttribute('aria-expanded',String(sourcesOpen));bottom.append(sources);
  if(message){const status=element('span','document-action-status',message);status.setAttribute('role','status');toolbar.append(status);}
  if(editing&&draft.version!==snapshot.node.version){
   toolbar.append(action('Keep my draft',()=>{draft.version=snapshot.node.version;remember();render();}));
  }
  if(snapshot.pending){
   toolbar.append(action('Retry saved command',()=>run(async()=>{
    const before=snapshot.history.length,node=await access.write();
    await waitForWrite(node,before,false);message='Command confirmed.';
   })),action('Dismiss command',()=>{access.dismiss();refresh();}));
  }
  if(!toolbar.contains(host))toolbar.append(host);
  host.querySelectorAll('audio').forEach(a=>a.pause());content.replaceChildren();host.hidden=!ready||!tab;
  if(tab==='history')snapshot.history.slice().reverse().forEach((revision,index)=>{
   const row=element('div','document-version');
   const label=`Version ${snapshot.history.length-index}`;
   const b=action(label,()=>{if(editing)return;previewId=revision.id;load(revision);message=revision.id===snapshot.node.adopted_revision_id?'Current version':'Saved revision';render();});
   b.setAttribute('aria-pressed',String(revision.id===shown()?.id));
   const state=element('span','',revision.id===snapshot.node.adopted_revision_id?'Current version':revision.source==='human'?'Human revision':'Demo draft');
   row.append(b,state);content.append(row);
  });
 }
 function refresh(){
  if(!active)return;const next=access.read(item.storyId,item.sourceRevisionId,item.sourceRevisionId?item.title:undefined);if(!next)return;
  const changed=next.node.version!==snapshot.node.version||next.history.length!==snapshot.history.length||next.pending!==snapshot.pending||next.canEdit!==snapshot.canEdit;
  snapshot=next;
  if(confirmed&&snapshot.history.length>confirmed.count)completeSave();
  // A new revision or remote adoption updates metadata only; the open text is a snapshot.
  if(changed){render();onLayout();}
 }
 const input=()=>remember();view.body.addEventListener('input',input);view.title.addEventListener('input',input);
 load(current());render();
 return {
  ready(){if(!active)return;ready=true;bottom.hidden=false;fan.resume();toolbar.hidden=false;toolbar.inert=false;view.editor.setEditable(editing&&!busy&&!confirmed&&snapshot.canEdit);view.title.readOnly=!editing||busy||!!confirmed||!snapshot.canEdit;render();onLayout();},
  suspend(){ready=false;bottom.hidden=true;fan.suspend();view.editor.setEditable(false);view.title.readOnly=true;toolbar.hidden=true;toolbar.inert=true;host.hidden=true;const tools=dialog.querySelector('#story-notes-toolbar');if(tools)tools.hidden=true;},
  layout({x,y,bodyY}){const desktop=innerWidth>=1000;Object.assign(toolbar.style,{left:(desktop?x-252:22)+'px',top:(desktop?y+bodyY:16)+'px',width:(desktop?220:innerWidth-100)+'px',maxHeight:Math.max(160,innerHeight-(desktop?y+bodyY:16)-32)+'px'});},
  refresh,
  beforeClose(){
   remember();active=false;ready=false;bottom.remove();fan.destroy();toolbar.hidden=true;toolbar.inert=true;host.hidden=true;
   host.querySelectorAll('audio').forEach(a=>a.pause());
   view.editor.unmountToolbar();view.body.removeEventListener('input',input);view.title.removeEventListener('input',input);
   const next=access.read(item.storyId,item.sourceRevisionId,item.sourceRevisionId?item.title:undefined);if(next)snapshot=next;
   const adopted=current();
   item.text=adopted?.body||item.text;item.title=snapshot.node.title;
   view.title.value=item.title;view.editor.load(item.text);view.text=item.text;view.editor.setEditable(false);view.title.readOnly=true;
   toolbar.remove();
  },
 };
}
