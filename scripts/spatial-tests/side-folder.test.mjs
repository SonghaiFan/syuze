import test from 'node:test';
import assert from 'node:assert/strict';
import {folderFanLayout} from '../../src/spatial/model.js';
import {sideFolderLayout,sideFolderPocket} from '../../src/spatial/folder-appearance.js';

test('side-opening fan preserves native card sizes and spacing, entirely to the right',()=>{
 const folder={x:-200,y:100,width:320,height:360};
 const items=Array.from({length:9},(_,i)=>({id:String(i),width:150+i*12,height:220+i*7}));
 const original=structuredClone(items);
 const poses=[...sideFolderLayout(folder,items,folderFanLayout).values()];
 poses.forEach((p,i)=>{assert.equal(p.width,items[i].width);assert.equal(p.height,items[i].height);assert.ok(p.x>=folder.x+folder.width+24);});
 for(let i=0;i<poses.length;i++)for(let j=i+1;j<poses.length;j++){
  const a=poses[i],b=poses[j];assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y);
 }
 assert.deepEqual(items,original);
});

test('side pocket exposes the right edge while hidden cards stay inside the folder',()=>{
 const folder={x:100,y:200,width:320,height:360},item={width:210,height:297};
 const style={angle:0,x:0,lift:10};
 const measure=hidden=>{const t=sideFolderPocket(item,folder,style,hidden),[x,y]=t.match(/translate\(([^p]+)px,([^p]+)px\)/).slice(1).map(Number),scale=Number(t.match(/scale\(([^)]+)\)/)[1]);return {cx:x+item.width/2,cy:y+item.height/2,half:item.width*scale/2};};
 const peek=measure(false),hidden=measure(true);
 assert.equal(peek.cy,folder.y+folder.height/2);
 assert.ok(peek.cx+peek.half>folder.x+folder.width);
 assert.ok(hidden.cx+hidden.half<folder.x+folder.width);
 assert.ok(hidden.cx-hidden.half>=folder.x);
});
