import {createDocumentBodyEditor} from './text-editor.js';

// Fragment prose is literal text. Plot/working documents retain the Markdown editor.
export function createCardBodyEditor(host,item){
 if(item.documentFormat!=='plain-text')return createDocumentBodyEditor(host);
 host.classList.add('document-body','fragment-text-body');
 const paste=event=>{
  if(host.contentEditable==='false')return;
  event.preventDefault();document.execCommand('insertText',false,event.clipboardData.getData('text/plain'));
 };
 host.addEventListener('paste',paste);
 return {
  root:host,load:text=>{host.textContent=text||'';},value:()=>host.innerText,
  setEditable:value=>{host.contentEditable=value?'plaintext-only':'false';},
  mountToolbar(){},unmountToolbar(){},destroy(){host.removeEventListener('paste',paste);},
 };
}
