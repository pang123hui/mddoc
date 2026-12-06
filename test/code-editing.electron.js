'use strict';
// Real packaged runtime, synthetic documents and isolated profiles only.
// Keyboard events are Playwright/CDP input, not Windows IME or native dialog QA.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { performance } = require('node:perf_hooks');
const root = path.resolve('.'), out = path.join(root, 'test-output', 'code-editing-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const report = { boundary: 'Warm file opens in new isolated packaged processes; runtime.visible records visibility; not cold OS cache, visible first paint, system IME, or a comparison benchmark. No forced GC.', host: { platform: process.platform, cpu: os.cpus()[0]?.model }, samples: [] };
const exe = process.env.MDDOC_EXECUTABLE || path.join(root, 'dist', 'win-unpacked', 'MdDoc.exe');
report.options=process.argv.slice(2);report.inputMethod=process.argv.includes('--keypress')?'Playwright CDP keypress x':'Playwright CDP insertText (not ordinary keypress)';report.applicationAsarSha256=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(path.dirname(exe),'resources','app.asar'))).digest('hex');
let app;
const save = () => fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
const metric = () => app.evaluate(({ app }) => { const p = app.getAppMetrics(); return { workingSetKiB: p.reduce((s,x)=>s+(x.memory?.workingSetSize||0),0), privateKiB: p.reduce((s,x)=>s+(x.memory?.privateBytes||0),0), processCount:p.length }; });
function fixture(kind, size) {
 const line = kind === 'json' ? '  "entry": "synthetic value 0123456789",\n' : '/* synthetic code */ unsigned int signal_value = 22;\n';
 const n = Math.ceil(size / line.length);
 return kind === 'json' ? '{\n' + line.repeat(n) + '  "end": true\n}\n' : line.repeat(n);
}
(async()=>{
 for(let round=1;round<=((process.argv.includes('--profile')||process.argv.includes('--large'))?1:3);round++){
  app=await electron.launch({executablePath:exe,args:process.argv.includes('--diagnose-ax')?['--disable-renderer-accessibility']:[],env:{...process.env,MDDOC_TEST_DATA:path.join(out,'profile-'+round),MDDOC_TEST_HIDDEN:process.argv.includes('--visible')?'':'1'},timeout:60000});
  const page=await app.firstWindow(); await page.waitForFunction(()=>window.appReady);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  report.runtime=await app.evaluate(({app,BrowserWindow})=>({version:app.getVersion(),packaged:app.isPackaged,electron:process.versions.electron,visible:BrowserWindow.getAllWindows()[0].isVisible()}));
  assert.equal(report.runtime.packaged,true);
  const errors=[];const watchdog=setTimeout(()=>{report.timeout='Run exceeded 120 seconds';save();app.evaluate(({app})=>app.exit(2)).catch(()=>{});},120000);watchdog.unref();page.on('pageerror',e=>errors.push(e.message));
  const source=page.locator('#source');
  const open=async file=>{await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);await page.evaluate(()=>command('open'));};
  for(const kind of ((process.argv.includes('--profile')||process.argv.includes('--large'))?['c']:['c','h','json']))for(const size of (process.argv.includes('--large')?[4*1024*1024]:process.argv.includes('--profile')?[1024*1024]:[64*1024,256*1024,1024*1024])){
   const text=fixture(kind,size), file=path.join(out,`${round}-${size}.${kind}`);fs.writeFileSync(file,'\ufeff'+text.replace(/\n/g,'\r\n'));
   const row={round,kind,characters:text.length,bytes:fs.statSync(file).size};report.samples.push(row);save();
   row.stage='open';row.before=await metric();save();let t=performance.now();await open(file);row.openMs=performance.now()-t;
   assert.equal(await source.inputValue(),text);
   if(process.argv.includes('--nowrap'))await source.evaluate(n=>{n.wrap='off';n.style.whiteSpace='pre';n.style.overflowWrap='normal';});await source.focus();await page.keyboard.press('Control+End');
   row.stage='input';save();let cdp;if(process.argv.includes('--profile')){cdp=await page.context().newCDPSession(page);await cdp.send('Profiler.enable');await cdp.send('Profiler.start');}const suffix=process.argv.includes('--keypress')?'x':kind==='json'?'\n':'/* appended */\n';t=performance.now();if(process.argv.includes('--keypress'))await page.keyboard.press('x');else await page.keyboard.insertText(suffix);await page.evaluate(()=>flush());row.editAndFlushMs=performance.now()-t;if(cdp){const profile=await cdp.send('Profiler.stop');fs.writeFileSync(path.join(out,'input.cpuprofile'),JSON.stringify(profile.profile));}save();
   assert.equal(await source.inputValue(),text+suffix);
   t=performance.now();await page.evaluate(()=>command('undo'));row.undoMs=performance.now()-t;assert.equal(await source.inputValue(),text);
   t=performance.now();await page.evaluate(()=>command('redo'));row.redoMs=performance.now()-t;assert.equal(await source.inputValue(),text+suffix);
   // Switch while dirty, verify no cross-tab rewrite, and save the owning tab.
   const id=await page.evaluate(()=>documentState.id);await page.evaluate(()=>command('new'));await page.evaluate(id=>switchTab(id),id);
   assert.equal(await source.inputValue(),text+suffix);assert.equal(await page.evaluate(()=>documentState.dirty),true);
   row.preSave=await page.evaluate(()=>({id:documentState.id,dirty:documentState.dirty,len:current().length,history:session.history.text.length,gen:documentState.generation,operation}));t=performance.now();await page.evaluate(()=>command('save'));row.saveMs=performance.now()-t;row.postSave=await page.evaluate(async()=>({dirty:documentState.dirty,len:current().length,history:session.history.text.length,gen:documentState.generation,operation,toast:document.querySelector('#toast').textContent,main:(await desktop.bootstrap()).document.text.length}));save();
   assert(fs.readFileSync(file).equals(Buffer.from('\ufeff'+(text+suffix).replace(/\n/g,'\r\n'))),'Saved bytes differ from expected BOM/CRLF text');
   assert.equal(await page.evaluate(()=>documentState.dirty),false);
   if(size===64*1024 && process.argv.includes('--preview')){await page.evaluate(()=>{window.__workerLog=[];const Base=window.__OriginalPreviewWorker||Worker;window.__OriginalPreviewWorker=Base;window.Worker=class extends Base{constructor(...a){super(...a);__workerLog.push(['created',performance.now()]);this.addEventListener('message',e=>__workerLog.push(['received',performance.now(),e.data.tokens?.length]));this.addEventListener('error',e=>__workerLog.push(['error',performance.now(),e.message]));}postMessage(...a){__workerLog.push(['posted',performance.now(),a[0].text.length]);return super.postMessage(...a);}terminate(){__workerLog.push(['terminated',performance.now()]);return super.terminate();}};});t=performance.now();await page.locator('#raw-preview-open').click();await page.waitForTimeout(2500);row.previewState=await page.evaluate(()=>({workerLog:window.__workerLog,note:document.querySelector('#raw-diagnostic').textContent,exists:!!document.querySelector('.raw-code-preview'),length:document.querySelector('.raw-code-preview')?.textContent.length,head:document.querySelector('.raw-code-preview')?.textContent.slice(0,100),expected:document.querySelector('#source').value.length}));save();assert.equal(await page.locator('.raw-code-preview').textContent(),text+suffix);row.previewObservationMs=performance.now()-t;await page.keyboard.press('Escape');await page.evaluate(()=>{Worker=window.__OriginalPreviewWorker;delete window.__OriginalPreviewWorker;});assert.equal(await page.locator('.raw-code-dialog').count(),0);}
   else if(size>256*1024)assert.equal(await page.locator('#raw-preview-open').isDisabled(),true);
   row.loaded=await metric();row.stage='close';save();await page.waitForFunction(()=>!operation);await page.evaluate(()=>command('close-tab'));assert.equal(await page.evaluate(id=>sessions.has(id),id),false,'Closed document session must be released');await page.waitForTimeout(750);row.afterClose=await metric();row.stage='complete';row.passed=true;save();console.log('PASS',round,kind,size,JSON.stringify({open:row.openMs,edit:row.editAndFlushMs,undo:row.undoMs,save:row.saveMs}));
  }
  assert.deepEqual(errors,[]);clearTimeout(watchdog);await app.evaluate(({app})=>app.exit(0));await app.close();app=null;
 }
 report.passed=true;report.performancePass=false;report.performanceNote='Integrity checks passing does not certify acceptable interactive performance.';save();console.log('OUTPUT',out);
})().catch(async error=>{report.error=String(error.stack||error);save();console.error(error);if(app){await app.evaluate(({app})=>app.exit(1)).catch(()=>{});await app.close().catch(()=>{});}process.exitCode=1;});
