import test from 'node:test';
import assert from 'node:assert/strict';
import {releaseFolderContents} from '../../src/spatial/folder-actions.js';

test('empty ejects immediately without opening a preview; delete waits for motion and persistence',async()=>{
 const folder={id:'folder:f',domainFolderId:'f'},item={id:'asset',folderId:folder.id,parentStack:'stack'};
 const calls=[],doc={items:[folder,item]};let finish;
 const context={getDocument:()=>doc,itemsIn:()=>[item],eject:(f,items)=>{assert.equal(items[0],item);Object.assign(item,{x:20,y:30,folderId:null});calls.push('eject');return new Promise(resolve=>{finish=resolve;});},save:async()=>calls.push('save'),deleteFolder:async()=>calls.push('delete')};
 const pending=releaseFolderContents(folder.id,true,context);
 assert.deepEqual(calls,['eject','save']);assert.equal(item.parentStack,'stack');assert.equal(item.x,20);
 finish();await pending;assert.deepEqual(calls,['eject','save','delete']);
 calls.length=0;context.eject=()=>Promise.resolve();context.save=async()=>{throw Error('offline');};
 await assert.rejects(releaseFolderContents(folder.id,true,context),/offline/);assert.ok(!calls.includes('delete'));
});
