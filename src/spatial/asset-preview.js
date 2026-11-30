import {createDocumentView} from './document-view.js';
import {captureRects,animateLayout} from './motion.js';
import {openAssetSheet} from './asset-sheet.js';

// One asset preview for both canvas items and document references.
// Images and document references use the shared document view; voice notes and notes open as an asset sheet.
export function createAssetPreview({owner,form,prepareSource,documents,sheet,onClosed=()=>{}}){
 let session=null;
 function fit(){const s=session;if(!s||s.viewer||s.sheet||s.closing)return;const width=Math.min(s.item.audioUrl?480:640,innerWidth-48),scale=Math.min(width/s.item.width,(innerHeight-140)/s.item.height),height=s.item.height*scale;Object.assign(s.node.style,{position:'fixed',left:'0',top:'0',width:s.item.width+'px',height:s.item.height+'px',transform:`translate(${(innerWidth-s.item.width*scale)/2}px,${Math.max(70,(innerHeight-height)/2)}px) scale(${scale})`,transformOrigin:'0 0'});}
 window.addEventListener('resize',fit);
 const template=form.cloneNode(true);
 function restore(){
  const s=session;if(!s)return;
  if(s.placeholder){s.placeholder.replaceWith(s.node);s.node.style.cssText=s.style;s.node.classList.remove('previewing');}
 }
 function finish(){const s=session;if(!s)return;restore();session=null;s.viewer?.destroy();s.dialog.remove();s.node.focus({preventScroll:true});onClosed();if(s.viewportWidth!==innerWidth||s.viewportHeight!==innerHeight)window.dispatchEvent(new Event('resize'));}
 async function close(){
  const s=session;if(!s)return;if(s.closing)return s.completion;s.closing=true;
  if(s.sheet){s.completion=s.sheet.close();return s.completion;}
  if(s.viewer){s.completion=s.viewer.close();return s.completion;}
  const nodes=new Map([[s.item.id,s.node]]),before=captureRects(nodes);
  restore();
  // Keep the returning card in the top layer until it reaches its real anchor.
  const destination=s.node.getBoundingClientRect();
  s.placeholder=document.createComment('asset preview');s.node.replaceWith(s.placeholder);s.dialog.append(s.node);
  Object.assign(s.node.style,{position:'fixed',left:'0',top:'0',width:s.item.width+'px',height:s.item.height+'px',transform:`translate(${destination.x}px,${destination.y}px) scale(${destination.width/s.item.width})`});
  s.completion=animateLayout(nodes,before).then(()=>{if(session===s)finish();});return s.completion;
 }
 return {
  open(item,node,parent=owner){
   if(session)return;window.addEventListener('resize',fit);
   const dialog=document.createElement('dialog');dialog.className='asset-preview-dialog';parent.append(dialog);
   session={item,node,dialog,style:node.style.cssText,viewportWidth:innerWidth,viewportHeight:innerHeight};
   dialog.addEventListener('keydown',e=>e.stopPropagation());
   dialog.addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();void close();});
   if(item.type==='image'||item.type==='note'){
    dialog.append(template.cloneNode(true));
    session.viewer=createDocumentView({dialog,documents,createSource:documents?.createSource,prepareReference:prepareSource,sourceFor:()=>node,prepareSource:()=>{const style=node.style.cssText;prepareSource(item,node);node.style.cssText=style;},onSave:()=>{},onClosed:finish});
    session.viewer.open(item);return;
   }
   if(sheet){
    dialog.remove();
    session.dialog=null;
    session.sheet=openAssetSheet({item,node,parent,context:sheet,onClosed:()=>{if(session?.item===item){const s=session;session=null;s.node.focus({preventScroll:true});onClosed();}}});
    return;
   }
   dialog.classList.add('asset-card-preview');dialog.setAttribute('aria-label',item.audioUrl?'Voice note preview':'Note preview');
   const button=document.createElement('button');button.type='button';button.className='presentation-close';button.textContent='×';button.setAttribute('aria-label','Close asset');button.onclick=()=>{void close();};dialog.append(button);
   const nodes=new Map([[item.id,node]]),before=captureRects(nodes);
   session.placeholder=document.createComment('asset preview');node.replaceWith(session.placeholder);dialog.append(node);node.classList.add('previewing');
   fit();
   dialog.showModal();void animateLayout(nodes,before);button.focus({preventScroll:true});
  },
  close,
  destroy(){window.removeEventListener('resize',fit);if(!session)return;if(session.sheet){session.sheet.destroy();session=null;return;}session.node.getAnimations().forEach(a=>a.cancel());finish();},
  get isOpen(){return !!session;},
 };
}
