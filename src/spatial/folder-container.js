import {folderFanLayout} from './model.js';
import {sideFolderLayout} from './folder-appearance.js';

// Business membership arrives from the bridge; this component owns only presentation.
export function folderContentsLayout(folder,children){
 const primary=children.filter(i=>!i.storyReference);
 // A stack stays one tile in the fan: its top card leads and the others sit beneath it. Clicking the stack expands it.
 const tops=new Map();for(const item of primary)if(item.parentStack){const top=tops.get(item.parentStack);if(!top||item.zIndex>top.zIndex)tops.set(item.parentStack,item);}
 const lead=primary.filter(item=>!item.parentStack||tops.get(item.parentStack)===item);
 const layout=folder.editingCell?sideFolderLayout(folder,lead,folderFanLayout):folderFanLayout(folder,lead);
 for(const item of primary){
  const top=item.parentStack&&tops.get(item.parentStack),pose=top&&top!==item&&layout.get(top.id);
  if(pose)layout.set(item.id,{x:pose.x+(pose.width-item.width)/2,y:pose.y+(pose.height-item.height)/2,width:item.width,height:item.height,rotation:item.rotation||0});
 }
 for(const reference of children.filter(i=>i.storyReference)){
  const pose=layout.get('story:'+reference.ownerStoryId);
  if(pose)layout.set(reference.id,{...reference,x:pose.x+16,y:pose.y+12,rotation:reference.rotation});
 }
 return layout;
}

export function mountFolderContainer(item,node,surface,{el,svg,getDocument,enterFolder}){
 node._folderBack=el('div',{class:'folder-back','aria-hidden':'true'});node._folderBack.innerHTML='<svg viewBox="0 0 240 200" preserveAspectRatio="none"><path d="M1 43 Q1 1 40 1 H57 Q73 1 87 12 L119 34 H206 Q239 34 239 66 V164 Q239 199 205 199 H35 Q1 199 1 164 Z"/></svg>';surface.append(el('div',{class:'folder-lid'}));const count=getDocument().items.filter(i=>i.folderId===item.id&&(!item.developmentCell||i.storyId&&!i.storyReference)).length;const label=el('div',{class:'folder-label'});label.append(el('div',{class:'folder-count'},`${count} ${item.editingCell?'Plots':item.developmentCell?'Fragments':'items'}`),document.createTextNode(item.title));surface.append(label,el('span',{class:'folder-symbol'},'☆'));const open=el('div',{class:'folder-open'});open.innerHTML=svg('up');surface.append(open);
 if(item.domainFolderId&&!item.developmentCell){
  const expand=el('button',{class:'fb-folder-expand',type:'button',title:'Open as space','aria-label':'Open as space'});expand.innerHTML=svg('external');
  expand.addEventListener('pointerdown',e=>e.stopPropagation());
  expand.addEventListener('dblclick',e=>e.stopPropagation());
  expand.addEventListener('click',e=>{e.stopPropagation();const current=getDocument().items.find(i=>i.id===item.id);if(current)enterFolder(current);});
  surface.append(expand);
 }

}
