import {captureRects,animateLayout} from './motion.js';
// A visible demonstration pointer; it never dispatches input or changes selection itself.
export function createDemoPointer(world){
 const cursor=document.createElement('div');cursor.className='demo-cursor';cursor.setAttribute('aria-hidden','true');
 cursor.innerHTML='<svg viewBox="0 0 24 32"><path d="M2 2v25l6-7 5 10 5-3-5-9h9Z" fill="#252927" stroke="white" stroke-width="2"/></svg><span>演示光标</span>';
 const marquee=document.createElement('div');marquee.className='demo-marquee';marquee.hidden=true;
 world.append(marquee,cursor);let point={x:0,y:0};const animations=new Set();
 const run=async(node,frames,duration)=>{const animation=node.animate(frames,{duration:matchMedia('(prefers-reduced-motion: reduce)').matches?1:duration,easing:'cubic-bezier(.22,.8,.25,1)',fill:'both'});animations.add(animation);await animation.finished.catch(()=>{});animation.cancel();animations.delete(animation);};
 const move=async(x,y)=>{const from=`translate(${point.x}px,${point.y}px)`,to=`translate(${x}px,${y}px)`;point={x,y};cursor.style.transform=to;await run(cursor,[{transform:from},{transform:to}],650);};
 return {
  async select(bounds,scale){
   const padding=16/scale,x=bounds.x-padding,y=bounds.y-padding,w=bounds.width+padding*2,h=bounds.height+padding*2;
   cursor.style.width=`${24/scale}px`;cursor.querySelector('span').style.fontSize=`${12/scale}px`;
   cursor.hidden=false;cursor.querySelector('span').textContent='框选素材';
   await move(x,y);Object.assign(marquee.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px',borderWidth:1.5/scale+'px'});marquee.hidden=false;
   await Promise.all([move(x+w,y+h),run(marquee,[{width:'0px',height:'0px'},{width:w+'px',height:h+'px'}],650)]);
   marquee.hidden=true;cursor.querySelector('span').textContent='组成 Stack';
  },
  move,
  press(){cursor.dataset.pressed='true';},
  release(){delete cursor.dataset.pressed;},
  async dragTo(x,y,spring){
   const moving=new Map([['cursor',cursor]]),before=captureRects(moving);
   point={x,y};cursor.style.transform=`translate(${x}px,${y}px)`;
   await animateLayout(moving,before,{spring,preserveVelocity:false});
  },
  label(text){cursor.querySelector('span').textContent=text;},
  destroy(){animations.forEach(a=>a.cancel());cursor.remove();marquee.remove();}
 };
}
