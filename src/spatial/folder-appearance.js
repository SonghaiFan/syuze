// Presentation only: the three containers keep the native folder identity and motion.
const backs = {
 assets: 'M1 43 Q1 1 40 1 H57 Q73 1 87 12 L119 34 H206 Q239 34 239 66 V164 Q239 199 205 199 H35 Q1 199 1 164 Z',
 development: 'M1 44 Q1 16 30 16 H210 Q239 16 239 44 V170 Q239 199 210 199 H30 Q1 199 1 170 Z',
 editing: 'M1 24 Q1 1 25 1 H198 Q220 1 220 23 V112 Q220 119 226 124 L234 131 Q239 135 239 143 V176 Q239 187 225 187 H25 Q1 187 1 164 Z',
};

export function renderFolderAppearance(node, item) {
 if(item.type !== 'folder') return;
 const kind = item.editingCell ? 'editing' : item.developmentCell ? 'development' : 'assets';
 node.dataset.folderKind = kind;
 node.dataset.folderSequence = String(((parseInt(item.title, 10) || 1) - 1) % 9 + 1).padStart(2, '0');
 const lid = node.querySelector('.folder-lid');
 if(lid) {lid.dataset.sequence = node.dataset.folderSequence;lid.dataset.hinge = kind === 'editing' ? 'side' : 'bottom';}
 const back = node._folderBack;
 if(back && back.dataset.folderKind !== kind) {
  back.dataset.folderKind = kind;
  back.querySelector('path').setAttribute('d', backs[kind]);
 }
}

// Rotate the original upward fan geometry to the right, preserving card sizes and gaps.
export function sideFolderLayout(folder, items, fanLayout) {
 const turned = fanLayout({x:folder.y,y:-folder.x-folder.width,width:folder.height,height:folder.width},items.map(i=>({...i,width:i.height,height:i.width})));
 return new Map(items.map(i=>{const p=turned.get(i.id);return [i.id,{x:-p.y-p.height,y:p.x,width:i.width,height:i.height,rotation:0}];}));
}

export function sideFolderPocket(item, folder, style, hidden=false) {
 const scale=Math.min(folder.width*.82/item.width,folder.height*.82/item.height);
 const centerX=folder.x+folder.width*(hidden?.9:1)+(hidden?0:style.lift*.4)-item.width*scale/2;
 const centerY=folder.y+folder.height*.5+style.x;
 return `translate(${centerX-item.width/2}px,${centerY-item.height/2}px) rotate(${style.angle}deg) scale(${scale})`;
}
