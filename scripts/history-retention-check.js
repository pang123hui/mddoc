'use strict';
// Reproduce synthetic history retention measurements. No user documents are read.
// Usage: node scripts/history-retention-check.js <git-archive-baseline-dir> [--pipeline-only|--mechanism-only|--verify-fixtures]
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const baselineRoot=process.argv[2];
if(!baselineRoot||baselineRoot.startsWith('--'))throw Error('Supply an extracted baseline git archive directory');
const source=fs.readFileSync(path.resolve(baselineRoot,'src/ui/document-history.js'),'utf8');
const candidate=fs.readFileSync(path.join(root,'src/ui/document-history.js'),'utf8');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const expected='6c388fa753d27c6a973806cc9ca1129b7da9a4dd322715e1761cae233d08224f';
if(sha(source)!==expected)throw Error('Baseline history SHA-256 does not match 2b9a362');
if(!source.includes('removed:before.slice(start,end),inserted:after.slice(start,tail)')||!candidate.includes('removed:detachedSlice(before,start,end),inserted:detachedSlice(after,start,tail)'))throw Error('Unexpected baseline/candidate implementation');
const hashes={baseline:sha(source),candidate:sha(candidate)};
if(process.argv.includes('--verify-fixtures')){console.log(JSON.stringify(hashes));process.exit(0);}
const {_electron:electron}=require('playwright');
const out=path.join(root,'test-output','history-retention-'+Date.now());fs.mkdirSync(out,{recursive:true});
const report={kind:'synthetic-source-input-history-retention',hashes,fixture:{codeUnits:1048576,edits:40,replacementCodeUnits:32,settleMs:700},samples:[]};
const save=()=>fs.writeFileSync(path.join(out,'pipeline.json'),JSON.stringify(report,null,2));
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
console.log('OUTPUT',out);
async function bound(p,ms){let timer;try{return await Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Diagnostic timeout '+ms+'ms')),ms))]);}finally{clearTimeout(timer);}}
async function sample(variant,diagnosticGC,pair){
 let app,watch;const row={variant,diagnosticGC,pair};report.samples.push(row);save();
 try{
  app=await electron.launch({args:[root],env:{...env,MDDOC_TEST_DATA:path.join(out,'profile-'+report.samples.length),MDDOC_TEST_HIDDEN:'1'},timeout:30000});
  const pid=app.process().pid;
  watch=setTimeout(()=>{row.watchdog=true;save();try{execFileSync('taskkill',['/PID',String(pid),'/T','/F'],{windowsHide:true,timeout:5000});}catch{}},90000);
  const page=await app.firstWindow();await page.waitForFunction(()=>window.appReady,{},{timeout:30000});
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  // Only the history factory varies. All other renderer/main source is current.
  await page.evaluate(variant==='baseline'?source:candidate);
  const cdp=await page.context().newCDPSession(page);
  await page.evaluate(async()=>{
   await toggleSource(true);const s=document.querySelector('#source');s.value='x'.repeat(1048576);
   s.dispatchEvent(new Event('input',{bubbles:true}));await flush();session.history=MdDocHistory.create(s.value);
  });await page.waitForTimeout(700);
  const memory=async()=>({heap:await cdp.send('Runtime.getHeapUsage'),processes:await app.evaluate(({app})=>app.getAppMetrics().map(p=>({type:p.type,memory:p.memory,cpu:p.cpu})))});
  if(diagnosticGC)await cdp.send('HeapProfiler.collectGarbage');row.before=await memory();
  row.edit=await page.evaluate(async()=>{
   const s=document.querySelector('#source'),start=performance.now();let inputMs=0;
   for(let i=0;i<40;i++){
    const p=1000+i*100,t=performance.now();s.setRangeText(String.fromCharCode(65+i).repeat(32),p,p+32,'end');
    s.dispatchEvent(new Event('input',{bubbles:true}));inputMs+=performance.now()-t;await flush();
   }
   return {wallMs:performance.now()-start,inputMs,stats:session.history.stats,length:s.value.length};
  });
  row.immediate=await memory();await page.waitForTimeout(700);
  if(diagnosticGC)await cdp.send('HeapProfiler.collectGarbage');row.after=await memory();
  row.verify=await page.evaluate(async()=>{
   const final=document.querySelector('#source').value;
   for(let i=0;i<40;i++)await command('undo');const undoExact=document.querySelector('#source').value==='x'.repeat(1048576);
   for(let i=0;i<40;i++)await command('redo');
   return {undoExact,redoExact:document.querySelector('#source').value===final,stats:session.history.stats};
  });
  if(!row.verify.undoExact||!row.verify.redoExact)throw Error('Undo/redo regression');
  row.completed=true;save();console.log('PASS',variant,diagnosticGC,pair);
 }catch(e){row.failure=e.message;save();throw e;}
 finally{
  clearTimeout(watch);
  if(app)try{await bound(app.evaluate(({app})=>app.exit(0)),3000);}catch{try{execFileSync('taskkill',['/PID',String(app.process().pid),'/T','/F'],{windowsHide:true,timeout:5000});}catch{}}
 }
}
function mechanism(){
 // Run a separate hidden Electron renderer, not ELECTRON_RUN_AS_NODE.
 const entry=path.join(out,'mechanism.cjs');
 fs.writeFileSync(entry,`(${mechanismMain.toString()})(${JSON.stringify({source,candidate,hashes,out})});`);
 execFileSync(require('electron'),[entry],{env,windowsHide:true,timeout:150000,stdio:'inherit'});
}
function mechanismMain({source,candidate,hashes,out}){
 const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path');
 app.setPath('userData',path.join(out,'mechanism-profile'));app.on('window-all-closed',()=>{});
 const report={versions:process.versions,hashes,diagnosticGC:true,results:[]};
 app.whenReady().then(async()=>{
  const timer=setTimeout(()=>app.exit(2),120000);
  for(const n of [65536,1048576])for(const len of [13,32,64,4096])for(const copy of [false,true]){
   const w=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
   await w.loadURL('data:text/html,<html><body>History diagnostic</body></html>');
   const d=w.webContents.debugger;d.attach('1.3');await w.webContents.executeJavaScript(copy?candidate:source);
   // Indexing must preserve isolated and split surrogates, not normalize Unicode.
   await w.webContents.executeJavaScript(`(()=>{
    const base='x'.repeat(65536);
    for(const length of [1,12,13,32,64,4096,4097]){
     const a='\\ud800\\udfff\\u4e2d\\u6587'.repeat(2048).slice(0,length),b='\\ud801\\udffe\\u6587\\u4e2d'.repeat(2048).slice(0,length);
     const before=base+a+base,after=base+b+base,h=MdDocHistory.create(before);h.record(after);
     if(h.undo().text!==before||h.redo().text!==after)throw Error('UTF16 regression');
    }
    const h=MdDocHistory.create(base+'\\ud83d\\ude00');h.record(base+'\\ud83d\\ude01');
    if(h.undo().text!==base+'\\ud83d\\ude00')throw Error('Split surrogate regression');
   })()`);
   await d.sendCommand('HeapProfiler.collectGarbage');const before=await d.sendCommand('Runtime.getHeapUsage');
   const run=await w.webContents.executeJavaScript(`(()=>{
    window.h=MdDocHistory.create('x'.repeat(${n}),{maxBytes:2097152});const t=performance.now();
    for(let i=0;i<40;i++){
     const p=1000+i*100,next=h.text.slice(0,p)+String.fromCharCode(65+i).repeat(${len})+h.text.slice(p+${len});
     const delta=MdDocHistory.change(h.text,next);
     if(delta.removed.length!==${len}||delta.inserted.length!==${len})throw Error('Wrong delta length');h.record(next,null,false);
    }return {wallMs:performance.now()-t,stats:h.stats};
   })()`);
   await d.sendCommand('HeapProfiler.collectGarbage');const after=await d.sendCommand('Runtime.getHeapUsage');
   const exact=await w.webContents.executeJavaScript(`(()=>{for(let i=0;i<40;i++)h.undo();return h.text==='x'.repeat(${n});})()`);
   if(!exact)throw Error('Undo regression');
   report.results.push({n,len,copy,...run,heapDelta:after.usedSize-before.usedSize,exact,unicodeExact:true});
   fs.writeFileSync(path.join(out,'mechanism.json'),JSON.stringify(report,null,2));w.destroy();
  }
  clearTimeout(timer);app.exit(0);
 }).catch(e=>{console.error(e);app.exit(1);});
}
(async()=>{
 if(!process.argv.includes('--mechanism-only'))for(const gc of [false,true])for(let pair=0;pair<3;pair++)for(const variant of pair%2?['candidate','baseline']:['baseline','candidate'])await sample(variant,gc,pair);
 if(!process.argv.includes('--pipeline-only'))mechanism();
})().catch(e=>{console.error(e);process.exitCode=1;});
