'use strict';
// Keep the manifest and reports private: they may identify real user documents.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),os=require('node:os'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks'),{_electron:electron}=require('playwright');
const {cleanupOwnedApp,verifyIdentity,withTimeout}=require('./performance-baseline');
const root=path.resolve(__dirname,'..'),arg=name=>process.argv.find(v=>v.startsWith('--'+name+'='))?.slice(name.length+3);
const manifest=arg('manifest'),baseline=arg('baseline'),candidate=arg('candidate'),samples=Number(arg('samples')||4);
if(!manifest||!baseline||!candidate||!Number.isInteger(samples)||samples<1||samples>10)throw Error('Use --manifest=<private JSON> --baseline=<EXE> --candidate=<EXE> [--samples=4]');
const out=path.join(root,'test-output','startup-files-'+Date.now());fs.mkdirSync(out,{recursive:true});
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const normalize=s=>s.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
const cases=[{id:'default'}],files=JSON.parse(fs.readFileSync(manifest,'utf8')).files;
assert(Array.isArray(files)&&files.length>0);
for(const [i,item]of files.entries()){
 const file=path.resolve(item.file),bytes=fs.readFileSync(file),text=bytes.toString('utf8');
 assert(/\.md$/i.test(file),'This harness supports Markdown only');
 assert(!/!\[|<img\b/i.test(text),'Use text-only fixtures; image bundles need a separate snapshot harness');
 const id='document-'+(i+1),snapshot=path.join(out,id+'.md');fs.writeFileSync(snapshot,bytes);
 cases.push({id,file,snapshot,sha256:hash(file),bytes:bytes.length,chars:text.length,lines:text.split('\n').length});
}
const executables={baseline:path.resolve(baseline),candidate:path.resolve(candidate)};
const report={date:new Date().toISOString(),cpu:os.cpus()[0].model,node:process.version,samples,cases,executables,asar:Object.fromEntries(Object.entries(executables).map(([k,v])=>[k,hash(path.join(path.dirname(v),'resources/app.asar'))])),method:'Fresh hidden processes/profiles, paired alternating order and rotated case order. Background throttling disabled, natural GC, resources at 1.5s and 3.5s after appReady. No pre-sample edits/instrumentation. appReady is automated readiness, not first paint or cold cache. Private commit is not resident RAM; working-set sum double-counts shared pages. OS caches and other workloads uncontrolled. Idle CPU is cumulative seconds across identical process identities. Edits/save/undo target only per-run private copies after sampling. Actual document text and paths must never be committed.',runs:[]};
const save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
const wait=ms=>new Promise(r=>setTimeout(r,ms)),bounded=(promise,label)=>withTimeout(promise,label,60000);
async function metrics(app){return bounded(app.evaluate(({app})=>{const processes=app.getAppMetrics();return {processes,privateKiB:processes.reduce((s,p)=>s+(p.memory?.privateBytes||0),0),workingKiB:processes.reduce((s,p)=>s+(p.memory?.workingSetSize||0),0),cpuSeconds:processes.reduce((s,p)=>s+(p.cpu?.cumulativeCPUUsage||0),0),identities:processes.map(p=>p.pid+':'+p.creationTime).sort()};}),'metrics');}
(async()=>{
 console.log('OUTPUT',out);save();
 for(let round=0;round<samples;round++)for(let index=0;index<cases.length;index++){
  const c=cases[(index+round)%cases.length],order=round%2?['candidate','baseline']:['baseline','candidate'];
  for(const variant of order){
   const row={id:c.id,round:round+1,variant},run=path.join(out,c.id+'-'+(round+1)+'-'+variant),data=path.join(run,'data');fs.mkdirSync(run);
   const fixture=c.snapshot?path.join(run,'fixture.md'):null;if(fixture)fs.copyFileSync(c.snapshot,fixture);
   let app,child;report.runs.push(row);save();
   try{
    const start=performance.now();
    app=await electron.launch({executablePath:executables[variant],args:fixture?[fixture]:[],env:{...process.env,MDDOC_TEST_DATA:data,MDDOC_TEST_HIDDEN:'1'},timeout:60000});child=app.process();
    const page=await bounded(app.firstWindow(),'first window');const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await bounded(app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false)),'unthrottle');
    await page.waitForFunction(()=>window.appReady,{},{polling:25,timeout:60000});row.readyMs=performance.now()-start;
    row.identity=verifyIdentity(await bounded(app.evaluate(({app,BrowserWindow})=>({version:app.getVersion(),packaged:app.isPackaged,userData:app.getPath('userData'),sessionData:app.getPath('sessionData'),visible:BrowserWindow.getAllWindows().map(w=>w.isVisible())})),'isolation'),data);
    await wait(1500);row.settled=await metrics(app);const idleAt=performance.now();await wait(2000);row.idle=await metrics(app);row.idleWallMs=performance.now()-idleAt;
    assert.deepEqual(row.idle.identities,row.settled.identities,'process identities changed during idle sample');row.idleCpuSeconds=row.idle.cpuSeconds-row.settled.cpuSeconds;
    row.initial=await page.evaluate(()=>({mode:sourceMode?'source':'rich',nodes:mdEditor.vditor.ir.element.querySelectorAll('*').length,tables:mdEditor.vditor.ir.element.querySelectorAll('table').length,dirty:documentState.dirty}));
    assert.equal(row.initial.dirty,false);
    row.diagnostic=await page.evaluate(()=>{const lute=mdEditor.vditor.lute,original=lute.VditorIRDOM2Md;let calls=0,conversionMs=0;lute.VditorIRDOM2Md=function(...args){const t=performance.now();try{return original.apply(this,args);}finally{calls++;conversionMs+=performance.now()-t;}};try{const start=performance.now();lineStatus.remember(cleanText,baseline,{useCurrent:true});return{rememberMs:performance.now()-start,calls,conversionMs};}finally{lute.VditorIRDOM2Md=original;}});
    if(fixture){
     const initial=await page.evaluate(()=>session.history.text),expected=normalize(fs.readFileSync(c.snapshot,'utf8'));assert.equal(initial,expected);
     await bounded(page.evaluate(()=>command('save')),'no-op save');assert.equal(hash(fixture),c.sha256,'clean save changed bytes');
     await bounded(page.evaluate(()=>toggleSource(true)),'source mode');
     await page.locator('#source').focus();await page.locator('#source').evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));await page.keyboard.insertText('x');await page.evaluate(()=>flush());
     assert.equal(await page.evaluate(()=>session.history.text),expected+'x');assert.equal(await page.evaluate(()=>documentState.dirty),true);
     await page.evaluate(()=>command('undo'));assert.equal(await page.evaluate(()=>session.history.text),expected);assert.equal(await page.evaluate(()=>documentState.dirty),false);
     await page.evaluate(()=>command('redo'));assert.equal(await page.evaluate(()=>session.history.text),expected+'x');
     await bounded(page.evaluate(()=>command('save')),'edited save');assert.equal(normalize(fs.readFileSync(fixture,'utf8')),expected+'x');assert.equal(await page.evaluate(()=>documentState.dirty),false);
     assert.equal(hash(c.file),c.sha256,'original changed');assert.equal(hash(c.snapshot),c.sha256,'snapshot changed');
     row.correctness={initial:true,cleanBytes:true,sourceEdit:true,undo:true,redo:true,editedSave:true,originalUnchanged:true};
    }
    assert.deepEqual(errors,[]);row.passed=true;
   }catch(e){row.error=e.stack;process.exitCode=1;}
   finally{save();row.cleanup=await cleanupOwnedApp(app,child,30000);save();console.log(JSON.stringify({id:row.id,round:row.round,variant,readyMs:row.readyMs,privateMiB:row.idle?.privateKiB/1024,workingMiB:row.idle?.workingKiB/1024,idleCpuSeconds:row.idleCpuSeconds,diagnostic:row.diagnostic,passed:row.passed,error:row.error,cleanExit:row.cleanup.safeToContinue}));}
   if(!row.cleanup.safeToContinue||!row.passed)throw Error('Stopped after failure; inspect report before another run');
  }
 }
 for(const [variant,exe]of Object.entries(executables))assert.equal(hash(path.join(path.dirname(exe),'resources/app.asar')),report.asar[variant]);
 for(const c of cases.filter(c=>c.file))assert.equal(hash(c.file),c.sha256);
 report.passed=true;save();
})().catch(e=>{report.failure=e.stack;save();console.error(e);process.exitCode=1;});
