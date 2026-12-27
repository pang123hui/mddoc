'use strict';
// Chromium composition protocol regression for unified CM6 editor, NOT real OS IME acceptance.
const {_electron:electron}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const out=path.resolve('test-output','composition-'+Date.now());fs.mkdirSync(out,{recursive:true});
let app,page;const results=[],pass=name=>{results.push(name);console.log('PASS',name);};
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:path.resolve(process.env.MDDOC_EXECUTABLE),args:[]}:{args:['.']}),env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});const runtime=await app.evaluate(({app})=>({version:app.getVersion(),packaged:app.isPackaged,appPath:app.getAppPath()}));assert.equal(runtime.version,require('../package.json').version);assert.equal(runtime.packaged,!!process.env.MDDOC_EXECUTABLE);if(runtime.packaged)assert(runtime.appPath.endsWith('.asar'));console.log('RUNTIME',JSON.stringify(runtime));page=await app.firstWindow();await page.waitForFunction(()=>window.appReady);await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
 await page.evaluate(async()=>{await command('new');await toggleSource(true);});
 const cdp=await page.context().newCDPSession(page);
 const spelling=async text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
 const commit=async text=>cdp.send('Input.insertText',{text});
 const text=()=>page.evaluate(()=>session.history.text);
 const editorView=()=>page.evaluate(()=>{const s=editor.getSelection();return {focused:editor.hasFocus(),anchor:s.anchor,head:s.head,scroll:Math.round(s.scroll)};});
 async function focusEnd(){await page.evaluate(()=>{editor.focus();const end=editor.getValue().length;editor.setSelection(end,end);editor.scrollDOM.scrollTop=editor.scrollDOM.scrollHeight;});}

 // 1. Cancelled spelling never returns in cross-mode undo/redo
 await focusEnd();
 await spelling('ni');await page.waitForTimeout(700);assert.equal(await text(),'');await commit('尼');await page.waitForTimeout(80);assert.equal(await text(),'尼');await spelling('hao');await page.waitForTimeout(700);assert.equal(await text(),'尼');await spelling('');await page.waitForTimeout(80);assert.equal(await page.evaluate(()=>editor.getValue()),'尼');await page.evaluate(()=>toggleSource(false));await page.evaluate(()=>historyStep('undo'));assert.equal(await text(),'');await page.evaluate(()=>historyStep('redo'));assert.equal(await text(),'尼');pass('Cancelled spelling never returns in cross-mode undo/redo after idle flush interval');

 // 2. Committed candidates have separate atomic undo boundaries
 await page.evaluate(()=>toggleSource(true));await focusEnd();await spelling('hao');await commit('好');await page.waitForTimeout(80);assert.equal(await text(),'尼好');await page.evaluate(()=>historyStep('undo'));assert.equal(await text(),'尼');await page.evaluate(()=>historyStep('redo'));assert.equal(await text(),'尼好');pass('Committed candidates have separate atomic undo boundaries');

 // 3. Undo while composing does not mutate committed document
 await focusEnd();await spelling('ma');await page.evaluate(()=>historyStep('undo'));assert.equal(await text(),'尼好');await spelling('');pass('Undo while composing does not mutate committed document');

 // 4. Ordinary flush preserves focus, selection and scroll
 await page.evaluate(()=>{editor.focus();editor.setSelection(1,1);});const before=await editorView();await page.evaluate(()=>flush());assert.deepEqual(await editorView(),before);pass('Ordinary flush preserves focus selection and scroll');

 // 5. Rich editor composition commit and cancel share the same cross-mode history
 await page.evaluate(async()=>{await command('new');await toggleSource(false);});await focusEnd();await spelling('ni');await commit('你');await page.waitForTimeout(200);const committed=await text();assert.match(committed,/你/);await spelling('hao');await page.waitForTimeout(700);assert.equal(await text(),committed);await spelling('');await page.waitForTimeout(200);await page.evaluate(()=>toggleSource(true));await page.evaluate(()=>historyStep('undo'));assert.equal(await text(),'');await page.evaluate(()=>historyStep('redo'));assert.equal(await text(),committed);pass('Rich editor composition commit and cancel share the same cross-mode history');

 // 6. Long composition retains prior committed debounce text in recovery without provisional spelling
 await page.evaluate(async()=>{await command('new');await toggleSource(true);const v=editor.view;v.focus();v.dispatch({changes:{from:0,to:v.state.doc.length,insert:'committed before IME'},selection:{anchor:20},userEvent:'input'});});
 await spelling('hao');await page.waitForTimeout(900);assert.equal((await page.evaluate(()=>desktop.bootstrap())).document.text,'committed before IME');const recovery=JSON.parse(fs.readFileSync(path.join(out,'data','recovery.json'),'utf8'));assert(recovery.documents.some(d=>d.text==='committed before IME'));await spelling('');await page.evaluate(()=>flush());pass('Long composition retains prior committed debounce text in recovery without provisional spelling');

 // 7. Active composition in BOTH rich and source modes blocks save-as/close-tab without forcing blur
 for(const mode of [false,true]){
  await page.evaluate(async mode=>{await command('new');await applyTextEdit('paragraph\n\n'.repeat(60));await toggleSource(mode);},mode);
  for(const action of ['save-as','close-tab']){
   await focusEnd();await spelling('ni');const id=await page.evaluate(()=>documentState.id);await app.evaluate(({dialog})=>{dialog.showSaveDialog=async()=>({canceled:true});dialog.showMessageBox=async()=>({response:2});});await page.evaluate(action=>command(action),action);assert.equal((await editorView()).focused,true);assert.equal(await page.evaluate(()=>operation),false);assert.equal(await page.evaluate(()=>!!composition),true);assert.match(await page.locator('#toast').textContent(),/输入法/);await commit('你');await page.waitForTimeout(80);await page.evaluate(action=>command(action),action);assert.equal(await page.evaluate(()=>documentState.id),id);assert.equal((await editorView()).focused,true);assert.equal(await page.evaluate(()=>!!composition),false);const final=await text();assert.match(final,/你/);await page.keyboard.type('!');await page.waitForFunction(()=>session.history.text.includes('!'));assert((await text()).includes('!'));pass((mode?'Source':'Rich')+' live composition safely blocks '+action+'; commit/retry cancellation restores editing');
  }
 }

 // 8. Backward selection and viewport survive cancelled operation
 await page.evaluate(()=>{toggleSource(false);editor.focus();editor.setSelection(12,2,300);});const backwards=await editorView();await page.evaluate(()=>command('save-as'));assert.deepEqual(await editorView(),backwards);pass('Backward selection and viewport survive cancelled operation');

 // 9. Active composition change rejection restores editing and retries final text without loss
 await focusEnd();await spelling('hao');
 await app.evaluate(({ipcMain})=>{global.__originalChange=ipcMain._invokeHandlers.get('mddoc:change');ipcMain.removeHandler('mddoc:change');ipcMain.handle('mddoc:change',async()=>{throw Error('Synthetic session size limit');});});
 await commit('好');await page.waitForTimeout(80);await page.evaluate(()=>command('save-as'));assert.equal((await editorView()).focused,true);assert.equal(await page.evaluate(()=>operation),false);assert.equal(await page.evaluate(()=>!!composition),false);assert.match(await text(),/好/);assert.match(await page.locator('#toast').textContent(),/Synthetic session size limit/);
 await app.evaluate(({ipcMain})=>{ipcMain.removeHandler('mddoc:change');ipcMain.handle('mddoc:change',global.__originalChange);delete global.__originalChange;});await page.keyboard.type('!');await page.waitForTimeout(350);await page.evaluate(()=>flush());assert.equal((await page.evaluate(()=>desktop.bootstrap())).document.text,await text());pass('Active composition change rejection restores editing and retries final text without loss');

 // 10. Ordinary text immediately after candidate remains a separate undo
 for(const mode of [true,false]){
  await page.evaluate(async mode=>{await command('new');await toggleSource(mode);},mode);await focusEnd();await spelling('ni');await commit('你');await page.waitForTimeout(60);await page.keyboard.type('!');await page.waitForTimeout(60);await page.evaluate(()=>historyStep('undo'));assert.match(await text(),/^你\n?$/);await page.evaluate(()=>historyStep('undo'));assert.equal(await text(),'');pass((mode?'Source':'Rich')+' ordinary text immediately after candidate remains a separate undo');
 }

 // 11. Real pointer Save, mode, tab, close and toolbar actions cannot force candidate commit
 const pointerFile=path.join(out,'pointer.md');await page.evaluate(async()=>{await command('new');await applyTextEdit('尼');await toggleSource(false);});await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},pointerFile);await page.evaluate(()=>command('save-as'));await focusEnd();
 const pointerBefore=fs.readFileSync(pointerFile,'utf8');await spelling('hao');await page.locator('[data-action="save"]').click();await page.waitForFunction(()=>!operation);assert.equal(fs.readFileSync(pointerFile,'utf8'),pointerBefore);assert.equal(await page.evaluate(()=>!!composition&&!composition.ended),true);assert.equal((await editorView()).focused,true);assert.match(await page.locator('#toast').textContent(),/输入法/);pass('Real pointer Save keeps candidates active and disk unchanged');
 for(const control of ['#source-mode','.tab-new','.document-tab.active .tab-close','.document-tab:not(.active) .tab-select','#insert-image','#export-toggle','#recent-toggle','#editor-toolbar button[data-type="bold"]']){const id=await page.evaluate(()=>documentState.id),count=await page.evaluate(()=>tabs.length);await page.locator(control).first().click();assert.equal(await page.evaluate(()=>tabs.length),count);assert.equal(await page.evaluate(()=>documentState.id),id);assert.equal(await page.evaluate(()=>sourceMode),false);assert.equal(await page.evaluate(()=>!!composition&&!composition.ended),true);assert.equal((await editorView()).focused,true);}assert.equal(await page.locator('#recent').isVisible(),false);pass('Real pointer mode tab close and toolbar actions cannot force candidate commit');
 await spelling('');await page.waitForTimeout(80);await page.evaluate(()=>flush());await page.locator('[data-action="save"]').click();await page.waitForFunction(()=>!operation);assert.equal(fs.readFileSync(pointerFile,'utf8'),pointerBefore);await focusEnd();await spelling('hao');await commit('好');await page.waitForTimeout(80);await page.locator('[data-action="save"]').click();await page.waitForFunction(()=>!operation);assert.match(fs.readFileSync(pointerFile,'utf8'),/尼好/);assert.doesNotMatch(fs.readFileSync(pointerFile,'utf8'),/hao/);pass('Explicit candidate cancel and commit restore normal pointer Save without losing text');

 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(results,null,2));console.log('OUTPUT',out);await app.evaluate(({app})=>app.exit(0));
})().catch(async e=>{console.error(e);if(page){const state=await page.evaluate(()=>({composition:composition&&{ended:composition.ended},active:document.activeElement.outerHTML.slice(0,150),text:session.history.text,value:current(),toast:document.querySelector('#toast').textContent})).catch(()=>null);fs.writeFileSync(path.join(out,'failure.json'),JSON.stringify(state,null,2));console.error('FAILURE',out,state);}if(app)await app.evaluate(({app})=>app.exit(1)).catch(()=>{});process.exitCode=1;});
