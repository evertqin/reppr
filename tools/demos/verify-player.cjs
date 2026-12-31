const {chromium}=require('playwright'), assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {preview}=await import('vite'),server=await preview({preview:{host:'127.0.0.1',port:4189,strictPort:true}});
 let browser,ctx,p;
 const manifest=JSON.parse(fs.readFileSync('public/demos/manifest.json'));
 const dir=path.resolve('work/reppr-tv/web/demos/'+manifest.version);fs.mkdirSync(dir,{recursive:true});
 const seen={},requests=[];let fallback=false;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});ctx=await browser.newContext({viewport:{width:1920,height:1080},recordVideo:{dir,size:{width:1280,height:720}}});p=await ctx.newPage();p.setDefaultTimeout(8000);
  p.on('request',req=>{if(req.url().includes('/demos/'))requests.push(new URL(req.url()).pathname)});
  const key=k=>p.keyboard.press(k==='ok'?'Enter':'Arrow'+k);
  const focus=t=>p.waitForFunction(t=>document.activeElement?.innerText.includes(t),t);
  const shot=t=>p.screenshot({path:path.join(dir,t+'.png')});
  await p.goto('http://127.0.0.1:4189/reppr/');await p.getByText('My Program',{exact:true}).first().waitFor();
  await p.getByRole('button',{name:'TV mode: Off'}).click();
  await focus('Start workout');await key('Down');await focus('12-Week Arm Focus');await key('ok');await focus('Start workout');
  await p.getByRole('button',{name:'Mode · Follow along'}).click();await p.getByRole('button',{name:'Start workout'}).first().focus();
  for(let d=1;d<=2;d++){
   await key('ok');await focus('Start');await key('ok');await focus('Log ');
   for(let i=0;i<50;i++){
    await focus('Log ');
    const inspect=async phase=>{
     const video=p.locator('video');
     if(!await video.count()){if(phase==='work'&&!fallback){await shot('uncovered');fallback=true}return}
     const src=await video.getAttribute('src'); const entry=manifest.entries.find(e=>src?.endsWith(e.video.path));if(!entry)throw Error('unknown video '+src);
     const id=entry.exerciseId+'-'+phase;if(seen[id])return;
     assert.equal(await video.count(),1);await p.waitForFunction(()=>{const v=document.querySelector('video');return v&&!v.paused&&v.videoWidth===720&&v.currentTime>0.02});
     const t=await video.evaluate(v=>v.currentTime);let last=t,wraps=0;
     for(let j=0;j<90&&wraps<2;j++){await p.waitForTimeout(125);let n=await video.evaluate(v=>v.currentTime);if(n<last)wraps++;last=n}assert.equal(wraps,2,id);
     await shot(id);seen[id]={wraps,label:await video.getAttribute('aria-label')};
     if(phase==='rest'){await key('ok');await focus('Resume');await p.waitForFunction(()=>document.querySelector('video').paused);await key('ok');await focus('Pause')}
     console.log(id,JSON.stringify(seen[id]));
    };
    await inspect('work');await key('ok');await p.waitForFunction(()=>['Pause','Home'].includes(document.activeElement.innerText));
    if(await p.locator(':focus').innerText()==='Home')break;
    await inspect('rest');await key('Down');await key('ok');
   }
   await p.getByText('Workout complete',{exact:true}).first().waitFor();await key('ok');await focus('Start workout');
  }
  assert.equal(Object.keys(seen).length,6);assert(fallback);assert.equal(new Set(requests.filter(x=>x.endsWith('.mp4'))).size,3);
  fs.writeFileSync(path.join(dir,'local-smoke.json'),JSON.stringify({at:new Date().toISOString(),browser:browser.version(),seen,fallback,requests},null,2));
  console.log('PASS',dir);
 }catch(e){console.error(e);if(p){console.log((await p.locator('body').innerText()).slice(0,2200));await p.screenshot({path:path.join(dir,'failure.png')})}process.exitCode=1}
 finally{const v=p&&p.video();if(ctx)await ctx.close();if(v){await v.saveAs(path.join(dir,'workout.webm'));await v.delete()}if(browser)await browser.close();server.httpServer.close()}
})();
