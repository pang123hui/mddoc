'use strict';
// Isolated actual IPC/save regression. No user files; JSON byte counts are payload
// proxies, not Chromium wire sizes or process-memory/performance measurements.
const {_electron:electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','preferences-refresh-'+Date.now());fs.mkdirSync(out,{recursive:true});
const data=path.join(out,'data'),file=path.join(out,'fixture.txt'),saveAs=path.join(out,'saved-as.txt'),initial='a'.repeat(1048576),report={checks:[],createdAt:new Date().toISOString()};fs.writeFileSync(file,initial);let app;
const save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[]}:{args:[root]}),env:{...process.env,MDDOC_TEST_DATA:data,MDDOC_TEST_HIDDEN:'1'},timeout:120000});
 const p=await app.firstWindow({timeout:120000});await p.waitForFunction(()=>window.appReady);
 report.runtime=await app.evaluate(({app})=>({version:app.getVersion(),exe:process.execPath,userData:app.getPath('userData')}));assert.equal(path.resolve(report.runtime.userData).toLowerCase(),data.toLowerCase());
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);await p.evaluate(()=>command('open'));
 assert.equal(await p.locator('#source').inputValue(),initial);
 // Test-only wrappers call the original registered handler, retaining its source guard.
 await app.evaluate(({ipcMain})=>{globalThis.__refreshEvidence=[];for(const name of ['mddoc:bootstrap','mddoc:refresh-preferences']){const original=ipcMain._invokeHandlers.get(name);if(typeof original!=='function')throw Error('Missing registered handler '+name);ipcMain.removeHandler(name);ipcMain.handle(name,async(...args)=>{const result=await original(...args);globalThis.__refreshEvidence.push({name,jsonBytes:Buffer.byteLength(JSON.stringify(result),'utf8'),keys:Object.keys(result)});return result;});}});
 await p.evaluate(async()=>{await desktop.bootstrap();await desktop.refreshPreferences();});
 report.payloadComparison=await app.evaluate(()=>globalThis.__refreshEvidence);assert.equal(report.payloadComparison.length,2);assert(report.payloadComparison[0].jsonBytes>1048576);assert(report.payloadComparison[1].jsonBytes<16384);for(const key of ['document','text','dataDir'])assert(!report.payloadComparison[1].keys.includes(key));report.checks.push('1 MiB metadata refresh returns no document/text/dataDir');
 const prefsFile=path.join(data,'preferences.json'),prefsBefore=fs.readFileSync(prefsFile),mtimeBefore=fs.statSync(prefsFile).mtimeMs;await p.evaluate(()=>desktop.refreshPreferences());assert(fs.readFileSync(prefsFile).equals(prefsBefore));assert.equal(fs.statSync(prefsFile).mtimeMs,mtimeBefore);report.checks.push('Read-only refresh does not rewrite preferences');
 const edited='b'+initial.slice(1);await p.evaluate(async text=>{await applyTextEdit(text);},edited);
 await app.evaluate(()=>{globalThis.__refreshEvidence=[];});await p.evaluate(()=>command('save'));assert.equal(fs.readFileSync(file,'utf8'),edited);assert.equal(await p.evaluate(()=>documentState.dirty),false);
 report.savePayloads=await app.evaluate(()=>globalThis.__refreshEvidence);assert.deepEqual(report.savePayloads.map(x=>x.name),['mddoc:refresh-preferences']);assert.equal(await p.evaluate(()=>preferences.recent[0]),file);report.checks.push('Save preserves exact content and recent list using only narrow refresh');
 await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});globalThis.__refreshEvidence=[];},saveAs);await p.evaluate(()=>command('save-as'));
 assert.equal(fs.readFileSync(saveAs,'utf8'),edited);assert.equal(fs.readFileSync(file,'utf8'),edited);assert.equal(await p.evaluate(()=>documentState.path),saveAs);assert.equal(await p.evaluate(()=>preferences.recent[0]),saveAs);assert.equal(await p.locator('#recent').getByTitle(saveAs).count(),1);
 report.saveAsPayloads=await app.evaluate(()=>globalThis.__refreshEvidence);assert.deepEqual(report.saveAsPayloads.map(x=>x.name),['mddoc:refresh-preferences']);report.checks.push('Save As refreshes path/recent UI without redundant bootstrap text');
 const external='c'+edited.slice(1);fs.writeFileSync(saveAs,external);await p.evaluate(()=>desktop.refreshPreferences());await p.waitForFunction(text=>documentState.text===text&&session.history.text===text&&!documentState.dirty,external,{timeout:20000});assert.equal(await p.locator('#source').inputValue(),external);report.checks.push('External clean-file change still reaches current document after refresh');
 report.passed=true;save();console.log('OUTPUT',out);await app.evaluate(({app})=>app.exit(0));await app.close();app=null;
})().catch(async error=>{report.error=String(error.stack||error);save();console.error(error);if(app)await app.evaluate(({app})=>app.exit(1)).catch(()=>{});process.exitCode=1;});
