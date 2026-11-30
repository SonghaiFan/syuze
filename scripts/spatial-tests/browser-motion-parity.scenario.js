async page => {
 const context=await page.context().browser().newContext({viewport:{width:1280,height:900}});
 const reference=await context.newPage(),fabula=await context.newPage(),checks=[],results={};
 const errors=[];for(const p of [reference,fabula])p.on('pageerror',e=>errors.push(e.message));
 const check=(yes,label)=>{if(!yes)throw Error(label);checks.push(label);};
 const settle=p=>p.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'&&!a.pending)&&!document.querySelector('.folder-refolding,[data-filing-phase]'),{},{timeout:10000});
 const load=async()=>{await Promise.all([reference.goto('http://127.0.0.1:4190/reference.html'),fabula.goto('http://127.0.0.1:4190/fabula.html')]);for(const p of [reference,fabula]){await p.waitForFunction(()=>window.ready);await settle(p);await p.evaluate(()=>qa.resetCamera());}};
 const motions=p=>p.evaluate(()=>document.getAnimations().filter(a=>!(a instanceof CSSTransition)&&!(a instanceof CSSAnimation)).map(a=>({target:a.effect.target.id||a.effect.target.closest('[data-id]')?.dataset.id+(a.effect.target.classList.contains('folder-lid')?':lid':''),duration:a.effect.getTiming().duration,frames:a.effect.getKeyframes().map(f=>({offset:f.offset,transform:f.transform,width:f.width,height:f.height}))})).sort((a,b)=>a.target.localeCompare(b.target)));
 const compare=async(label,act)=>{
  for(const p of [reference,fabula]){await act(p);await p.evaluate(()=>{for(const a of document.getAnimations())if(!(a instanceof CSSTransition)){a.pause();a.currentTime=0;}});}
  const a=await motions(reference),b=await motions(fabula);
  check(a.length>0,label+' exercises motion');check(JSON.stringify(a)===JSON.stringify(b),label+' keyframes, duration and destinations match');results[label]=a.map(v=>({target:v.target,duration:v.duration}));
  for(const p of [reference,fabula]){await p.evaluate(()=>document.getAnimations().forEach(a=>a.play()));await settle(p);}
 };
 try{
  await load();
  await compare('folder open and camera',p=>p.evaluate(()=>qa.toggleFolder('folder')));
  await compare('folder close and camera',p=>p.evaluate(()=>qa.toggleFolder('folder')));
  await compare('zoom',p=>p.locator('#zoom-in').click());
  await compare('fit',p=>p.evaluate(()=>qa.fit()));
  await compare('stack open',p=>p.evaluate(()=>qa.toggleStack('stack')));
  await compare('stack close',p=>p.evaluate(()=>qa.toggleStack('stack')));
  await load();
  await compare('filing gather',p=>p.evaluate(()=>qa.file()));
  for(const p of [reference,fabula])check(await p.evaluate(()=>qa.doc().items.find(i=>i.id==='loose').folderId==='folder'),'Filed item membership retained');
  await load();
  await compare('interrupted folder and camera reversal',p=>p.evaluate(()=>{qa.toggleFolder('folder');for(const a of document.getAnimations()){if(!(a instanceof CSSTransition)){a.pause();a.currentTime=100;a.play();}}qa.toggleFolder('folder');}));
  await load();
  const sinks=[];
  for(const p of [reference,fabula]){
   await p.evaluate(()=>qa.file());await p.waitForFunction(()=>document.querySelector('[data-id=loose]').dataset.filingPhase==='sink');
   sinks.push(await p.evaluate(()=>{const a=document.querySelector('[data-id=loose]').getAnimations()[0];return {duration:a.effect.getTiming().duration,last:a.effect.getKeyframes().at(-1).transform};}));await settle(p);
  }
  check(sinks[0].last===sinks[1].last&&Math.abs(sinks[0].duration-sinks[1].duration)<34,'Filing sink target and settling time match within two frames');
  await load();
  for(const p of [reference,fabula]){
   await p.mouse.move(400,100);await p.mouse.wheel(85,125);await p.waitForTimeout(100);
   await p.keyboard.down('Space');await p.mouse.move(400,100);await p.mouse.down();await p.mouse.move(500,160,{steps:4});await p.mouse.up();await p.keyboard.up('Space');await settle(p);
  }
  const cameras=await Promise.all([reference,fabula].map(p=>p.evaluate(()=>document.querySelector('#world').style.transform)));
  check(cameras[0]===cameras[1],'Wheel and space-drag camera movements match');
  await load();
  for(const p of [reference,fabula]){
   await p.evaluate(()=>{window.originalImage=document.querySelector('[data-id="photo"] img');qa.open('photo');});
   await p.waitForTimeout(1000);
  }
  const boxes=await Promise.all([reference,fabula].map(p=>p.locator('.image-stage').boundingBox()));
  check(['x','y','width','height'].every(k=>Math.abs(boxes[0][k]-boxes[1][k])<1),'Image presentation destination matches');
  for(const p of [reference,fabula]){await p.keyboard.press('Escape');await p.waitForFunction(()=>!document.querySelector('#editor').open);check(await p.evaluate(()=>originalImage===document.querySelector('[data-id="photo"] img')),'Image DOM identity survives open/close');}
  await load();
  for(const action of ['folder','close','zoom','file']){
   if(action!=='folder')await fabula.reload();await fabula.waitForFunction(()=>window.ready);await settle(fabula);
   if(action==='close'){await fabula.evaluate(()=>qa.toggleFolder('folder'));await settle(fabula);}
   await fabula.evaluate(action=>{qa.resetCamera();if(action==='folder'||action==='close')qa.toggleFolder('folder');if(action==='zoom')document.querySelector('#zoom-in').click();if(action==='file')qa.file();window.held=document.getAnimations().filter(a=>!(a instanceof CSSTransition));window.cancelled=0;held.forEach(a=>a.addEventListener('cancel',()=>cancelled++));},action);
   // Filing has an intentional gather->sink cancellation; check sync doesn't cause any extra.
   const before=await fabula.evaluate(()=>({reads,animations:held.length}));check(before.animations>0,action+' has active animation during sync');
   await fabula.evaluate(()=>{inject('remote first');inject('remote latest');});
   check(await fabula.evaluate(()=>reads)===before.reads,action+' sync deferred before reading/repainting');
   await fabula.waitForTimeout(100);
   check(await fabula.evaluate(()=>cancelled)===0,action+' sync did not cancel active animations');
   if(action!=='file'){await fabula.waitForFunction(()=>held.every(a=>a.playState==='finished'));check(await fabula.evaluate(()=>cancelled)===0,action+' original animations finish without sync cancellation');}
   await settle(fabula);await fabula.waitForFunction(()=>document.querySelector('[data-id="other"]').getAttribute('aria-label')==='folder: remote latest');
   check(true,action+' latest queued sync eventually applied');
  }
  await fabula.reload();await fabula.waitForFunction(()=>window.ready);await settle(fabula);
  await fabula.evaluate(()=>protect());await fabula.waitForTimeout(300);
  await fabula.evaluate(()=>document.querySelector('[data-id="photo"]').focus());await fabula.keyboard.press('Backspace');
  check(await fabula.locator('[data-id="photo"]').count()===1,'Protected original cannot be deleted');
  await fabula.evaluate(()=>qa.open('photo'));await fabula.waitForTimeout(900);
  check(await fabula.evaluate(()=>document.querySelector('#editor').open&&document.querySelector('#editor').classList.contains('image-dialog')),'Protected image opens with shared presentation');
  check(await fabula.locator('#image-notes-toolbar').count()===0,'Protected image has no editing toolbar');
  await fabula.keyboard.press('Escape');await fabula.waitForFunction(()=>!document.querySelector('#editor').open);
  await fabula.screenshot({path:'output/playwright/motion-parity-fabula.png'});
  await settle(fabula);await fabula.waitForTimeout(300);
  const echoState=await fabula.evaluate(()=>{const world=document.querySelector('#world'),before=world.style.transform;let mutations=0;const observer=new MutationObserver(records=>mutations+=records.length);observer.observe(world,{subtree:true,attributes:true,childList:true});echo();return new Promise(resolve=>setTimeout(()=>{observer.disconnect();resolve({mutations,before,after:world.style.transform});},50));});
  check(echoState.mutations===0&&echoState.before===echoState.after,'Unchanged sync echo does not repaint or move camera');
  for(const p of [reference,fabula])await p.setViewportSize({width:390,height:844});
  await load();await compare('narrow viewport folder and camera',p=>p.evaluate(()=>qa.toggleFolder('folder')));await compare('narrow viewport camera return',p=>p.evaluate(()=>qa.toggleFolder('folder')));
  for(const p of [reference,fabula])await p.emulateMedia({reducedMotion:'reduce'});
  await load();for(const p of [reference,fabula]){await p.evaluate(()=>qa.toggleFolder('folder'));await settle(p);}
  check((await motions(reference)).length===0&&(await motions(fabula)).length===0,'Reduced motion keeps destination without animated travel');
  await fabula.evaluate(()=>inject('reduced sync'));await fabula.waitForFunction(()=>document.querySelector('[data-id=other]').getAttribute('aria-label')==='folder: reduced sync');check(true,'Reduced motion sync remains live');
  check(errors.length===0,'No runtime page errors');
  return {checks,results};
 }catch(error){throw Error(JSON.stringify({error:error.message,checks,errors,reference:await reference.evaluate(()=>({ready:window.ready,editor:document.querySelector('#editor')?.open})),fabula:await fabula.evaluate(()=>({ready:window.ready,reads:window.reads,other:document.querySelector('[data-id=other]')?.getAttribute('aria-label'),state:document.querySelector('#save-state')?.textContent}))}));}finally{await context.close();}
}
