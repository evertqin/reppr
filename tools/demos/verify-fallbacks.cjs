const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const {preview}=await import('vite'),server=await preview({preview:{host:'127.0.0.1',port:4191,strictPort:true}});
 const manifest=JSON.parse(fs.readFileSync('public/demos/manifest.json')),dir=path.resolve('work/reppr-tv/web/demos/'+manifest.version);
 const browser=await chromium.launch({channel:'chrome',headless:true});const summary={};
 try{for(const mode of ['offline-start','missing-video','reduced-motion','autoplay']){
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:1920,height:1080},reducedMotion:mode==='reduced-motion'?'reduce':'no-preference'});
 try{const page=await ctx.newPage();page.setDefaultTimeout(6000);let fetches=0,offline=mode==='offline-start';
 await page.route('**/demos/manifest.json',r=>{fetches++;return offline?r.abort('internetdisconnected'):r.continue()});
 if(mode==='missing-video')await page.route('**/demos/videos/**',r=>r.fulfill({status:404,body:'not found'}));
 if(mode==='autoplay')await page.addInitScript(()=>{HTMLMediaElement.prototype.play=()=>Promise.reject(new DOMException('blocked','NotAllowedError'))});
 await page.goto('http://127.0.0.1:4191/reppr/');await page.getByRole('button',{name:'TV mode: Off'}).click();
 const key=k=>page.keyboard.press(k==='ok'?'Enter':'Arrow'+k);const focus=t=>page.waitForFunction(t=>document.activeElement?.innerText?.includes(t),t);
 await focus('Start workout');await key('Down');await focus('12-Week Arm Focus');await key('ok');await focus('Start workout');
  await page.getByRole('button',{name:'Mode · Follow along'}).click();await page.getByRole('button',{name:'Start workout'}).first().focus();await key('ok');await focus('Start');await key('ok');await focus('Log ');
 for(let i=0;i<40;i++){await focus('Log ');await key('ok');await focus('Pause');if((await page.locator('.rest-preview-header').innerText()).toLowerCase().includes('lateral raise'))break;await key('Down');await key('ok')}
 const box=page.locator('.rest-preview');await box.getByText('Tips',{exact:true}).waitFor();await box.getByText('Cues',{exact:true}).waitFor();
 if(offline){await ctx.setOffline(true);await page.waitForFunction(()=>!navigator.onLine);assert.equal(await box.locator('video').count(),0);offline=false;await ctx.setOffline(false);await page.waitForFunction(()=>{const v=document.querySelector('.rest-preview video');return v&&!v.paused&&v.currentTime>0.05});assert.equal(fetches,2)}
 else {await box.locator('.demo-media img:visible').waitFor();assert.equal(await box.locator('video').count(),0)}
 await page.screenshot({path:path.join(dir,mode+'.png')});summary[mode]={passed:true,manifestRequests:fetches};console.log(mode,'PASS');
 }finally{await ctx.close()}}
 fs.writeFileSync(path.join(dir,'fallbacks.json'),JSON.stringify(summary,null,2))}catch(e){console.error(e);process.exitCode=1}
 finally{await browser.close();server.httpServer.close()}
})();
