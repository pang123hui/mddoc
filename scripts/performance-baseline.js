'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
const {performance}=require('perf_hooks');const {_electron:electron}=require('playwright');

// Keep the ChildProcess object immediately after launch succeeds. Never rediscover
// a process by executable name or kill a PID parsed from a failed launch log.
function errorDetails(error) {
  const result = { name: error?.name || 'Error', message: String(error?.message || error), stack: error?.stack || null };
  if (error?.cause) result.cause = errorDetails(error.cause);
  return result;
}
async function withTimeout(promise, label, timeoutMs = 30000) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + ' exceeded ' + timeoutMs + 'ms')), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}
function hasExited(child) { return child.exitCode !== null || child.signalCode !== null; }
async function waitForExit(child, timeoutMs) {
  if (hasExited(child)) return true;
  return new Promise(resolve => {
    const finish = value => { clearTimeout(timer); child.removeListener('exit', onExit); resolve(value); };
    const onExit = () => finish(true);
    const timer = setTimeout(() => finish(hasExited(child)), timeoutMs);
    child.once('exit', onExit);
    if (hasExited(child)) finish(true);
  });
}
async function cleanupOwnedApp(app, ownedProcess, timeoutMs = 30000) {
  const result = { pid: ownedProcess?.pid ?? null, errors: [], forcedTerminationRequested: false, exitConfirmed: false, normalCloseCompleted: false, safeToContinue: false };
  // A launch rejection provides no ElectronApplication/ChildProcess through the
  // public API. Playwright owns that cleanup. Do not parse its log and kill PIDs.
  if (!app) {
    result.note = 'Launch rejected before a process handle was returned. Playwright owns startup cleanup; independent exit verification unavailable. Remaining samples must not run.';
    return result;
  }
  try {
    await withTimeout(app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.destroy())), 'destroy owned windows', timeoutMs);
  } catch (error) { result.errors.push({ stage: 'destroy', error: errorDetails(error) }); }
  try { await withTimeout(app.close(), 'close owned app', timeoutMs); result.normalCloseCompleted = true; }
  catch (error) { result.errors.push({ stage: 'close', error: errorDetails(error) }); }
  if (!ownedProcess) { result.note = 'No retained process handle; no fallback process termination attempted.'; return result; }
  if (!hasExited(ownedProcess)) {
    try {
      result.forcedTerminationRequested = true;
      result.killAccepted = ownedProcess.kill();
    } catch (error) { result.errors.push({ stage: 'terminate retained child', error: errorDetails(error) }); }
  }
  result.exitConfirmed = await waitForExit(ownedProcess, timeoutMs);
  result.safeToContinue = result.exitConfirmed && result.normalCloseCompleted && !result.forcedTerminationRequested;
  result.exitCode = ownedProcess.exitCode;
  result.signalCode = ownedProcess.signalCode;
  result.note = 'Exit confirmation covers the retained launch process. Normal Electron/Playwright close owns descendant shutdown; no unrelated process or image-name termination is used.';
  return result;
}
function verifyIdentity(identity, profile) {
  const canonical = value => { const p = path.resolve(value); return process.platform === 'win32' ? p.toLowerCase() : p; };
  const isolatedUserData = canonical(identity.userData) === canonical(profile);
  const isolatedSessionData = canonical(identity.sessionData) === canonical(path.join(profile, 'session'));
  if (!isolatedUserData || !isolatedSessionData) throw Error('Application profile isolation check failed; no editing is permitted.');
  if (!identity.packaged || identity.visible.some(Boolean)) throw Error('Expected a packaged application with hidden windows.');
  const { userData, sessionData, ...publicIdentity } = identity;
  return { ...publicIdentity, isolatedUserData, isolatedSessionData };
}
module.exports = { cleanupOwnedApp, verifyIdentity, errorDetails, withTimeout };
async function main() {

// Run from the repository root, or pass --root=<repository>.
const root=path.resolve(process.argv.find(x=>x.startsWith('--root='))?.slice(7)||process.cwd());const exe=path.resolve(process.env.MDDOC_EXECUTABLE || path.join(root,'dist/win-unpacked/MdDoc.exe'));
const out=path.join(root,'test-output','performance-baseline-'+Date.now());fs.mkdirSync(out,{recursive:true});
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report={timestamp:new Date().toISOString(),cpu:os.cpus()[0].model,logicalCpus:os.cpus().length,os:os.release(),node:process.version,asarSha256:hash(path.join(path.dirname(exe),'resources/app.asar')),scriptSha256:hash(__filename),methodology:'Fresh process/profile, hidden window, background throttling disabled; uncontrolled/warm OS caches, not cold disk. No forced GC. appReady and subsequent editable-state observation are not painted frame. Natural resources before first edit after 1.5s settle and 1s idle. Aggregate working sets may double-count shared pages; privateBytes is private committed, not resident RAM. Summed Electron CPU percent is not whole-machine normalized. First edit: DOM execCommand insertText for rich, setRangeText + input event for source, not physical keyboard or IME. No find/mode roundtrip before edit. 30s bounded stages; Playwright launch cleanup may outlast its handshake timeout. Startup rejection is retained, not retried, and stops remaining samples if process exit cannot be independently confirmed. Function instrumentation only after natural resources sampling.',cases:[]};
const save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));const wait=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=(promise,label)=>withTimeout(promise,label);
function normal(bytes){let s='# Resource fixture\n\n',i=0;while(s.length<bytes)s+=`## Section ${i++}\n\n`+'Stable text contains **bold** and `code` for resource measurement. '.repeat(16)+'\n\n- Item one\n- Item two\n\n';return s;}
function dense(kib){let s='# Rich performance fixture\n\n',i=0;while(Buffer.byteLength(s)<kib*1024)s+=`## Section ${i++}\n\n`+'Stable benchmarkneedle text with **bold**, `code` and [local anchor](#section). '.repeat(7)+'\n\n> A quoted paragraph.\n\n- First item\n- Second item\n\n| Name | Value |\n| --- | --- |\n| Alpha | Stable |\n\n```js\nconst answer = 42;\n```\n\n';return s;}
async function metrics(app){return bounded(app.evaluate(({app})=>{const processes=app.getAppMetrics();return {processes,workingSetKB:processes.reduce((s,p)=>s+(p.memory?.workingSetSize||0),0),privateBytesKB:processes.reduce((s,p)=>s+(p.memory?.privateBytes||0),0),cpuPercent:processes.reduce((s,p)=>s+(p.cpu?.percentCPUUsage||0),0)};}),'resources');}
console.log('OUTPUT',path.relative(root,out));save();cases: for(const [name,text] of [['tiny','# Resource fixture\n\nA small offline document.\n'],['100KiB',normal(100*1024)],['1MiB',normal(1024*1024)],['dense100KiB',dense(100)]]){const file=path.join(out,name+'.md');fs.writeFileSync(file,text);for(let sample=1;sample<=3;sample++){const row={name,sample,bytes:Buffer.byteLength(text),fixtureSha256:hash(file),errors:[]};report.cases.push(row);save();let app,ownedProcess;const profile=path.join(out,`${name}-${sample}-data`);try{const start=performance.now();app=await electron.launch({executablePath:exe,args:[file],env:{...process.env,MDDOC_TEST_DATA:profile,MDDOC_TEST_HIDDEN:'1'},timeout:30000});ownedProcess=app.process();row.ownedPid=ownedProcess?.pid??null;const page=await bounded(app.firstWindow(),'first window');page.on('pageerror',e=>row.errors.push(e.message));await bounded(app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false)),'unthrottle');await bounded(page.waitForFunction(()=>window.appReady,{},{polling:25,timeout:30000}),'appReady');row.openReadyMs=performance.now()-start;
await bounded(page.waitForFunction(()=>{const s=document.querySelector('#source');return s.hidden?mdEditor.vditor.ir.element.isContentEditable:!s.readOnly;},{},{polling:25,timeout:30000}),'editable state');row.editableObservedMs=performance.now()-start;
row.identity=verifyIdentity(await bounded(app.evaluate(({app,BrowserWindow})=>({version:app.getVersion(),packaged:app.isPackaged,electron:process.versions.electron,userData:app.getPath('userData'),sessionData:app.getPath('sessionData'),visible:BrowserWindow.getAllWindows().map(w=>w.isVisible())})),'identity'),profile);
row.initial=await bounded(page.evaluate(()=>({mode:document.querySelector('#source').hidden?'rich':'source',richNodes:mdEditor.vditor.ir.element.querySelectorAll('*').length,toast:document.querySelector('#toast').textContent})),'initial');if(/初始化失败/.test(row.initial.toast))throw Error(row.initial.toast);
await wait(1500);row.settled=await metrics(app);await wait(1000);row.idle=await metrics(app);
const cdp=await bounded(page.context().newCDPSession(page),'cdp');await bounded(cdp.send('Performance.enable'),'enable metrics');await bounded(page.evaluate(()=>{window.__cost={};for(const [obj,names] of [[mdEditor,['getValue']],[mdEditor.vditor.lute,['VditorIRDOM2Md','Md2VditorIRDOM']]])for(const name of names){const orig=obj[name];obj[name]=function(...args){const t=performance.now();try{return orig.apply(this,args);}finally{const c=__cost[name]||={count:0,ms:0};c.count++;c.ms+=performance.now()-t;}};}}),'instrument');const before=await bounded(cdp.send('Performance.getMetrics'),'read metrics');const dispatch=performance.now();
row.firstEdit=await bounded(page.evaluate(async()=>{const s=document.querySelector('#source'),rich=s.hidden,r=mdEditor.vditor.ir.element;let applied=true;if(rich){const p=r.querySelector('p')||r.firstElementChild;const range=document.createRange();r.focus({preventScroll:true});range.selectNodeContents(p);range.collapse(true);getSelection().removeAllRanges();getSelection().addRange(range);}else{s.focus({preventScroll:true});s.setSelectionRange(0,0);}const t=performance.now();if(rich)applied=document.execCommand('insertText',false,'X');else{s.setRangeText('X',0,0,'end');s.dispatchEvent(new Event('input',{bubbles:true}));}const inputMs=performance.now()-t;const f=performance.now();await flush();const flushMs=performance.now()-f;(rich?r:s).getBoundingClientRect();await new Promise(r=>setTimeout(r,0));return{applied,inputMs,flushMs,flushedNextTaskMs:performance.now()-t,dirty:documentState.dirty,cost:structuredClone(__cost)};}),'first edit/flush');row.firstEdit.roundTripMs=performance.now()-dispatch;
const after=await bounded(cdp.send('Performance.getMetrics'),'read metrics'),old=Object.fromEntries(before.metrics.map(x=>[x.name,x.value]));row.firstEdit.cdp=Object.fromEntries(after.metrics.filter(x=>/^(LayoutCount|LayoutDuration|RecalcStyleCount|RecalcStyleDuration|TaskDuration|ScriptDuration)$/.test(x.name)).map(x=>[x.name,x.value-(old[x.name]||0)]));
if(!row.firstEdit.applied||!row.firstEdit.dirty||row.errors.length)throw Error('First edit/errors assertion failed');row.completed=true;
} catch(error) {
  row.failure=errorDetails(error);process.exitCode=1;
} finally {
  // Persist measurement/failure before cleanup, then persist cleanup separately.
  save();row.cleanup=await cleanupOwnedApp(app,ownedProcess);save();
  if(!row.cleanup.safeToContinue){row.cleanupBlocked=true;process.exitCode=1;}
  console.log(JSON.stringify({name,sample,ready:row.openReadyMs,editable:row.editableObservedMs,mode:row.initial?.mode,privateMiB:row.idle?.privateBytesKB/1024,workingSetMiB:row.idle?.workingSetKB/1024,cpu:row.idle?.cpuPercent,edit:row.firstEdit,failure:row.failure,cleanup:row.cleanup}));
}
if(row.cleanupBlocked){report.stoppedEarly='Normal application shutdown unconfirmed (retained child exit alone cannot prove descendant cleanup); no automatic retries or further samples.';save();break cases;}
}}
console.log('REPORT',path.relative(root,path.join(out,'report.json')));
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
