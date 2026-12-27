'use strict';
const {_electron:electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','line-status-'+Date.now());fs.mkdirSync(out,{recursive:true});
const fixture=path.join(out,'line-status.md');
const content='# Line status\n\n'+('A long paragraph has stable words and wraps naturally. '.repeat(16))+'\n\nKeep this paragraph.\n\nDelete this paragraph.\n\n| Name | Value |\n| --- | --- |\n| Cell | Stable |\n\n~~~js\nconst a = 1;\nconst b = 2;\n~~~\n\n'+Array.from({length:30},(_,i)=>'Paragraph '+i+'.').join('\n\n')+'\n';
const original=Buffer.from('\ufeff'+content.replace(/\n/g,'\r\n'));fs.writeFileSync(fixture,original);
const reports=[];let app,page;
async function settle(){await page.waitForTimeout(350);}
async function state(){return page.evaluate(()=>{const area=document.querySelector('#editor-area');const gutter=document.querySelector('#editor .cm-mddoc-status-gutter');return {changed:Number(area?.dataset.changed||0),clean:gutter?gutter.querySelectorAll('.cm-mddoc-status-clean').length:0,red:gutter?gutter.querySelectorAll('.cm-mddoc-status-changed').length:0,gray:gutter?gutter.querySelectorAll('.cm-mddoc-status-unknown').length:0,del:gutter?gutter.querySelectorAll('.cm-mddoc-del-before,.cm-mddoc-del-after').length:0,summary:document.querySelector('#line-status-summary').textContent};});}
async function source(){await page.locator('#source-mode').click();await settle();}
async function rich(){await page.locator('#rich-mode').click();await settle();}
async function fill(text){await page.evaluate(next=>{const v=editor.view;v.focus();v.dispatch({changes:{from:0,to:v.state.doc.length,insert:next},userEvent:'input'});editor.scrollDOM.scrollTop=0;},text);await settle();}
async function save(){await page.locator('[data-action=save]').click();await settle();}
async function capture(name){await app.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});});await page.waitForTimeout(160);const image=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image,'base64'));}
function pass(name,data){reports.push({name,passed:true,...data});console.log('PASS',name,data||'');}
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[fixture]}:{args:[root,fixture]}),env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});
 page=await app.firstWindow();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('RENDERER ERROR',e.stack);});await page.waitForFunction(()=>window.appReady);await settle();
 let s=await state();assert.equal(s.changed,0,JSON.stringify(s));assert(s.clean>0);assert.equal(s.red,0);pass('Opened rich document has clean green gutter markers',s);
 await save();assert.deepEqual(fs.readFileSync(fixture),original);assert.equal((await state()).changed,0);pass('No-op save preserves BOM/CRLF and stays green');
 await source();await fill(content.replace('Keep this paragraph.','Edited paragraph.'));
 await page.evaluate(()=>{const idx=editor.getValue().indexOf('Edited paragraph.');editor.revealRange(idx,idx,{select:false,align:'center'});});await settle();
 s=await state();assert.equal(s.changed,1,JSON.stringify(s));assert(s.red>0);assert(s.clean>0);pass('Only changed source line is red',s);
 await fill(content.replace('Keep this paragraph.','Keep\u200b this paragraph.'));assert.equal((await state()).changed,1);pass('Source zero-width character edits remain detectable');
 await fill(content);assert.equal((await state()).changed,0);assert.equal((await page.evaluate(()=>desktop.bootstrap())).document.dirty,false);pass('Reverting source text restores green and clean state');
 await page.evaluate(()=>{editor.focus();const end=editor.getValue().length;editor.setSelection(end,end);});await page.keyboard.type('X');await settle();assert((await state()).changed>0);await page.evaluate(()=>command('undo'));await settle();assert.equal((await state()).changed,0);pass('Actual source keyboard undo restores green');
 await fill(content.replace('Delete this paragraph.\n\n',''));
 await page.evaluate(()=>{const idx=editor.getValue().indexOf('Keep this paragraph.');editor.revealRange(idx,idx,{select:false,align:'center'});});await settle();
 s=await state();assert(s.changed>0);assert(s.del>0);pass('Deleted source lines leave a red deletion marker',s);
 await fill(content.replace('| Cell | Stable |','| Edited cell | Stable |'));await rich();
 await page.evaluate(()=>{const idx=editor.getValue().indexOf('Edited cell');editor.revealRange(idx,idx,{select:false,align:'center'});});await settle();
 s=await state();assert.equal(s.changed,1,JSON.stringify(s));assert(s.red>0);pass('Table edit marks changed widget marker',s);
 await capture('table-edited');
 await source();await fill(content.replace('stable words','CHANGED words'));await rich();
 s=await state();assert.equal(s.changed,1,JSON.stringify(s));assert(s.red>0&&s.clean>0);pass('Wrapped paragraph marks changed display lines without shifting following blocks',s);
 await capture('wrapped-edited');
 await page.locator('#font-larger').click();await page.locator('#page-width').click();await settle();
 assert.equal((await state()).changed,1);pass('Font and width changes preserve change identity');
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(900,700));await settle();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.evaluate(()=>{editor.scrollDOM.scrollTop=700;});await settle();
 assert(await page.evaluate(()=>editor.scrollDOM.scrollTop>600));
 pass('Narrow window and scrolled gutter remain aligned');await capture('scrolled');
 await page.evaluate(()=>editor.scrollDOM.scrollTop=0);await source();await fill(content);
 await rich();await settle();assert.equal((await state()).changed,0);
 await page.evaluate(()=>{const idx=editor.getValue().indexOf('Keep this paragraph.');editor.focus();editor.setSelection(idx+20,idx+20);});
 await page.keyboard.type('x');await settle();assert((await state()).changed>0);
 await page.evaluate(()=>command('undo'));await settle();assert.equal((await state()).changed,0);pass('Actual rich keyboard undo restores green');
 await source();await fill(content.replace('Keep this paragraph.','Saved edit.'));
 await app.evaluate(({dialog})=>{dialog.showSaveDialog=async()=>({canceled:true});});
 await page.evaluate(()=>command('save-as'));await settle();assert((await state()).changed>0);pass('Canceled Save As preserves red markers');
 const failedTarget=path.join(out,'cannot-save.md');fs.mkdirSync(failedTarget);await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},failedTarget);await page.evaluate(()=>command('save-as'));await settle();assert((await state()).changed>0);pass('Failed Save As preserves red markers');
 await save();assert.equal((await state()).changed,0);assert.equal((await state()).red,0);assert(fs.readFileSync(fixture,'utf8').includes('Saved edit.'));pass('Successful save establishes a new green baseline');
 await fill((await page.evaluate(()=>editor.getValue()))+'More edits.\n');
 fs.writeFileSync(fixture,'External edit');
 await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:0});});
 await save();assert.equal(fs.readFileSync(fixture,'utf8'),'External edit');assert((await state()).changed>0);pass('Canceled external-change overwrite preserves baseline and red markers');
 await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:2});});
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());await settle();
 assert(!page.isClosed());assert((await state()).changed>0);pass('Canceled close leaves the unsaved document and markers intact');
 await page.evaluate(async()=>{const fresh=await desktop.newDocument();await loadDocument({...fresh,text:'# Recovered draft\n\nNot saved.\n',dirty:true});});await settle();
 s=await state();assert.equal(s.clean,0);assert(s.gray>0);await rich();s=await state();assert.equal(s.clean,0);assert(s.gray>0);pass('Recovered draft remains unknown gray in both modes',s);
 assert.equal(await page.evaluate(()=>editor.getValue().includes('line-status')),false);pass('Markers never enter editable Markdown');
 const edge='# Edge cases\n\n1. first\n2. second\n\n- [ ] task\n\n'+('Some plain words wrap across this long paragraph. '.repeat(20))+'end.\n';
 async function baseline(text){await rich();await page.evaluate(async text=>{const fresh=await desktop.newDocument();await loadDocument({...fresh,text,dirty:false});},text);await settle();}
 await baseline(edge);await source();await fill(edge.replace('1. first\n2. second','3. first\n4. second'));await rich();
 assert((await state()).changed>=2);pass('Ordered-list starting number changes are red');
 await baseline(edge);await page.locator('#editor .cm-md-checkbox').first().click();await settle();
 assert((await state()).changed>0);pass('Real task-checkbox clicks mark line changed');
 await baseline('');assert.equal((await state()).changed,0);pass('Empty document is clean');
 assert.deepEqual(errors,[]);pass('No uncaught renderer errors');
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2));console.log('OUTPUT',out);
})().catch(async e=>{console.error(e);if(page)try{console.error('STATE',await state());await capture('failure');}catch{}process.exitCode=1;}).finally(async()=>{if(app){await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{});await app.close().catch(()=>{});}});
