import test from 'node:test';
import assert from 'node:assert/strict';
import {resizeCard} from '../../src/spatial/model.js';
const point=(i,sx,sy)=>{const r=i.rotation*Math.PI/180,x=sx*i.width/2,y=sy*i.height/2;return {x:i.x+i.width/2+x*Math.cos(r)-y*Math.sin(r),y:i.y+i.height/2+x*Math.sin(r)+y*Math.cos(r)};};
test('All image corners preserve ratio and the opposite anchor under rotation',()=>{
 for(const rotation of [0,27,-68])for(const direction of ['nw','ne','sw','se']){
  const before={x:41,y:57,width:320,height:180,rotation},sx=direction.includes('e')?1:-1,sy=direction.includes('s')?1:-1;
  const after={...before,...resizeCard(before,direction,sx*67,sy*39,true)},a=point(before,-sx,-sy),b=point(after,-sx,-sy);
  assert.ok(after.width>before.width);assert.ok(Math.abs(after.height/after.width-180/320)<1e-10);
  assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<1e-10);
 }
});
test('Sticky edge grips change one dimension and keep the opposite edge anchored',()=>{
 const before={x:40,y:50,width:220,height:200,rotation:0};
 assert.deepEqual(resizeCard(before,'w',-30,90),{x:10,y:50,width:250,height:200});
 assert.deepEqual(resizeCard(before,'n',90,-30),{x:40,y:20,width:220,height:230});
});
