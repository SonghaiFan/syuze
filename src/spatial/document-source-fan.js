import {attachmentCardModel} from './card-model.js';
import {createAssetPreview} from './asset-preview.js';
import {folderFanLayout} from './model.js';
import {captureRects, animateLayout} from './motion.js';
import {nativeMotionSpring} from './spring.js';

// References keep their own nodes while unfolding and returning to the paper.
export function createDocumentSourceFan(parent,{dialog,createSource,prepareReference,previewForm,documents,sheet}) {
 const layer=document.createElement('div');layer.className='document-source-fan';layer.hidden=true;parent.append(layer);
 const nodes=new Map();let signature='',opened=false,generation=0;
 const preview=createAssetPreview({owner:dialog,form:previewForm,prepareSource:prepareReference,documents,sheet});
 const closePreview=()=>preview.destroy();
 const openReference=(item,card)=>preview.open(item,card);
 function disposeCards(){for(const card of nodes.values()){card._sticky?.editor.destroy();if(!card._sticky)card._document?.editor.destroy();card.querySelector('.voice-bar')?.dispose();}}

 function pause(){layer.querySelectorAll('audio').forEach(a=>a.pause());}
 function position(expanded){
  const items=[...nodes].map(([id,node])=>({id,width:Number(node.dataset.width),height:Number(node.dataset.height)}));
  const positions=folderFanLayout({x:innerWidth/2-30,y:innerHeight-90,width:60},items);
  const values=[...positions.values()];
  const minX=Math.min(...values.map(p=>p.x)),maxX=Math.max(...values.map(p=>p.x+p.width));
  const minY=Math.min(...values.map(p=>p.y));
  const scale=Math.min(1,(innerWidth-40)/(maxX-minX),(innerHeight-150)/(innerHeight-90-minY));
  for(const [id,node]of nodes){
   const p=positions.get(id),{width,height}=p,x=expanded?innerWidth/2+(p.x-innerWidth/2)*scale:innerWidth/2-width*.12,
    y=expanded?innerHeight-90+(p.y-(innerHeight-90))*scale:innerHeight-100;
   Object.assign(node.style,{width:width+'px',height:height+'px',transform:`translate(${x}px,${y}px) scale(${expanded?scale:.24})`});
  }
 }
 return {
  update(refs){
   const next=JSON.stringify(refs);if(next===signature)return;signature=next;closePreview();pause();disposeCards();nodes.clear();layer.replaceChildren();
   refs.forEach((ref,index)=>{
    const item={...attachmentCardModel(ref),id:`reference:${ref.id}`,color:'neutral',radiusKind:1,x:0,y:0,rotation:0,zIndex:0};
    const card=createSource(item);card.classList.add('document-source-card');card.dataset.width=item.width;card.dataset.height=item.height;card.dataset.sourceId=ref.id;
    layer.append(card);prepareReference(item,card);
    if(ref.kind==='image'){const image=card.querySelector('img');const size=()=>{if(image.naturalWidth&&image.naturalHeight){item.height=Math.max(120,Math.min(480,item.width*image.naturalHeight/image.naturalWidth));card.dataset.height=item.height;if(!preview.isOpen)position(opened);}};image.addEventListener('load',size);if(image.complete)size();}
    card.addEventListener('click',e=>{if(e.target.closest('button,input,audio'))return;e.stopImmediatePropagation();openReference(item,card);},true);
    card.addEventListener('dblclick',e=>e.stopImmediatePropagation(),true);
    card.addEventListener('keydown',e=>{if(e.target!==card||e.key!=='Enter')return;e.preventDefault();e.stopImmediatePropagation();openReference(item,card);},true);
    nodes.set(String(index),card);layer.append(card);
   });
   if(!refs.length){const empty=document.createElement('p');empty.textContent='No sources';layer.append(empty);}
   position(opened);
  },
  async toggle(value){
   opened=value;const token=++generation;layer.hidden=false;layer.inert=!value;
   const before=captureRects(nodes);position(value);
   await animateLayout(nodes,before,{spring:()=>nativeMotionSpring(value?'unfold':'refold')});
   if(token===generation&&!opened){layer.hidden=true;pause();}
  },
  suspend(){closePreview();++generation;layer.hidden=true;pause();},
  resume(){layer.hidden=!opened;position(opened);},
  destroy(){closePreview();disposeCards();++generation;pause();for(const n of nodes.values())n.getAnimations().forEach(a=>a.cancel());layer.remove();},
 };
}
