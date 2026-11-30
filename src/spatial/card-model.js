// Shared content projection. Callers own position, stack membership and DOM identity.
// A voice card is its player pill, and the transcript under it once there is one.
export function voiceHeight(transcript) {
 if(!transcript)return 76;
 let units=0;for(const ch of transcript)units+=ch.charCodeAt(0)>255?1:.55;
 return 80+Math.min(5,Math.max(1,Math.ceil(units/15)))*21;
}

export function assetCardModel(asset) {
 return {
  type:asset.kind==='image'?'image':asset.kind==='video'?'video':'sticky',
  width:240,height:asset.kind==='image'?180:asset.kind==='audio'?voiceHeight(asset.transcript):190,
  title:asset.title??(asset.kind==='image'?'Photo':''),
  text:asset.text||'',captureId:asset.captureId,itemKey:asset.itemKey,assetId:asset.id,
  src:asset.kind==='image'||asset.kind==='video'?asset.url:undefined,
  audioUrl:asset.kind==='audio'?asset.url:undefined,noteType:asset.kind==='audio'?'voice':undefined,
  caption:asset.caption,transcript:asset.transcript,capturedAt:asset.capturedAt,
 };
}

export function documentCardModel(document) {
 return {type:'note',width:240,height:180,title:document.title,text:document.text,
  storyId:document.storyId,sourceRevisionId:document.sourceRevisionId,
  documentKind:document.documentKind,documentFormat:document.documentKind==='fragment'?'plain-text':'markdown'};
}

export function attachmentCardModel(attachment) {
 return attachment.kind==='document'?documentCardModel(attachment):assetCardModel(attachment);
}
