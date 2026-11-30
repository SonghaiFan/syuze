import {animateCamera} from './motion.js';
import {springFrames} from './spring.js';

// The phases are four workspaces side by side on one long canvas: Assets, Development, Editing, then the
// Memoir. Only the one being worked in is drawn. Switching is a real camera move: the workspace being
// left is kept in the world, laid out beside the next one, and the camera flies across (panning and
// zooming together) before the one that was left is let go.
//
// The first time a phase is entered, its documents are written by AI (a placeholder for now), which takes
// a while. The old workspace is kept until the work is done, and as each document arrives the originals
// it was made from fly in from the left and land beside it, in the pending area. That is what the wait
// is for. Every later visit is just the camera move.
const ORDER=['assets','development','editing'];
const GAP=600;
const flight={stiffness:170,damping:21,mass:1};
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;

export const isForward=(from,to)=>ORDER.indexOf(to)>ORDER.indexOf(from);

/** The same thing in two phases: an original (as itself, or as a source of a Fragment) or a document (as itself, or as a source). */
export const thingKey=item=>item.captureId&&item.itemKey?`a:${item.captureId}:${item.itemKey}`:item.storyId?`s:${item.storyId}`:null;
const pose=style=>{const m=new DOMMatrix(style.transform==='none'?undefined:style.transform);return {x:m.e,y:m.f,angle:Math.atan2(m.b,m.a),w:parseFloat(style.width)||0,h:parseFloat(style.height)||0};};
const lerp=(a,b,p)=>a+(b-a)*p;

// Horizontal extent a phase occupies, in world units. Items in a folder are placed by the folder. The area a
// phase always reserves counts too: documents written later (the first visit) land there, so the old and
// the new workspace must never overlap, whatever is on the board right now.
const RESERVED={assets:{min:-1000,max:1300},development:{min:-800,max:1500},editing:{min:-800,max:1500}};
function span(doc){
 const area=RESERVED[doc.phase]||{min:0,max:0};
 let min=area.min,max=area.max;
 for(const item of doc.items)if(!item.folderId){min=Math.min(min,item.x);max=Math.max(max,item.x+(item.width||0));}
 for(const cell of doc.developmentTable||[]){min=Math.min(min,cell.x);max=Math.max(max,cell.x+320);}
 return {min,max};
}

/** Call before the next phase is drawn: keep the workspace being left in the world, clear of the next one. */
export function beginPhasePan({world,previous,next,camera,first=false}){
 if(reduced())return null;
 const from=ORDER.indexOf(previous.phase),to=ORDER.indexOf(next.phase);
 if(from<0||to<0||from===to)return null;
 const left=span(previous),arriving=span(next),forward=to>from;
 // Forward the next workspace lies to the right of the old one; backward, to the left.
 const offset=forward?-(left.max-arriving.min+GAP):arriving.max-left.min+GAP;
 const ghost=document.createElement('div');
 Object.assign(ghost.style,{position:'absolute',inset:'0',pointerEvents:'none',transform:`translate(${offset}px,0px)`});
 ghost.setAttribute('aria-hidden','true');ghost.inert=true;
 for(const child of world.children){
  if(child.classList.contains('stack-scrim'))continue;
  const copy=child.cloneNode(true);copy.removeAttribute('id');copy.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));copy.querySelectorAll('audio').forEach(n=>n.remove());
  ghost.append(copy);
 }
 world.append(ghost);
 // Pictures of what the next workspace is made from, keyed by what they are.
 const wanted=new Set(next.items.map(thingKey).filter(Boolean)),flyers=new Map();
 for(const clone of ghost.querySelectorAll('[data-id]')){
  const item=previous.items.find(i=>i.id===clone.dataset.id),key=item&&thingKey(item);
  if(key&&wanted.has(key))flyers.set(key,clone);
 }
 return {ghost,offset,camera,flyers,first,ended:false,timer:0,started:performance.now()};
}

/** Let the old workspace go. */
export function endPhasePan(pan){
 if(!pan||pan.ended)return;
 pan.ended=true;clearTimeout(pan.timer);pan.ghost.remove();
}
// A first visit keeps the old workspace until nothing has arrived for a while (or a minute has passed).
const keepAlive=pan=>{clearTimeout(pan.timer);pan.timer=setTimeout(()=>endPhasePan(pan),performance.now()-pan.started>60000?0:6000);};

/**
 * Fly the originals behind these new cards to them. Returns the ids it now owns, so they are not also
 * given the ordinary arrival animation.
 */
function deliver(pan,{nodes,next,ids}){
 const claimed=new Set(),samples=springFrames({p:0},{p:1},{},flight),duration=samples.at(-1).time*1000||1,arriving=[],documents=[];
 for(const id of ids){
  const node=nodes.get(id),item=next.items.find(i=>i.id===id);if(!node||!item)continue;
  const clone=pan.flyers.get(thingKey(item));
  if(clone&&!clone.dataset.flown)arriving.push({id,node,clone});
  else if(item.references?.length)documents.push({id,node});
 }
 arriving.forEach(({id,node,clone},index)=>{
  const delay=index*70,from=pose(getComputedStyle(clone)),to=pose(getComputedStyle(node));
  // The picture lives in the old workspace's frame; the real card is already where it will stay.
  to.x-=pan.offset;
  // Cards were small inside their folder; they travel at the size they arrive in.
  if(from.w<to.w*.7){from.w=to.w;from.h=to.h;}
  clone.dataset.flown='true';node.style.opacity='0';claimed.add(id);
  clone.animate(samples.map(s=>{const p=s.values.p;return {transform:`translate(${lerp(from.x,to.x,p)}px,${lerp(from.y,to.y,p)}px) rotate(${lerp(from.angle,to.angle,p)}rad)`,width:`${lerp(from.w,to.w,p)}px`,height:`${lerp(from.h,to.h,p)}px`,offset:Math.min(1,s.time*1000/duration)};}),{duration,delay,easing:'linear',fill:'both'});
  setTimeout(()=>{node.style.opacity='';},delay+Math.max(0,duration-80));
  setTimeout(()=>clone.remove(),delay+duration+280);
 });
 // A document built from sources appears once they have landed (at once, if its stack was already waiting):
 // it bursts out of the centre of the stack and settles with a little spring.
 const rise=springFrames({p:0},{p:1},{},{stiffness:230,damping:14,mass:1}),riseDuration=rise.at(-1).time*1000||1;
 for(const {id,node} of documents){
  const delay=arriving.length?arriving.length*70*.6+duration*.55:0;
  claimed.add(id);
  // Scale inside the card's own transform: the `scale` property would be applied outside its position and pull it toward the canvas origin.
  const base=pose(getComputedStyle(node));
  const entrance=node.animate(rise.map(s=>{const p=s.values.p;return {opacity:Math.min(1,p*4),transform:`translate(${base.x}px,${base.y}px) rotate(${base.angle}rad) scale(${.3+.7*p})`,offset:Math.min(1,s.time*1000/riseDuration)};}),{duration:riseDuration,delay,easing:'linear',fill:'both'});
  // A held fill would keep overriding the card's own transform and opacity.
  setTimeout(()=>entrance.cancel(),delay+riseDuration+60);
 }
 return claimed;
}

/** Call once the next phase is drawn and its camera is where it will stay. */
export function playPhasePan(pan,{world,nodes,next}){
 if(!pan)return;
 const {camera,offset,ghost}=pan;
 // Start where the old workspace looks exactly as it did, then travel to the next one's own camera.
 const start=`translate(${camera.x-offset*camera.scale}px,${camera.y}px) scale(${camera.scale})`;
 animateCamera(world,start,world.style.transform,{spring:{stiffness:90,damping:18}}).finally(()=>{if(!pan.first)endPhasePan(pan);});
 if(pan.first){
  deliver(pan,{nodes,next,ids:[...nodes.keys()]});
  keepAlive(pan);
 }
 setTimeout(()=>{if(!pan.first)endPhasePan(pan);},2500);
}

/** New cards appearing while a first visit is still waiting for its documents. Returns the ids taken over. */
export function arriveInPhase(pan,{nodes,next,ids}){
 if(!pan||pan.ended||!pan.first)return new Set();
 const claimed=deliver(pan,{nodes,next,ids});
 if(claimed.size)keepAlive(pan);
 return claimed;
}
