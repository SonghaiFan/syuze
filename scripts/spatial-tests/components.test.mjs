import test from 'node:test';
import assert from 'node:assert/strict';
import {assetCardModel,attachmentCardModel} from '../../src/spatial/card-model.js';
import {folderContentsLayout} from '../../src/spatial/folder-container.js';
import {folderFanLayout} from '../../src/spatial/model.js';
import {sideFolderLayout} from '../../src/spatial/folder-appearance.js';

test('source cards keep asset identity and document snapshots as distinct kinds',()=>{
 const identity={id:'capture:photo',captureId:'capture',itemKey:'photo'};
 const image=assetCardModel({...identity,kind:'image',url:'photo',text:''});
 assert.equal(image.assetId,identity.id);
 assert.equal(image.captureId,'capture');assert.equal(image.type,'image');
 const voice=assetCardModel({...identity,kind:'audio',url:'voice',text:''});
 assert.equal(voice.audioUrl,'voice');assert.equal(voice.src,undefined);
 const doc=attachmentCardModel({kind:'document',storyId:'fragment',sourceRevisionId:'saved-version',documentKind:'fragment',title:'Fragment',text:'Original'});
 assert.equal(doc.type,'note');assert.equal(doc.sourceRevisionId,'saved-version');
 assert.equal(doc.documentFormat,'plain-text');assert.equal(doc.captureId,undefined);
});

test('cell fans keep native geometry and place attachments with their owner',()=>{
 const folder={x:100,y:200,width:320,height:360};
 const primary=[{id:'story:one',width:240,height:180},{id:'story:two',width:240,height:180}];
 const attachment={id:'reference:one:source',ownerStoryId:'one',storyReference:true,width:240,height:190,rotation:3};
 for(const editingCell of [false,true]){
  const expected=editingCell?sideFolderLayout(folder,primary,folderFanLayout):folderFanLayout(folder,primary);
  const actual=folderContentsLayout({...folder,editingCell},[...primary,attachment]);
  for(const card of primary)assert.deepEqual(actual.get(card.id),expected.get(card.id));
  assert.equal(actual.get(attachment.id).x,actual.get('story:one').x+16);
  assert.equal(actual.get(attachment.id).rotation,3);
 }
});
