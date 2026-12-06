'use strict';
const {_electron:electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','history-detachment-functional-'+Date.now());fs.mkdirSync(out,{recursive:true});let app;
(async()=>{try{
const original='0123456789abcdef'.repeat(65536),file=path.join(out,'synthetic.md');fs.writeFileSync(file,original);
app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[file]}:{args:[root,file]}),env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});
const target=await app.evaluate(({app})=>({version:app.getVersion(),packaged:app.isPackaged}));console.log('TARGET',JSON.stringify(target));const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.waitForFunction(()=>window.appReady);await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
const result=await page.evaluate(async original=>{
if(!sourceMode)throw Error('Expected source-first document');if(session.history.text!==original||session.history.canUndo)throw Error('Expected untouched initial history');const states=[original],input=document.querySelector('#source');
for(let i=0;i<40;i++){const start=512+i*16000,replacement=String.fromCharCode(0x410+i).repeat(32);input.setRangeText(replacement,start,start+32,'end');input.dispatchEvent(new Event('input',{bubbles:true}));await flush();session.history.boundary();states.push(input.value);if(session.history.text!==input.value)throw Error('Input history mismatch');}
const stats={...session.history.stats};if(stats.undo!==40)throw Error('Expected 40 independent edits');
for(let i=39;i>=0;i--){await command('undo');if(input.value!==states[i])throw Error('Undo mismatch '+i);}
for(let i=1;i<=40;i++){await command('redo');if(input.value!==states[i])throw Error('Redo mismatch '+i);}
let unicodeChecks=0;for(const suffix of ['中😀\ud800X\udc00','😀','\ud800','\udc00']){const a='x'.repeat(65536)+suffix+'y'.repeat(64),b=a.slice(0,32000)+'中\ud800\udc00\ud800'+a.slice(32004),h=MdDocHistory.create(a);h.record(b);if(h.undo().text!==a||h.redo().text!==b)throw Error('UTF16 mismatch');unicodeChecks++;}
return {edits:40,undo:40,redo:40,stats,unicodeChecks};
},original);
assert.equal(result.stats.bytes,10240);assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({target,result,errors,limitations:'Hidden isolated actual application. Scripted source input events, not physical keyboard. Functional correctness only; no GC, memory, CPU or speed claim.'},null,2));console.log('PASS',JSON.stringify(result));console.log('OUTPUT',out);
}finally{if(app){await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{});await app.close().catch(()=>{});}}})().catch(e=>{console.error(e);process.exitCode=1;});
