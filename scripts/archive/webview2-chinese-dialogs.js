'use strict';
// Native dialogs are answered by the CUA operator, never stubbed. Synthetic data only; no clipboard APIs.
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),crypto=require('crypto');
const {launch,root,sleep}=require('./webview2-benchmark');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{if(!process.argv.includes('--run'))return;
const out=path.join(root,'test-output','webview2-chinese-dialogs-'+Date.now()),profile=path.join(out,'profile');fs.mkdirSync(profile,{recursive:true});
const file=path.join(out,'中文取消测试.md');fs.writeFileSync(file,'# Chinese dialog synthetic fixture\n');
const report={checks:[],clipboardAccess:false,scope:'Real native Chinese dialog cancellation with synthetic dirty text/history/disk/recovery preservation'};let app;
for(const k of Object.keys(process.env))if(k.startsWith('MDDOC_WEBVIEW_TEST_'))delete process.env[k];
try{app=await launch('webview2',process.env.MDDOC_WEBVIEW_EXECUTABLE,file,profile);const p=app.page;await p.evaluate(async()=>{await toggleSource(true);await applyTextEdit('# 尚未保存的合成测试内容\n');await flush()});for(let i=0;i<100&&!fs.existsSync(path.join(profile,'recovery.json'));i++)await sleep(100);assert(fs.existsSync(path.join(profile,'recovery.json')),'Recovery snapshot was not persisted');
const state=()=>p.evaluate(async()=>({document:(await desktop.bootstrap()).document,text:session.history.text,stats:session.history.stats}));
for(const stage of ['close-cancel','saveas-cancel','open-cancel','export-cancel']){const before=await state(),disk=sha(fs.readFileSync(file)),recovery=sha(fs.readFileSync(path.join(profile,'recovery.json')));const ack=path.join(out,stage+'.json');
await p.evaluate(stage=>{window.__nativeCancelResult=null;const task=stage==='close-cancel'?desktop.closeDocument(documentState.id):stage==='saveas-cancel'?desktop.save(true,documentState.id):stage==='open-cancel'?desktop.open():command('export-docx');Promise.resolve(task).then(v=>window.__nativeCancelResult={done:true},e=>window.__nativeCancelResult={error:e.message});},stage);
fs.writeFileSync(path.join(out,'pending.json'),JSON.stringify({stage,pid:app.child.pid,ackPath:ack,action:'Inspect actual Chinese dialog and click Cancel only. Record observed title/text/buttons in ack: {native:true,cancelled:true,chineseObserved:true,observed:"..."}.'},null,2));console.log('NATIVE_DIALOG',JSON.stringify({out,stage,pid:app.child.pid}));const start=Date.now();while(!fs.existsSync(ack)){if(Date.now()-start>900000)throw Error('Native cancellation timeout '+stage);await sleep(250)}const evidence=JSON.parse(fs.readFileSync(ack));assert(evidence.native&&evidence.cancelled&&evidence.chineseObserved);await p.waitForFunction(()=>window.__nativeCancelResult?.done,{timeout:15000});assert.deepEqual(await state(),before);assert.equal(sha(fs.readFileSync(file)),disk);assert.equal(sha(fs.readFileSync(path.join(profile,'recovery.json'))),recovery);report.checks.push({stage,passed:true,evidence});fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));}
report.completed=true;
}catch(e){report.failure=e.stack;process.exitCode=1}finally{if(app)await app.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT',out)}})();
