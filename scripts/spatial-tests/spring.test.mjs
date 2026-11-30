import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleSpring,springFrames,projectInertia,createVelocityTracker} from '../../src/spatial/spring.js';
const close=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
test('spring satisfies initial position and velocity in all damping regimes',()=>{
  for(const damping of [0,10,20,40]){
    const s=sampleSpring(25,100,-17,0,{stiffness:100,damping});close(s.position,25);close(s.velocity,-17);
    const h=.000001,p=sampleSpring(25,100,-17,h,{stiffness:100,damping});close((p.position-25)/h,-17,.01);
  }
});
test('reversing a spring preserves both position and speed at the handoff',()=>{
  const first=sampleSpring(0,300,0,.14);
  const second=sampleSpring(first.position,0,first.velocity,0);
  close(first.position,second.position);close(first.velocity,second.velocity);
  assert.ok(sampleSpring(first.position,0,first.velocity,.001).position>first.position,'momentum survives reversed target');
});
test('spring samples settle exactly without cutting appreciable speed',()=>{
  const frames=springFrames({x:0,sx:.2,angle:-.2},{x:500,sx:1,angle:0});
  assert.deepEqual(frames.at(-1).values,{x:500,sx:1,angle:0});
  assert.ok(Math.abs(frames.at(-2).velocity.x)<.3);
  assert.ok(frames.at(-1).time<2);
  assert.ok(frames.some(f=>f.values.x>500),'underdamped motion has restrained overshoot');
});
test('inertia projects the direction and bounds total distance',()=>{
  assert.deepEqual(projectInertia({x:70,y:-35}),{x:10,y:-5});
  const p=projectInertia({x:3000,y:4000},{maxDistance:100});close(Math.hypot(p.x,p.y),100);close(p.y/p.x,4/3);
  assert.throws(()=>projectInertia({x:1,y:1},{decay:0}),RangeError);
});
test('release speed uses recent movement and expires after holding still',()=>{
  const v=createVelocityTracker();v.add(0,0,0);v.add(10,5,10);v.add(20,10,20);
  assert.deepEqual(v.sample(20),{x:1000,y:500});
  assert.deepEqual(v.sample(130),{x:0,y:0});
  v.add(21,11,150);assert.deepEqual(v.sample(150),{x:0,y:0});
  v.reset();assert.deepEqual(v.sample(160),{x:0,y:0});
});
test('WAAPI reversal samples resolve initial acceleration at one millisecond',()=>{
  const incoming=sampleSpring(20,320,0,.1);
  const frames=springFrames({x:incoming.position},{x:20},{x:incoming.velocity});
  assert.equal(frames[1].time,.001);
  const exact=sampleSpring(incoming.position,20,incoming.velocity,.001);
  close(frames[1].values.x,exact.position);
  const intervalSpeed=(frames[1].values.x-frames[0].values.x)/.001;
  assert.ok(intervalSpeed>incoming.velocity*.95,'first interval does not discard incoming momentum');
});
