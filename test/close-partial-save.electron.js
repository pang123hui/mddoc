'use strict';
// Isolated fault-injection regression, not an OS permission/locking or native IME test.
// Only this launched app's native dialogs and recovery-file unlink are intercepted.
const {_electron:electron}=require('playwright');
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'test-output','close-partial-save-'+Date.now());
const data=path.join(out,'data'),recovery=path.join(data,'recovery.json');
const a=path.join(out,'A.txt'),b=path.join(out,'B.txt');
const originalA='original A\n',originalB='original B\n';
const firstA='first saved A\n',nextA='next saved A\n',draftB='unsaved B retained\n';
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(a,originalA);fs.writeFileSync(b,originalB);
let app;const report={executable:process.env.MDDOC_EXECUTABLE||'source',fault:'EPERM on recovery unlink only'};
async function waitFor(label,predicate,timeout=15000){
 const end=Date.now()+timeout;
 while(Date.now()<end){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,50));}
 throw Error('Timed out waiting for '+label);
}
function recoveryDocuments(){
 try{return JSON.parse(fs.readFileSync(recovery,'utf8')).documents||[];}
 catch(error){if(error.code==='ENOENT')return [];throw error;}
}
async function stop(){
 if(!app)return;
 // Playwright evaluates in this app only; never terminate by process name.
 await app.evaluate(()=>{if(globalThis.__partialUnlink)process.getBuiltinModule('fs').unlinkSync=__partialUnlink;}).catch(()=>{});
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
 await app.close().catch(()=>{});app=null;
}
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[]}:{args:[root]}),env:{...process.env,MDDOC_TEST_DATA:data,MDDOC_TEST_HIDDEN:'1'},timeout:120000});
 const p=await app.firstWindow({timeout:120000});await p.waitForFunction(()=>window.appReady);
 const open=async file=>{await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);await p.evaluate(()=>command('open'));};
 const snapshot=()=>p.evaluate(async()=>({ui:{id:documentState.id,path:documentState.path,generation:documentState.generation,dirty:documentState.dirty,text:document.querySelector('#source').value,cleanText:session.cleanText,historyText:session.history.text},main:(await desktop.bootstrap()).document}));
 await open(a);await p.locator('#source').fill(firstA);await p.evaluate(()=>flush());const aid=await p.evaluate(()=>documentState.id);
 await open(b);await p.locator('#source').fill(draftB);await p.evaluate(()=>flush());const bid=await p.evaluate(()=>documentState.id);
 await p.evaluate(id=>switchTab(id),aid);report.before=await snapshot();
 assert.equal(report.before.ui.dirty,true);assert.equal(report.before.main.dirty,true);
 await waitFor('both dirty recovery drafts',()=>{const docs=recoveryDocuments();return docs.some(d=>d.path===a&&d.text===firstA)&&docs.some(d=>d.path===b&&d.text===draftB);});
 await app.evaluate(({dialog},args)=>{
  const fs=process.getBuiltinModule('fs');globalThis.__partialUnlink=fs.unlinkSync;
  globalThis.__partialPrompts=[];globalThis.__partialUnlinkFailures=0;
  fs.unlinkSync=function(file){if(file===args.recovery){__partialUnlinkFailures++;throw Object.assign(new Error('injected recovery deletion failure'),{code:'EPERM'});}return __partialUnlink.apply(this,arguments);};
  dialog.showMessageBox=async(_window,options)=>{
   __partialPrompts.push(options.detail);
   if(options.detail===args.a)return {response:0};
   if(options.detail===args.b)return {response:1};
   throw Error('Unexpected close confirmation: '+options.detail);
  };
 },{recovery,a,b});
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());
 await p.waitForFunction(()=>!operation&&document.querySelector('#toast').textContent.includes('已取消退出'),null,{timeout:15000});
 assert.equal(p.isClosed(),false);
 report.close={...(await snapshot()),toast:await p.locator('#toast').textContent(),fault:await app.evaluate(()=>({prompts:__partialPrompts,unlinkFailures:__partialUnlinkFailures}))};
 assert.deepEqual(report.close.fault.prompts,[a,b]);assert.equal(report.close.fault.unlinkFailures,1);
 assert.match(report.close.toast,/无法清理恢复草稿.*已取消退出/);
 assert.equal(report.close.ui.id,aid);assert.equal(report.close.main.id,aid);
 assert.equal(report.close.ui.generation,report.close.main.generation);
 assert(report.close.ui.generation>report.before.ui.generation);
 assert.equal(report.close.ui.dirty,false);assert.equal(report.close.main.dirty,false);
 assert.equal(report.close.ui.text,firstA);assert.equal(report.close.ui.historyText,firstA);assert.equal(report.close.ui.cleanText,firstA);
 assert.equal(report.close.main.text,firstA);
 assert.deepEqual(fs.readFileSync(a),Buffer.from(firstA));assert.deepEqual(fs.readFileSync(b),Buffer.from(originalB));
 const cachedB=await p.evaluate(id=>{const s=sessions.get(id);return {state:s.state,text:s.history.text};},bid);
 assert.equal(cachedB.state.dirty,true);assert.equal(cachedB.text,draftB);
 assert.equal(report.close.main.tabs.find(t=>t.id===bid).dirty,true);
 await app.evaluate(()=>{process.getBuiltinModule('fs').unlinkSync=__partialUnlink;});
 // Editing A immediately exercises the renderer generation reconciled by close-flush.
 await p.locator('#source').fill(nextA);await p.evaluate(()=>command('save'));report.nextA=await snapshot();
 assert.equal(report.nextA.ui.dirty,false);assert.equal(report.nextA.main.dirty,false);
 assert.equal(report.nextA.ui.generation,report.nextA.main.generation);
 assert(report.nextA.ui.generation>report.close.ui.generation);
 assert.equal(report.nextA.ui.text,nextA);assert.equal(report.nextA.main.text,nextA);
 assert.deepEqual(fs.readFileSync(a),Buffer.from(nextA));
 await p.evaluate(id=>switchTab(id),bid);report.retainedB=await snapshot();
 assert.equal(report.retainedB.ui.id,bid);assert.equal(report.retainedB.main.id,bid);
 assert.equal(report.retainedB.ui.dirty,true);assert.equal(report.retainedB.main.dirty,true);
 assert.equal(report.retainedB.ui.generation,report.retainedB.main.generation);
 assert.equal(report.retainedB.ui.text,draftB);assert.equal(report.retainedB.main.text,draftB);
 assert.deepEqual(fs.readFileSync(b),Buffer.from(originalB));
 await waitFor('only unsaved B draft retained',()=>{const docs=recoveryDocuments();return docs.some(d=>d.path===b&&d.text===draftB)&&!docs.some(d=>d.path===a);});
 report.recovery=recoveryDocuments();report.passed=true;
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report,null,2));console.log('OUTPUT',out);await stop();
})().catch(async error=>{
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
 fs.writeFileSync(path.join(out,'error.txt'),error.stack||String(error));console.error(error);await stop();process.exitCode=1;
});
