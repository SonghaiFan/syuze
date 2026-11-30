import {sampleSpring} from './spring.js';

// Confirmed document presentation/dismissal profiles, shared by canvas viewers.
export const presentationSpring=opening=>{const mass=opening?.48:.32;return {stiffness:100,mass,damping:2*Math.sqrt(100*mass)};};
export function createPresentationMotion(read,paint){
 let flight,raf,token=0;
 function sample(now=performance.now()){
  if(!flight)return;
  const current=read();for(const k of Object.keys(flight.to))current[k]=sampleSpring(flight.from[k],flight.to[k],0,(now-flight.start)/1000,flight.spring).position;
 }
 function run(to,{opening=true,done}={}){
  sample();cancelAnimationFrame(raf);const generation=++token;
  flight={from:{...read()},to,start:performance.now(),spring:presentationSpring(opening)};
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  function tick(now){
   if(generation!==token)return;sample(now);const current=read(),settled=Object.keys(to).every(k=>Math.abs(current[k]-to[k])<.04&&Math.abs(sampleSpring(flight.from[k],to[k],0,(now-flight.start)/1000,flight.spring).velocity)<.15);
   if(reduced||settled){Object.assign(current,to);flight=null;paint();done?.();return;}
   paint();raf=requestAnimationFrame(tick);
  }
  tick(performance.now());
 }
 return {sample,run,cancel(){token++;cancelAnimationFrame(raf);flight=null;}};
}
