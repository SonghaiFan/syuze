// Image-only adornments. Layout, editing, scrolling and transitions belong to
// the shared document view; this module does not create a viewer or editor.
export function createImageExtras(){
 const aside=document.createElement('dl');aside.className='image-info';
 const caption=document.createElement('div');caption.className='image-caption';caption.hidden=true;
 const field=document.createElement('div');field.className='image-caption-text';caption.append(field);
 let bound=null;
 function metadata(label,value){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;aside.append(dt,dd);}
 function filename(item){try{const url=new URL(item.src,location.href);return item.title||(url.protocol==='data:'?'':decodeURIComponent(url.pathname.split('/').pop()))||'Unknown';}catch{return item.title||'Unknown';}}
 function captured(value){const date=value?new Date(value):null;return date&&!Number.isNaN(date.getTime())?date.toLocaleDateString(document.documentElement.lang||undefined,{year:'numeric',month:'short',day:'numeric'}):'Unknown';}
 // A caption is the photo's own line of words, printed under it (and in the memoir).
 function commitCaption(){
  if(!bound?.onSave)return;
  const next=field.innerText.replace(/\s*\n+\s*/g,' ').trim().slice(0,500);
  if(next===bound.saved)return;
  bound.saved=next;void bound.onSave(bound.item,next);
 }
 field.addEventListener('blur',commitCaption);
 field.addEventListener('input',()=>{if(!field.textContent)field.replaceChildren();});
 field.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();field.blur();}});
 return {aside,caption,
  render(item,image){
   aside.replaceChildren();metadata('Resolution',image.naturalWidth&&image.naturalHeight?`${image.naturalWidth} × ${image.naturalHeight}`:'Unknown');
   if(item.captureId)metadata('Captured',captured(item.capturedAt));else{metadata('Filename',filename(item));metadata('Date','Unknown');}
  },
  bindCaption(item,onSave){
   const editable=!!onSave&&!!item.captureId,text=item.caption||'';
   caption.hidden=!(editable||text);field.textContent=text;field.dataset.placeholder='Add a caption…';
   if(editable){field.setAttribute('contenteditable','plaintext-only');field.setAttribute('role','textbox');field.setAttribute('aria-label','Caption');field.spellcheck=true;}
   else for(const name of ['contenteditable','role','aria-label'])field.removeAttribute(name);
   bound={item,onSave:editable?onSave:null,saved:text.trim()};
  },
  commitCaption,
  unbindCaption(){bound=null;caption.hidden=true;field.replaceChildren();},
 };
}
