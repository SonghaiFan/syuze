// Local, synthetic fixtures only. Never reads Fabula accounts or browser storage.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const upstream=resolve(process.env.SPATIAL_REFERENCE||resolve(root,'../whie-board'));
const fixture=`
Math.random=()=>.5;
window.fixture=({createDocument,createItem,createStack})=>{
 const d=createDocument(),base={canvasId:d.currentCanvas,folderId:null,color:'neutral',radiusKind:1};
 const make=(type,id,x,y,extra={})=>createItem(type,x,y,{...base,id,title:id,...extra});
 d.items=[make('folder','folder',850,150),make('folder','other',1200,150),
 ...[0,1,2].map(i=>make('sticky','child'+i,30+i*30,40,{folderId:'folder',text:'A memory '+i})),
 make('sticky','loose',150,200,{text:'A loose note'}),make('sticky','stack0',150,500),make('sticky','stack1',170,510),
 make('image','photo',450,500,{src:'/fixture.svg',width:240,height:160}),make('note','document',600,500,{text:'A remembered afternoon.\\n\\nWalking home beside the river.'})];
 createStack(d.items.filter(i=>i.id.startsWith('stack')),'stack');return d;
};`;
const hooks=`window.qa={toggleFolder,toggleStack,fit,open:id=>openItem(doc.items.find(i=>i.id===id)),file:()=>fileIntoFolder([doc.items.find(i=>i.id==='loose')],doc.items.find(i=>i.id==='folder')),resetCamera:()=>{Object.assign(camera(),{x:20,y:40,scale:1});applyCamera();},doc:()=>structuredClone(doc)};`;
const server=createServer(async(req,res)=>{
 try{
 const path=new URL(req.url,'http://localhost').pathname;
 let body,type='text/javascript';
 if(path==='/fixture.svg'){body='<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#67877b"/><circle cx="180" cy="180" r="100" fill="#e5d5a0"/></svg>';type='image/svg+xml';}
 else if(path==='/reference.html'||path==='/fabula.html'){
 const reference=path==='/reference.html';
 const markup=reference?(await readFile(resolve(upstream,'index.html'),'utf8')).match(/<body>([\s\S]*?)<script/)[1]:(await import(resolve(root,'src/spatial/markup.js'))).default;
 const styles=reference?['/reference/dist/mdx-lite.css','/reference/src/style.css','/reference/src/text-editor.css']:['/fabula/src/spatial.css','/fabula/src/fabula.css'];
 body=`<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root{--font-sans:-apple-system,BlinkMacSystemFont,sans-serif}</style>${styles.map(h=>`<link rel="stylesheet" href="${h}">`).join('')}</head><body><div id="fixture-root" ${reference?'':'class="spatial"'}>${markup}</div><script>${fixture}</script><script type="module" src="${reference?'/reference/src/app.js':'/fabula/boot.js'}"></script></body></html>`;type='text/html';
 }else if(path==='/fabula/boot.js')body=`import {mount} from '/fabula/src/mount.js';import * as model from '/fabula/src/model.js';let external=fixture(model),baseline=structuredClone(external),notify;window.reads=0;window.saved=null;window.api=mount(document.querySelector('#fixture-root'),{read:()=>{window.reads++;baseline=structuredClone(external);return structuredClone(external);},save:async d=>{for(const item of d.items){let dest=external.items.find(i=>i.id===item.id);const old=baseline.items.find(i=>i.id===item.id);if(!dest){external.items.push(structuredClone(item));continue;}for(const key of Object.keys(item))if(JSON.stringify(item[key])!==JSON.stringify(old?.[key]))dest[key]=structuredClone(item[key]);}baseline=structuredClone(d);window.saved=structuredClone(d);},phase:()=> 'assets',subscribe:f=>{notify=f;return()=>{};}});window.inject=title=>{external.items.find(i=>i.id==='other').title=title;notify();};window.echo=()=>notify();window.protect=()=>{const p=external.items.find(i=>i.id==='photo');p.captureId='synthetic';p.locked=true;notify();};`;
 else if(path.startsWith('/reference/src/')||path.startsWith('/reference/dist/')||path.startsWith('/fabula/src/')||path==='/dist/mdx-lite.js'){
 const ref=path.startsWith('/reference/')||path.startsWith('/dist/');const rel=path.replace(/^\/(reference|fabula)\//,'').replace(/^\//,'');
 const base=ref?upstream:resolve(root,'src/spatial');const file=resolve(base,ref?rel:rel.replace(/^src\//,''));
 if(!file.startsWith(base+'/'))throw Error('Invalid path');body=await readFile(file,'utf8');type=extname(file)==='.css'?'text/css':'text/javascript';
 if(path==='/reference/src/app.js')body=body.replace(/boot\(\);\s*$/,`doc=fixture({createDocument,createItem,createStack});fit(false);render(false);${hooks}window.ready=true;`);
 if(path==='/fabula/src/mount.js')body=body.replace('return api;',`${hooks}window.ready=true;return api;`);
 }else{res.writeHead(404);res.end();return;}
 res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(body);
 }catch(e){res.writeHead(500);res.end(e.message);}
});
server.listen(4190,'127.0.0.1',()=>console.log('Motion comparison fixtures: http://127.0.0.1:4190/{reference,fabula}.html'));
