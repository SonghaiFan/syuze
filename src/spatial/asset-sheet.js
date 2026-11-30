import {createDocumentBodyEditor} from './text-editor.js';

// Detail of a voice note or a note: a modal over the dimmed board (documents are the immersive full view).
// Voice pairs the original recording with its transcript; a note is its title and text.
// The card on the canvas stays where it is; the modal grows out of it and returns to it.
function h(tag,attrs={},...children){
 const node=document.createElement(tag);
 for(const [key,value] of Object.entries(attrs)){if(value===false||value==null)continue;node.setAttribute(key,value===true?'':value);}
 node.append(...children.filter(child=>child!=null));return node;
}
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const formatDate=value=>{const date=value?new Date(value):null;return date&&!Number.isNaN(date.getTime())?date.toLocaleDateString(document.documentElement.lang||undefined,{year:'numeric',month:'short',day:'numeric'}):'';};

export function openAssetSheet({item,node,parent,context,onClosed}){
 const {voiceBar,getDocument,checkpoint,save,render,transcribe}=context;
 const voice=!!(item.audioUrl||item.noteType==='voice');
 const live=()=>getDocument().items.find(entry=>entry.id===item.id)||item;
 const editable=!voice&&item.editable!==false&&!item.storyReference&&!!item.noteAsset;
 const dialog=h('dialog',{class:`asset-preview-dialog asset-sheet${voice?' voice-sheet':''}`,'aria-label':voice?'Voice note':'Note'});
 const closeButton=h('button',{type:'button',class:'asset-sheet-close','aria-label':'Close asset',title:'Close asset'},'×');
 const modal=h('div',{class:'asset-sheet-modal'});
 const scroller=h('div',{class:'asset-sheet-scroll'});
 const column=h('article',{class:'asset-sheet-column'});
 const date=formatDate(item.capturedAt);
 if(voice||date)column.append(h('p',{class:'asset-sheet-eyebrow'},voice?h('span',{},'Voice note'):null,date?h('time',{datetime:item.capturedAt},date):null));
 scroller.append(column);modal.append(scroller,closeButton);dialog.append(modal);parent.append(dialog);

 let closing=false,completion=null,bar,editor,titleField,status,savedTimer=0,checkpointed=false;

 if(voice){
  column.append(h('h2',{class:'asset-sheet-title'},item.caption||item.title||'Voice note'));
  bar=voiceBar(item);column.append(h('div',{class:'asset-player'},bar));
  column.append(createTranscript());
 }else{
  // A note's title is its first line; a title kept from before is shown read-only above it.
  if(item.title)titleField=h('h2',{class:'asset-sheet-title'},item.title);
  const host=h('div',{class:'rich-text','aria-label':'Note text'});
  column.append(...(titleField?[titleField]:[]),h('div',{class:'document-content asset-sheet-body'},host));
  status=h('p',{class:'asset-sheet-status',role:'status'});
  if(editable)column.append(status);
  editor=createDocumentBodyEditor(host);editor.load(item.text||'');editor.setEditable(editable);
  if(editable){
   editor.mountToolbar(dialog,{id:'asset-notes-toolbar'});
   editor.root.addEventListener('input',e=>{if(!e.isComposing)sync();});
   editor.root.addEventListener('compositionend',sync);
  }
 }

 function sync(){
  if(!editable||closing)return;
  const current=live();if(!current||current.storyReference||current.editable===false)return;
  const title=current.title,text=editor.value().slice(0,200000);
  if(current.title===title&&current.text===text)return;
  if(!checkpointed){checkpoint();checkpointed=true;}
  current.title=title;current.text=text;save();
  status.textContent='Saved';clearTimeout(savedTimer);savedTimer=setTimeout(()=>{status.textContent='';},1800);
 }

 function createTranscript(){
  const section=h('section',{class:'asset-transcript','aria-label':'Transcript'});
  const head=h('div',{class:'asset-transcript-head'},h('h3',{},'Transcript'));
  const actions=h('div',{class:'asset-transcript-actions'});head.append(actions);
  const body=h('p',{class:'asset-transcript-text'});
  const hint=h('p',{class:'asset-transcript-hint',role:'status'});
  const run=h('button',{type:'button',class:'btn btn-outline'},'Transcribe');
  const copy=h('button',{type:'button',class:'asset-text-action'},'Copy');
  section.append(head,body,hint);
  // Kept here, not written onto the board's item: the board must see the change itself to redraw the card.
  let working=false,known=item.transcript||'';
  function paint(state,words=known){
   const ready=!!words;
   body.textContent=ready?words:'';body.hidden=!ready;
   actions.replaceChildren(...(ready?[copy]:state==='unavailable'?[]:[run]));
   run.disabled=working;run.textContent=working?'Transcribing…':state==='error'?'Try again':'Transcribe';
   run.setAttribute('aria-busy',String(working));
   hint.hidden=ready;hint.removeAttribute('role');
   hint.textContent=ready?'':state==='unavailable'?'Transcription isn’t available for this recording yet.':state==='error'?'The transcript could not be made. Please try again.':working?'Listening to the recording…':'Transcribe to read the words next to the recording.';
   if(state==='error')hint.setAttribute('role','alert');else hint.setAttribute('role','status');
  }
  run.onclick=async()=>{
   if(working||!transcribe)return paint('unavailable');
   working=true;paint('working');
   try{
    const words=await transcribe(item.captureId,item.itemKey);
    working=false;
    if(closing)return;
    if(words){known=words;paint('ready',words);body.classList.add('animate-fade');}
    else paint('unavailable');
   }catch{working=false;if(!closing)paint('error');}
  };
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(body.textContent||'');copy.textContent='Copied';setTimeout(()=>{copy.textContent='Copy';},1400);}catch{/* clipboard may be unavailable */}};
  paint(item.transcript?'ready':'idle');
  return section;
 }

 // The modal grows out of the card it belongs to and returns to it.
 function fromCard(opening){
  const card=node.getBoundingClientRect(),target=modal.getBoundingClientRect();
  if(reduced()||!card.width||!target.width)return Promise.resolve();
  const dx=card.x+card.width/2-(target.x+target.width/2),dy=card.y+card.height/2-(target.y+target.height/2),scale=Math.min(1,card.width/target.width);
  const away={transform:`translate(${dx}px,${dy}px) scale(${scale})`,opacity:0},home={transform:'none',opacity:1};
  return modal.animate(opening?[away,home]:[home,away],{duration:opening?380:240,easing:opening?'cubic-bezier(.22,.8,.25,1)':'cubic-bezier(.4,0,.8,1)',fill:'both'}).finished.catch(()=>{});
 }
 function fadeBackdrop(opening){
  if(reduced())return;
  dialog.animate([{opacity:opening?0:1},{opacity:opening?1:0}],{duration:opening?260:200,easing:'ease',fill:'both'});
 }

 let finished=false;
 const finish=()=>{
  if(finished)return;finished=true;
  if(editor){sync();editor.unmountToolbar();editor.destroy();}
  bar?.dispose();clearTimeout(savedTimer);
  dialog.close();dialog.remove();
  if(editable)render(false);
  onClosed();
 };
 const api={
  dialog,
  close(){
   if(closing)return completion;
   if(dialog.contains(document.activeElement))document.activeElement.blur();
   sync();closing=true;
   fadeBackdrop(false);
   // Never wait on an animation that a throttled page may not play.
   completion=Promise.race([fromCard(false),new Promise(resolve=>setTimeout(resolve,320))]).then(finish);return completion;
  },
  destroy(){closing=true;modal.getAnimations().forEach(a=>a.cancel());finish();},
 };
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 dialog.addEventListener('pointerdown',e=>{if(e.target===dialog)void api.close();});
 dialog.addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();void api.close();});
 closeButton.onclick=()=>{void api.close();};
 dialog.showModal();fadeBackdrop(true);void fromCard(true);
 (editable&&!item.text?editor.root:closeButton).focus({preventScroll:true});
 return api;
}
