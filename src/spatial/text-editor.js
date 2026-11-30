import {createNotesToolbar} from './notes-toolbar.js';
import {createMdxEditor} from './vendor/mdx-lite.js';
import {DOCUMENT_SIZE} from './model.js';

export function documentReadingLayout({width=DOCUMENT_SIZE.width,height=DOCUMENT_SIZE.height,pad=width*26/280}={}){
 const scale=Math.min(innerHeight/height,(innerWidth-44)/width),readingWidth=(width-2*pad)*scale,contentWidth=Math.min(760,innerWidth-44);
 return {scale,paperX:(innerWidth-width*scale)/2,paperY:(innerHeight-height*scale)/2,x:(innerWidth-readingWidth)/2,width:readingWidth,contentWidth,textScale:readingWidth/contentWidth};
}

export const createRichTextEditor=createMdxEditor;

// Documents and image bodies share typography, editor plugins and selection UI.
export function createDocumentBodyEditor(host){
 host.classList.add('document-body');
 const editor=createMdxEditor(host),setEditable=editor.setEditable,destroy=editor.destroy;
 let toolbar,editable=false;
 editor.setEditable=value=>{editable=Boolean(value);setEditable(value);toolbar?.update();};
 editor.mountToolbar=(container,{id='notes-toolbar'}={})=>{
  toolbar?.destroy();toolbar=createNotesToolbar({id,editor:editor.root,onFormat:command=>editor.format(command),getFormatState:command=>editor.formatState(command),isActive:()=>editable});
  container.append(toolbar.element);return toolbar;
 };
 editor.unmountToolbar=()=>{toolbar?.destroy();toolbar=undefined;};
 editor.destroy=()=>{editor.unmountToolbar();destroy();};
 return editor;
}
