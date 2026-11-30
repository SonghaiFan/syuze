import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeMotionSpring,nativePullShouldDetach,sampleSpring} from '../../src/spatial/spring.js';
test('Recovered pull gate is strict, magnification-adjusted, and time-or-distance',()=>{
 assert.equal(nativePullShouldDetach(800,300,400,1),false);
 assert.equal(nativePullShouldDetach(801,0,0,1),true);
 assert.equal(nativePullShouldDetach(1,301,400,1),true);
 assert.equal(nativePullShouldDetach(1,250,0,2),false);
 assert.equal(nativePullShouldDetach(1,251,0,2),true);
});
test('Native random mass ranges and per-operation physical parameters',()=>{
 for(const [kind,k,c,min,max]of [['unfold',240,20,.8,.96],['pullReturn',400,24,.512,.768]]){
  for(const u of [0,.5,1]){const p=nativeMotionSpring(kind,()=>u);assert.equal(p.stiffness,k);assert.equal(p.damping,c);assert.ok(Math.abs(p.mass-(min+(max-min)*u))<1e-12);}
 }
 assert.deepEqual(nativeMotionSpring('lidOpen'),{stiffness:100,damping:10,mass:.64});
});
test('CA disallowed overdamping maps to finite critical return without overshoot',()=>{
 for(const kind of ['refold','lidClose']){const p=nativeMotionSpring(kind,()=>.5);assert.ok(Math.abs(p.damping**2-4*p.mass*p.stiffness)<1e-10);for(const t of [0,.01,.1,.3,1]){const r=sampleSpring(1,0,0,t,p);assert.ok(Number.isFinite(r.position)&&r.position>=0&&r.position<=1);}}
});
test('Recovered drop uses distinct gather and sink mass distributions',()=>{
 for(const [kind,min,max] of [['dropGather',.1152,.1536],['dropSink',.0768,.1536]]){
  for(const u of [0,.5,1]){const p=nativeMotionSpring(kind,()=>u);assert.ok(Math.abs(p.mass-(min+(max-min)*u))<1e-12);assert.equal(p.stiffness,100);assert.ok(Math.abs(p.damping**2-400*p.mass)<1e-10);}
 }
});
