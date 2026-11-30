import {createRichTextEditor} from './text-editor.js';

// Notes, images and voice use the same content in the canvas and attachment fan.
export function mountAssetCard(item,node,surface,{el,voiceBar,getDocument,checkpoint,save,render}){
 if(item.type==='sticky'){
  const title=el('h2',{class:'item-title'},item.title);let body=el('div',{class:'item-body rich-text',contenteditable:'false',spellcheck:'true'});
  if(item.audioUrl||item.noteType==='voice'){surface.append(voiceBar(item));if(item.transcript)surface.append(el('p',{class:'voice-transcript'},item.transcript));}surface.append(title,body);const editor=createRichTextEditor(body);body=editor.root;editor.load(item.text);
  node._sticky={title,body,editor,text:item.text};
  const sync=()=>{
   const current=getDocument().items.find(i=>i.id===item.id);if(!current||current.storyReference||current.editable===false)return;
   const nextTitle=title.innerText.slice(0,1000),nextText=editor.value().slice(0,200000);
   if(current.title===nextTitle&&current.text===nextText)return;
   if(!node._stickyEditing||!node._stickyCheckpoint){checkpoint();node._stickyCheckpoint=true;}
   current.title=nextTitle;current.text=nextText;node._sticky.text=nextText;save();
  };
  for(const field of [title,body]){
   field.addEventListener('input',e=>{if(!e.isComposing)sync();});
   field.addEventListener('compositionend',sync);
   field.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){e.preventDefault();e.stopPropagation();e.target.blur();}else if(field===title&&e.key==='Enter'&&!e.isComposing){e.preventDefault();body.focus();}});
  }
  node.addEventListener('focusout',()=>requestAnimationFrame(()=>{
   if(!node._stickyEditing||node.contains(document.activeElement))return;
   sync();node._stickyEditing=false;
   for(const field of [title,body]){if(field===body)editor.setEditable(false);else field.removeAttribute('contenteditable');field.removeAttribute('role');field.removeAttribute('aria-label');field.removeAttribute('tabindex');}
   const current=getDocument().items.find(i=>i.id===item.id);if(current){title.textContent=current.title;render(false);}
  }));
 }

 if(item.type==='image'){if(item.src)surface.append(el('img',{src:item.src,alt:item.title||'Image',draggable:'false'}));else if(item.captureId)surface.append(el('div',{class:'photo-pending',role:'status'},'Photo waiting to sync from phone'));}
 if(item.type==='video'){surface.append(el('video',{src:item.src||'',muted:'',preload:'metadata',playsinline:''}));}
}
