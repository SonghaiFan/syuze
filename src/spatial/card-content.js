import {mountAssetCard} from './asset-card.js';
import {mountDocumentCard} from './document-card.js';
import {mountFolderContainer} from './folder-container.js';

// Content components share the canvas shell; they never replace the item's DOM node.
export function mountCardContent(item,node,surface,context){
 if(item.type==='note')return mountDocumentCard(item,node,surface,context);
 if(item.type==='folder')return mountFolderContainer(item,node,surface,context);
 if(['sticky','image','video'].includes(item.type))return mountAssetCard(item,node,surface,context);
 // Keep legacy web clips readable without offering a second asset system.
 const {el,svg}=context;
 if(item.type==='webclip'){surface.append(el('div',{class:'clip-title'},item.title||'Web link'));if(item.src)surface.append(el('img',{class:'clip-preview',src:item.src,alt:item.title||'Web reference',draggable:'false'}));else{const placeholder=el('div',{class:'clip-placeholder'});placeholder.innerHTML=svg('webclip');placeholder.append(el('strong',{},item.url ? new URL(item.url).hostname : 'Web link'));surface.append(placeholder);}const footer=el('div',{class:'clip-footer'});footer.innerHTML=svg('external');footer.append(el('span',{},item.url?new URL(item.url).hostname:'Add a link'));surface.append(footer);}
}

// The board and small product previews share this shell and their native content.
export function createItemCard(item,context){
 const {el}=context;
 const node=el('article',{class:'item','data-id':item.id,tabindex:'0','aria-label':`${item.type}: ${item.title || 'Untitled'}`});
 node.classList.add(item.type);node.classList.toggle('soft',item.radiusKind!==0);
 node.classList.toggle('voice-item',item.noteType==='voice'||!!item.audioUrl);
 const surface=el('div',{class:'surface'});node.append(surface);
 mountCardContent(item,node,surface,context);
 return node;
}
