import test from 'node:test';
import assert from 'node:assert/strict';
import {folderFanLayout,createItem} from '../../src/spatial/model.js';
test('Folder fan packs narrowing centered rows without resizing or overlap',()=>{
 const f=createItem('folder',500,600),items=Array.from({length:17},(_,i)=>createItem('sticky',0,0,{id:String(i)})),layout=folderFanLayout(f,items),rows=new Map();
 for(const item of items){const r=layout.get(item.id);assert.equal(r.width,item.width);assert.equal(r.height,item.height);const bottom=r.y+r.height;let baseline=[...rows.keys()].find(y=>Math.abs(y-bottom)<=12);if(baseline===undefined){baseline=bottom;rows.set(baseline,[]);}rows.get(baseline).push(r);}
 let previous=Infinity;assert.ok(rows.size>=3);const bottomRow=[...rows.values()][0];assert.ok(bottomRow[0].y-bottomRow[Math.floor(bottomRow.length/2)].y>2);assert.ok(bottomRow[0].y-bottomRow[Math.floor(bottomRow.length/2)].y<=12);
 for(const [bottom,row]of rows){assert.ok(bottom<f.y);const left=Math.min(...row.map(r=>r.x)),right=Math.max(...row.map(r=>r.x+r.width));assert.equal((left+right)/2,f.x+f.width/2);assert.ok(right-left<=previous);previous=right-left;}
 const rects=[...layout.values()];for(let a=0;a<rects.length;a++)for(let b=a+1;b<rects.length;b++){const x=rects[a],y=rects[b];assert.ok(x.x+x.width<=y.x||y.x+y.width<=x.x||x.y+x.height<=y.y||y.y+y.height<=x.y);}
 assert.equal(folderFanLayout(f,[]).size,0);
});
