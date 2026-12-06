'use strict';
const {_electron:electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','document-statistics-'+Date.now());fs.mkdirSync(out,{recursive:true});
let app;
(async()=>{
 const fixture=path.join(out,'synthetic.md');fs.writeFileSync(fixture,'# Statistics\n\nA 中 😀\n');
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[fixture]}:{args:[root,fixture]}),env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});
 console.log('TARGET',JSON.stringify(await app.evaluate(({app})=>({version:app.getVersion(),packaged:app.isPackaged}))));const page=await app.firstWindow();await page.waitForFunction(()=>window.appReady);await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const checks=[];
 const expectCount=async text=>{const expected=await page.evaluate(text=>{let c=0;for(const x of text)if(!/\s/u.test(x))c++;return {count:c.toLocaleString()+' 字符',time:Math.max(1,Math.ceil(c/500))+' 分钟阅读'};},text);await page.waitForFunction(e=>document.querySelector('#count').textContent===e.count&&document.querySelector('#reading-time').textContent===e.time,expected,{timeout:30000});};
 await page.evaluate(()=>toggleSource(true));
 const unicode='A\t\r\n中😀\ud800X\udc00\ufeff\u200b e\u0301';
 await page.locator('#source').fill(unicode);await expectCount(unicode);checks.push('Unicode, whitespace, isolated surrogates, reading time');
 console.log('PASS Unicode source input');
 const large=('中 A 😀\t\n').repeat(65536);
 await page.locator('#source').evaluate((el,text)=>{el.value=text;el.dispatchEvent(new Event('input',{bubbles:true}));},large);await page.evaluate(()=>session.history.boundary());console.log('PASS synthetic large source input');await page.waitForTimeout(130);await page.locator('#source').fill('Final 😀');await expectCount('Final 😀');await page.waitForTimeout(600);await expectCount('Final 😀');checks.push('Synthetic source input events replace pending large statistics; old task cannot write back');
 await page.evaluate(()=>flush());const a=(await page.evaluate(()=>desktop.bootstrap())).document.id;
 await page.evaluate(async()=>loadDocument(await desktop.newDocument()));await page.evaluate(()=>toggleSource(true));await page.locator('#source').fill('B');await page.evaluate(()=>flush());const b=(await page.evaluate(()=>desktop.bootstrap())).document.id;
 await page.evaluate(async({a,b})=>{await switchTab(a);await switchTab(b);await switchTab(a);},{a,b});await expectCount('Final 😀');checks.push('Rapid A-B-A document switches retain correct final count');
 const state=await page.evaluate(()=>desktop.bootstrap());assert.equal(state.document.id,a);assert.equal(state.document.text,'Final 😀');assert.equal(state.document.dirty,true);
 await page.evaluate(()=>historyStep('undo'));await expectCount(large);await page.evaluate(()=>historyStep('redo'));await expectCount('Final 😀');checks.push('Undo/redo counts and draft text remain correct');
 console.log('PASS draft, rapid tabs and undo/redo');
 // A source-first document avoids rich DOM construction; verify that its count
 // is still pending before a real loadDocument/switchTab cancels the slices.
 const pending=await page.evaluate(async()=>{
  const state=await desktop.newDocument(),text='x'.repeat(2*1024*1024);
  await loadDocument({...state,text,dirty:true});
  await new Promise(resolve=>setTimeout(resolve,125));
  return {id:state.id,incomplete:document.querySelector('#count').textContent!==text.length.toLocaleString()+' 字符'};
 });
 assert.equal(pending.incomplete,true,'Large count must still be pending at the cross-document switch');
 await page.evaluate(id=>switchTab(id),b);await expectCount('B');await page.waitForTimeout(700);await expectCount('B');
 await page.evaluate(id=>switchTab(id),a);await expectCount('Final 😀');checks.push('Pending 2 Mi UTF16 source-first document is canceled by real tab switch without stale publication');
 const benchmark=process.argv.includes('--functional-only')?[]:await page.evaluate(async()=>{
  const rows=[];
  for(const size of [1048576,12582912]){
   const text='A 中 😀\t\r\n'.repeat(Math.ceil(size/9)).slice(0,size);
   for(let round=0;round<4;round++){
    const old=()=>{const t=performance.now();let count=0;for(const c of text)if(!/\s/u.test(c))count++;return {method:'baseline',count,totalWorkMs:performance.now()-t,maxSliceMs:performance.now()-t,slices:1};};
    const sliced=()=>new Promise(resolve=>{let work=0,max=0,slices=0;const start=performance.now();const stats=MdDocStatistics.create({delay:0,schedule:(fn,delay)=>setTimeout(()=>{const t=performance.now();fn();const ms=performance.now()-t;work+=ms;max=Math.max(max,ms);slices++;},delay),publish:count=>setTimeout(()=>{stats.cancel();resolve({method:'sliced',count,totalWorkMs:work,maxSliceMs:max,slices,elapsedMs:performance.now()-start});},0)});stats.update(text,'bench');});
    // Alternate order; round zero is a recorded warm-up, not a reported median.
    const pair=round%2?[await sliced(),old()]:[old(),await sliced()];
    rows.push(...pair.map(row=>({utf16:size,round,warmup:round===0,...row})));
   }
  }
  return rows;
 });
 for(const size of [1048576,12582912]){const rows=benchmark.filter(r=>r.utf16===size);if(rows.length)assert(rows.every(r=>r.count===rows[0].count));}
 assert.deepEqual(errors,[]);checks.push('No renderer exceptions');
 const report={checks,benchmark,limitations:'Synthetic status scan only; totalWorkMs is summed callback wall time, not process CPU. Hidden window with background throttling disabled; synthetic input events are not real keyboard latency. No startup, memory, whole-editor responsiveness or packaging claim.'};
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));console.log('OUTPUT',out);
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy()));await app.close();
})().catch(async error=>{console.error(error);if(app){try{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy()));await app.close();}catch{}}process.exitCode=1;});
