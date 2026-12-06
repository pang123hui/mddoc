'use strict';
// Reproducible, isolated Electron timings. node scripts/performance-check.js baseline --snapshot
// Optional --stress adds a bounded 2 MiB case; --source-only skips explicit IR rerender. No packaging or real user data is touched.
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '..');
const label = (process.argv[2] || 'current').replace(/[^a-z0-9_-]/gi, '_');
const out = path.join(root, 'test-output', `performance-${label}-${Date.now()}`);
fs.mkdirSync(out, { recursive: true });
const report = { label, timestamp: new Date().toISOString(), gitHash: execFileSync('git', ['rev-parse','HEAD'], { cwd:root, encoding:'utf8' }).trim(), platform:process.platform, cpu:os.cpus()[0].model, methodology:'Synthetic ASCII Markdown, fresh hidden Electron per size, isolated data, no background throttling. Startup includes process + appReady. Operations measured with renderer performance.now; three samples, no performance pass thresholds. Source input is DOM input event after setRangeText, not human typing. Find measures first count observation, not settled paint; pure replacement planning runs in Node, not an applied UI edit. 30 s stage timeout. Snapshot freezes app code before parent edits.', cases:[] };
let appRoot = process.env.MDDOC_PERF_APP || root;
if(process.argv.includes('--snapshot')) { appRoot = path.join(out,'snapshot'); fs.mkdirSync(appRoot); fs.cpSync(path.join(root,'src'),path.join(appRoot,'src'),{recursive:true}); fs.copyFileSync(path.join(root,'package.json'),path.join(appRoot,'package.json')); }
report.snapshot = appRoot !== root;
report.rendererSha256 = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(appRoot,'src/ui/renderer.js'))).digest('hex');
function save(){ fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)); }
function fixture(bytes){ let result='# Performance fixture\n\n', i=0; while(result.length<bytes){ result+=`## Section ${i++}\n\n` + 'Stable paragraph contains benchmarkneedle and **bold** text with `code`. '.repeat(16)+'\n\n- First item\n- Second item\n\n'; } return result; }
async function bounded(promise, stage){ let timer; try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(`${stage} exceeded 30000 ms`)),30000);})]);}finally{clearTimeout(timer);} }
(async()=>{
 save(); console.log('OUTPUT',out);
 const sizesArgument=process.argv.find(arg=>arg.startsWith('--sizes='));
 const sizes=sizesArgument?sizesArgument.slice(8).split(',').map(value=>Number(value)*1024):[100*1024,400*1024,1024*1024,...(process.argv.includes('--stress')?[2*1024*1024]:[])];
 if(!sizes.length||sizes.some(bytes=>!Number.isInteger(bytes)||bytes<1024||bytes>2*1024*1024))throw Error('Invalid --sizes KiB list');
 for(const bytes of sizes){
  const text=fixture(bytes), file=path.join(out,`${bytes}.md`); fs.writeFileSync(file,text);
  const row={bytes:Buffer.byteLength(text),headings:(text.match(/^#/gm)||[]).length,errors:[],samples:[]}; report.cases.push(row);
  const searchModule=path.join(appRoot,'src/ui/document-search.js');
  if(fs.existsSync(searchModule)) { const search=require(searchModule); row.replaceAllPlanNodeSamples=[]; for(let i=0;i<3;i++){const start=performance.now(),plan=search.replaceAll(text,'benchmarkneedle','replacement');row.replaceAllPlanNodeSamples.push({durationMs:performance.now()-start,count:plan.count});} }
  save(); let app;
  try{
   const start=performance.now(); app=await electron.launch({args:[appRoot,file],env:{...process.env,MDDOC_TEST_DATA:path.join(out,`data-${bytes}`),MDDOC_TEST_HIDDEN:'1'},timeout:30000});
   console.log('STAGE launched',bytes); const page=await bounded(app.firstWindow(),'first window'); page.setDefaultTimeout(30000); console.log('STAGE window',bytes); page.on('pageerror',e=>row.errors.push(e.message));
   await bounded(app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false)),'unthrottle'); console.log('STAGE unthrottled',bytes);
   await bounded(page.waitForFunction(()=>window.appReady,{},{timeout:30000,polling:100}),'appReady'); console.log('STAGE ready',bytes); row.openReadyMs=performance.now()-start;
   row.initializationToast=await page.locator('#toast').textContent(); if(/初始化失败|initiali[sz]ation.*(fail|error)/i.test(row.initializationToast)) throw Error('Handled initialization failure: '+row.initializationToast);
   row.initialMode=await page.evaluate(()=>document.querySelector('#source').hidden?'rich':'source'); row.irNodes=await page.locator('.vditor-ir *').count();
   row.sourceSwitchMs=await bounded(page.evaluate(async()=>{const t=performance.now();await toggleSource(true);return performance.now()-t;}),'source switch');
   if(process.argv.includes('--profile-input'))await page.evaluate(()=>{
    window.__inputProfile={};
    for(const name of ['captureSelection','captureEdit','historyIcons','status'])if(typeof window[name]==='function'){
     const original=window[name];window[name]=function(...args){const t=performance.now();try{return original.apply(this,args);}finally{const p=__inputProfile[name]||={calls:0,ms:0};p.calls++;p.ms+=performance.now()-t;}};
    }
    if(typeof session!=='undefined'&&session?.history){const record=session.history.record;session.history.record=function(...args){const t=performance.now();try{return record.apply(this,args);}finally{const p=__inputProfile.historyRecord||={calls:0,ms:0};p.calls++;p.ms+=performance.now()-t;}};}
    const source=document.querySelector('#source'),scroll=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop');
    if(scroll?.get)Object.defineProperty(source,'scrollTop',{configurable:true,get(){const t=performance.now();try{return scroll.get.call(this);}finally{const p=__inputProfile.scrollTopRead||={calls:0,ms:0};p.calls++;p.ms+=performance.now()-t;}},set(value){scroll.set.call(this,value);}});
   });
   for(let i=0;i<3;i++){
    const sample=await bounded(page.evaluate(async i=>{
     const el=document.querySelector('#source'); el.setSelectionRange(el.value.length,el.value.length); if(window.__inputProfile)window.__inputProfile={}; const t=performance.now(); el.setRangeText(`\n## Timing edit ${i}\n`,el.selectionStart,el.selectionEnd,'end'); const setRangeMs=performance.now()-t; el.dispatchEvent(new Event('input',{bubbles:true})); const inputMs=performance.now()-t,profile=window.__inputProfile?{setRangeMs,...structuredClone(__inputProfile)}:undefined;
     const f=performance.now();await flush(); const flushMs=performance.now()-f;
     const o=performance.now();await outline();const outlineMs=performance.now()-o;
     return {inputMs,flushMs,outlineMs,profile,outlineContainsEdit:document.querySelector('#outline').textContent.includes(`Timing edit ${i}`)};
    },i),'source input/flush/outline'); row.samples.push(sample); save(); await page.waitForTimeout(350);
   }
   if(!process.argv.includes('--source-only')) row.richSwitchMs=await bounded(page.evaluate(async()=>{const t=performance.now();await toggleSource(false);return performance.now()-t;}),'IR rerender');
   await page.waitForTimeout(350);
   row.findStartMode=await page.evaluate(()=>document.querySelector('#source').hidden?'rich':'source');
   row.findMs=await bounded(page.evaluate(async()=>{const t=performance.now(); await command('find');const el=document.querySelector('#document-search-query')||document.querySelector('#find-input');const count=document.querySelector('#document-search-count')||document.querySelector('#find-count');const updated=new Promise(resolve=>{const observer=new MutationObserver(()=>{if(/\d+\s*\/\s*[1-9]\d*/.test(count.textContent)){clearTimeout(deadline);observer.disconnect();resolve();}});const deadline=setTimeout(()=>{observer.disconnect();resolve();},2000);observer.observe(count,{childList:true,subtree:true,characterData:true});});el.value='benchmarkneedle';el.dispatchEvent(new Event('input',{bubbles:true}));await updated;return {duration:performance.now()-t,count:count.textContent,implementation:el.id};}),'find');
   row.findResultObserved=/\d+\s*\/\s*[1-9]\d*/.test(row.findMs.count); row.completed=true;
  }catch(e){row.failure=e.message;process.exitCode=1;}
  finally{save();console.log(JSON.stringify(row));if(app){try{await bounded(app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())),'destroy test windows');await bounded(app.close(),'close');}catch{app.process().kill();}}}
 }
 console.log('REPORT',path.join(out,'report.json'));
})().catch(e=>{console.error(e);process.exitCode=1;});
