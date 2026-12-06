'use strict';
// Actual application count-node regression, not native IME, typing or performance evidence.
// Mock only file selection. Never replace the statistics scanner/publisher.
const {_electron:electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','document-statistics-'+Date.now());fs.mkdirSync(out,{recursive:true});
const data=path.join(out,'data'),report={createdAt:new Date().toISOString(),checks:[]};let app;
const oracle=text=>{let count=0;for(const char of text)if(!/\s/u.test(char))count++;return count;};
const ascii=Array.from({length:127},(_,i)=>i+1).filter(i=>i!==13).map(i=>String.fromCharCode(i)).join('');
const unicode='\u4e2d\u6587 e\u0301 \ud83d\ude00\ud83d\ude80\n\t\v\f\u00a0\u1680\u2000\u200a\u2028\u2029\u202f\u205f\u3000\ufeff\u0085\u180e\u200b';
const large='a '.repeat(524288); // exactly 1 MiB UTF-8 / UTF-16 units
const fixtures={ascii,unicode,large};const ids={};for(const [name,text]of Object.entries(fixtures))fs.writeFileSync(path.join(out,name+'.txt'),text);
const save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[]}:{args:[root]}),env:{...process.env,MDDOC_TEST_DATA:data,MDDOC_TEST_HIDDEN:'1'},timeout:120000});
 const p=await app.firstWindow({timeout:120000});await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));await p.waitForFunction(()=>window.appReady);report.runtime=await app.evaluate(({app})=>({version:app.getVersion(),exe:process.execPath,userData:app.getPath('userData')}));assert.equal(path.resolve(report.runtime.userData).toLowerCase(),data.toLowerCase());
 async function expectCount(text,id){const count=oracle(text);await p.waitForFunction(({count,id})=>documentState.id===id&&document.querySelector('#count').textContent===count.toLocaleString()+' 字符',{count,id},{timeout:15000});assert.equal(await p.locator('#source').inputValue(),text);assert.equal(await p.evaluate(()=>session.history.text),text);return count;}
 for(const [name,text]of Object.entries(fixtures)){
  const file=path.join(out,name+'.txt');await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);await p.evaluate(()=>command('open'));ids[name]=await p.evaluate(()=>documentState.id);const count=await expectCount(text,ids[name]);report.checks.push({name:'display-'+name,count,bytes:Buffer.byteLength(text)});assert.equal(fs.readFileSync(file,'utf8'),text);
 }
 // Observe only rendered count changes. Read the actual active text at delivery;
 // no application function, scheduler or publish callback is replaced.
 await p.evaluate(()=>{window.__countEvents=[];window.__countObserver=new MutationObserver(()=>{let expected=0;for(const char of session.history.text)if(!/\s/u.test(char))expected++;window.__countEvents.push({owner:documentState.id,display:document.querySelector('#count').textContent,expected:expected.toLocaleString()+' 字符'});});window.__countObserver.observe(document.querySelector('#count'),{childList:true,characterData:true,subtree:true});});
 const finalText='Final \u4e2d\u6587 \ud83d\ude00\n';
 await p.evaluate(async({asciiId,largeId,finalText})=>{
  const edit=text=>{const source=document.querySelector('#source');source.value=text;onInput(text);};
  edit('b'.repeat(1048576));edit('c '.repeat(524288));
  await switchTab(asciiId);edit('short draft');
  await switchTab(largeId);for(let i=0;i<20;i++)edit('temporary '+i+' '.repeat(i));edit(finalText);await flush();
 },{asciiId:ids.ascii,largeId:ids.large,finalText});
 await expectCount(finalText,ids.large);await p.waitForTimeout(500);await expectCount(finalText,ids.large);
 report.countEvents=await p.evaluate(()=>{window.__countObserver.disconnect();return window.__countEvents;});assert(report.countEvents.length>0);for(const event of report.countEvents)assert.equal(event.display,event.expected,'Count published for stale text/owner');assert.equal(report.countEvents.at(-1).owner,ids.large);report.checks.push({name:'rapid-owner-and-edit-final-count'});
 // Separate deterministic edit transaction for undo/redo and precise disk checks.
 await p.evaluate(async id=>{await switchTab(id);},ids.unicode);await expectCount(unicode,ids.unicode);
 const edited=unicode+'\nSaved \u4e2d\ud83d\ude42';await p.evaluate(text=>applyTextEdit(text),edited);await expectCount(edited,ids.unicode);assert.equal(await p.evaluate(()=>documentState.dirty),true);
 await p.evaluate(()=>historyStep('undo'));await expectCount(unicode,ids.unicode);assert.equal(await p.evaluate(()=>documentState.dirty),false);assert.equal(await p.evaluate(()=>session.history.canRedo),true);
 await p.evaluate(()=>historyStep('redo'));await expectCount(edited,ids.unicode);assert.equal(await p.evaluate(()=>documentState.dirty),true);const file=path.join(out,'unicode.txt');assert.equal(fs.readFileSync(file,'utf8'),unicode);
 await p.evaluate(()=>command('save'));await expectCount(edited,ids.unicode);assert.equal(await p.evaluate(()=>documentState.dirty),false);assert(fs.readFileSync(file).equals(Buffer.from(edited,'utf8')));report.checks.push({name:'undo-redo-save-exact-text-count-and-bytes'});
 report.passed=true;save();console.log('OUTPUT',out);await app.evaluate(({app})=>app.exit(0));await app.close();app=null;
})().catch(async error=>{report.error=String(error.stack||error);save();console.error(error);if(app)await app.evaluate(({app})=>app.exit(1)).catch(()=>{});process.exitCode=1;});
