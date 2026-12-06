'use strict';
const {_electron:electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','line-status-'+Date.now());fs.mkdirSync(out,{recursive:true});
const fixture=path.join(out,'line-status.md');
const content='# Line status\n\n'+('A long paragraph has stable words and wraps naturally. '.repeat(16))+'\n\nKeep this paragraph.\n\nDelete this paragraph.\n\n| Name | Value |\n| --- | --- |\n| Cell | Stable |\n\n~~~js\nconst a = 1;\nconst b = 2;\n~~~\n\n'+Array.from({length:30},(_,i)=>'Paragraph '+i+'.').join('\n\n')+'\n';
const original=Buffer.from('\ufeff'+content.replace(/\n/g,'\r\n'));fs.writeFileSync(fixture,original);
const reports=[];let app,page;
async function settle(){await page.waitForTimeout(400);}
async function state(){return page.evaluate(()=>{const g=document.querySelector('#line-status-gutter');return {changed:+g.dataset.changed,deleted:+g.dataset.deleted,unknown:g.dataset.unknown==='true',clean:g.querySelectorAll('.clean').length,red:g.querySelectorAll('.changed').length,gray:g.querySelectorAll('.unknown').length,summary:document.querySelector('#line-status-summary').textContent};});}
async function source(){await page.locator('#source-mode').click();await settle();}
async function rich(){await page.locator('#rich-mode').click();await settle();}
async function fill(text){await page.locator('#source').fill(text);await page.locator('#source').evaluate(el=>el.scrollTop=0);await settle();}
async function save(){await page.locator('[data-action=save]').click();await settle();}
async function assertRail(expected){const actual=await page.evaluate(()=>{const g=document.querySelector('#line-status-gutter'),rail=g.querySelector('.line-status-rail'),r=rail?.getBoundingClientRect(),b=g.getBoundingClientRect();return {count:g.querySelectorAll('.line-status-rail').length,state:rail?.dataset.state,top:r?.top,bottom:r?.bottom,gutterTop:b.top,gutterBottom:b.bottom,broken:g.querySelectorAll('.line-status-mark.clean,.line-status-mark.unknown').length};});assert.equal(actual.count,1);assert.equal(actual.state,expected);assert.equal(actual.broken,0);assert(Math.abs(actual.top-actual.gutterTop)<1);assert(Math.abs(actual.bottom-actual.gutterBottom)<1);}
async function capture(name){await app.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});});await page.waitForTimeout(200);const image=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image,'base64'));}
function pass(name,data){reports.push({name,passed:true,...data});console.log('PASS',name,data||'');}
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[fixture]}:{args:[root,fixture]}),env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});
 page=await app.firstWindow();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('RENDERER ERROR',e.stack);});await page.waitForFunction(()=>window.appReady);await settle();
 let s=await state();assert.equal(s.changed,0,JSON.stringify(s));assert.equal(s.clean,1);assert.equal(s.red,0);pass('Opened rich document has one continuous green rail',s);await assertRail('clean');
 await save();assert.deepEqual(fs.readFileSync(fixture),original);assert.equal((await state()).changed,0);pass('No-op save preserves BOM/CRLF and stays green');
 await source();await fill(content.replace('Keep this paragraph.','Edited paragraph.'));
 s=await state();assert.equal(s.changed,1,JSON.stringify(s));assert(s.red>0);assert(s.clean>0);pass('Only changed source line is red',s);await assertRail('clean');
 await fill(content.replace('Keep this paragraph.','Keep\u200b this paragraph.'));assert.equal((await state()).changed,1);pass('Source zero-width character edits remain detectable');
 await fill(content);assert.equal((await state()).changed,0);assert.equal((await page.evaluate(()=>desktop.bootstrap())).document.dirty,false);pass('Reverting source text restores green and clean state');
 await page.locator('#source').focus();await page.keyboard.press('Control+End');await page.keyboard.type('X');await settle();assert((await state()).changed>0);await page.keyboard.press('Control+z');await settle();assert.equal((await state()).changed,0);pass('Actual source keyboard undo restores green');
 await fill(content.replace('Delete this paragraph.\n\n',''));s=await state();assert(s.deleted>0);assert(await page.locator('.line-status-mark.deletion').count());pass('Deleted source lines leave a red deletion marker',s);
 await fill(content.replace('| Cell | Stable |','| Edited cell | Stable |'));await rich();
 s=await state();assert.equal(s.changed,1,JSON.stringify(s));assert(s.red>0);pass('Table edit changes only its row marker',s);
 await capture('table-edited');
 await source();await fill(content.replace('stable words','CHANGED words'));await rich();
 s=await state();assert.equal(s.changed,1,JSON.stringify(s));assert(s.red>0&&s.clean>0);pass('Wrapped paragraph marks changed display lines without shifting following blocks',s);
 await capture('wrapped-edited');
 await page.locator('#font-larger').click();await page.locator('#page-width').click();await settle();
 assert.equal((await state()).changed,1);pass('Font and width changes preserve change identity');
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(900,700));await settle();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.evaluate(()=>{const s=mdEditor.vditor.ir.element;s.scrollTop=700;});await settle();
 assert(await page.evaluate(()=>mdEditor.vditor.ir.element.scrollTop>600));
 assert(await page.evaluate(()=>{const g=document.querySelector('#line-status-gutter').getBoundingClientRect();return [...document.querySelectorAll('.line-status-mark')].every(n=>{const r=n.getBoundingClientRect();return r.top>=g.top-1&&r.top<=g.bottom+1;});}));pass('Narrow window and scrolled gutter remain clipped and aligned');await assertRail('clean');
 await capture('scrolled');
 await page.evaluate(()=>mdEditor.vditor.ir.element.scrollTop=0);await source();await fill(content);
 await rich();await page.waitForTimeout(900);assert.equal((await state()).changed,0);
 const paragraph=page.locator('.vditor-ir > pre > p').filter({hasText:'Keep this paragraph.'}).first();
 await paragraph.click();await page.keyboard.press('End');await page.keyboard.type('x');await page.waitForTimeout(1000);assert((await state()).changed>0);
 await page.keyboard.press('Control+z');await settle();assert.equal((await state()).changed,0);pass('Actual rich keyboard undo restores green');
 await source();await fill(content.replace('Keep this paragraph.','Saved edit.'));
 await app.evaluate(({dialog})=>{dialog.showSaveDialog=async()=>({canceled:true});});
 await page.evaluate(()=>command('save-as'));await settle();assert((await state()).changed>0);pass('Canceled Save As preserves red markers');
 const failedTarget=path.join(out,'cannot-save.md');fs.mkdirSync(failedTarget);await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},failedTarget);await page.evaluate(()=>command('save-as'));await settle();assert((await state()).changed>0);pass('Failed Save As preserves red markers');
 await save();assert.equal((await state()).changed,0);assert.equal((await state()).red,0);assert(fs.readFileSync(fixture,'utf8').includes('Saved edit.'));pass('Successful save establishes a new green baseline');
 await fill((await page.locator('#source').inputValue())+'More edits.\n');
 fs.writeFileSync(fixture,'External edit');
 await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:0});});
 await save();assert.equal(fs.readFileSync(fixture,'utf8'),'External edit');assert((await state()).changed>0);pass('Canceled external-change overwrite preserves baseline and red markers');
 await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:2});});
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());await settle();
 assert(!page.isClosed());assert((await state()).changed>0);pass('Canceled close leaves the unsaved document and markers intact');
 await page.evaluate(async()=>{const fresh=await desktop.newDocument();await loadDocument({...fresh,text:'# Recovered draft\n\nNot saved.\n',dirty:true});});await settle();
 s=await state();assert(s.unknown);assert.equal(s.clean,0);assert(s.gray>0);await rich();s=await state();assert(s.unknown);assert.equal(s.clean,0);pass('Recovered draft remains unknown in both modes',s);await assertRail('unknown');
 assert.equal(await page.evaluate(()=>mdEditor.getValue().includes('line-status')),false);assert.equal(await page.locator('#editor .line-status-mark').count(),0);pass('Markers never enter editable Markdown');

 const edge='# Edge cases\n\n1. first\n2. second\n\n- [ ] task\n\n'+('Some plain words wrap across this long paragraph. '.repeat(20))+'end.\n';
 async function baseline(text){await rich();await page.evaluate(async text=>{const fresh=await desktop.newDocument();await loadDocument({...fresh,text,dirty:false});},text);await settle();}
 await baseline(edge);await source();await fill(edge.replace('1. first\n2. second','3. first\n4. second'));await rich();
 assert((await state()).changed>=2);pass('Ordered-list starting number changes are red');
 await baseline(edge);await page.locator('.vditor-ir input[type=checkbox]').first().click();await page.waitForTimeout(1000);
 assert((await state()).changed>0);pass('Real task-checkbox clicks invalidate the cached comparison');
 await baseline(edge);await source();await fill(edge.replace('Some plain','**Some** plain').replace('end.','finish.'));await rich();
 assert((await state()).red>=3);pass('Combined formatting and text edits conservatively mark the paragraph');
 // Alternate equal blocks so the whole-editor single-entry cache cannot
 // supply the per-pass reuse. A fresh DOM still distinguishes one edited row.
 const repeated=Array.from({length:12},()=>['Repeated **alpha**.','Repeated **beta**.']).flat().join('\n\n')+'\n';
 await baseline(repeated);
 const work=await page.evaluate(()=>{
   const actual=mdEditor.vditor.ir.element,lute=mdEditor.vditor.lute;
   const before=actual.innerHTML,convert=lute.VditorIRDOM2Md,clone=Element.prototype.cloneNode;
   let conversions=0,clones=0;
   lute.VditorIRDOM2Md=function(html){conversions++;return convert.call(this,html);};
   Element.prototype.cloneNode=function(...args){clones++;return clone.apply(this,args);};
   try{lineStatus.remember(cleanText,session.renderedText,{useCurrent:true});}
   finally{lute.VditorIRDOM2Md=convert;Element.prototype.cloneNode=clone;}
   return {conversions,clones,unchanged:actual.innerHTML===before};
 });
 assert.deepEqual(work,{conversions:2,clones:0,unchanged:true});
 await source();await fill(repeated.replace('Repeated **beta**.','Repeated **modified**.'));await rich();
 assert.equal((await state()).changed,1);pass('Exact repeated blocks reuse each conversion and retain one changed block',work);
 await baseline(repeated);await settle();
 const baselineRecords=await page.evaluate(async()=>{
   const root=mdEditor.vditor.ir.element, first=root.querySelector('strong').firstChild;
   const saved=first.data, original=mdEditor.getValue;
   let fullReads=0;
   mdEditor.getValue=function(...args){fullReads++;return original.apply(this,args);};
   try{
     // Queue a real content mutation and its revert before the fresh, exact
     // baseline. Neither should invalidate the snapshot of the restored DOM.
     first.data='before baseline';first.data=saved;
     lineStatus.remember(cleanText,session.renderedText,{useCurrent:true});
     await new Promise(resolve=>setTimeout(resolve,180));
     return {fullReads,changed:+document.querySelector('#line-status-gutter').dataset.changed};
   }finally{mdEditor.getValue=original;}
 });
 assert.deepEqual(baselineRecords,{fullReads:0,changed:0});pass('Records already captured by an exact baseline do not repeat whole-document serialization');
 await page.evaluate(()=>{
   const first=mdEditor.vditor.ir.element.querySelector('strong').firstChild;
   lineStatus.remember(cleanText,session.renderedText,{useCurrent:true});
   // This record is newer, even though no user-input event or new task occurs.
   first.data='after baseline';
 });
 await page.waitForFunction(()=>document.querySelector('#line-status-gutter').dataset.changed==='1');
 assert((await state()).red>0);pass('A content change immediately after the baseline remains red');
 await baseline('tiny\n');await source();await fill('x'.repeat(400001));assert.equal((await state()).summary,'逐行标记受限');assert.equal((await state()).clean,0);pass('Oversized text pauses markers rather than falsely reporting clean');
 await baseline(Array.from({length:6005},(_,i)=>'p'+i).join('\n\n'));
 assert.equal((await state()).summary,'逐行标记受限');assert.equal((await state()).clean,0);pass('Many small blocks hit the bounded comparison limit');
 await baseline('');assert.equal((await state()).changed,0);pass('Empty document is clean');

 assert.deepEqual(errors,[]);pass('No uncaught renderer errors');
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2));console.log('OUTPUT',out);
})().catch(async e=>{console.error(e);if(page)try{console.error('STATE',await state());await capture('failure');}catch{}process.exitCode=1;}).finally(async()=>{if(app){await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{});await app.close().catch(()=>{});}});
