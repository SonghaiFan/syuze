const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
function load(file, deps = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const result = { exports: {} };
  vm.runInNewContext(code, { exports: result.exports, require: (id) => { if (!(id in deps)) throw new Error(id); return deps[id]; }, URL, Uint8Array, crypto: globalThis.crypto, btoa, window: { location: { origin: 'https://test.invalid' } }, fetch: async (url) => new Response(url.includes('missing') ? null : 'synthetic audio', { status: url.includes('missing') ? 404 : 200, headers: { 'content-type': 'audio/mp4' } }) }, { filename: file });
  return result.exports;
}
const {canonicalBoard,boardFingerprint}=load('src/domain/board/persistence.ts');
const board={schemaVersion:2,items:[{id:'n',type:'sticky',x:1,y:2,width:180,height:132,title:'',text:'Saved',folderId:null,canvasId:'home',color:'neutral',rotation:0,zIndex:1,radiusKind:1,parentStack:null,audioUrl:'must-not-persist'}]};
const clean=canonicalBoard(board);
assert.equal(clean.items[0].text,'Saved');assert.equal(clean.items[0].audioUrl,undefined);
assert.equal(boardFingerprint(clean),boardFingerprint(JSON.parse(JSON.stringify(clean))));
assert.throws(()=>canonicalBoard({schemaVersion:1,placedCards:[],stickyNotes:[],imageStickers:[]}));
console.log('PASS: native Spatial format strips transient fields and rejects legacy documents.');
