'use strict';
// Isolated hidden Electron; synthetic ClipboardEvent, never system clipboard.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { _electron: electron } = require('playwright');
const candidate = require('./ir-paste-candidate');
const root = path.resolve(__dirname, '../..');
const out = path.join(root, 'test-output', 'ir-paste-candidate-' + Date.now());
fs.mkdirSync(out, {recursive: true});
const report = {networkAttempts: [], supported: [], unsupported: [], failed: [], budget: [], limitations: ['Synthetic stable Vditor paste, not native clipboard/keyboard or WebView2.', 'No product integration, commit/history/undo/focus-race coverage.', 'Input/output/node bounds are not a hard synchronous timeout or peak-memory bound.']};
function check(name, fn) {
 try { fn(); report.budget.push(name); }
 catch (error) { report.failed.push({name, error: String(error)}); }
}
const limits = candidate.limits;
const snap = (active, other = '') => ({activeId: 'a', expectedTabIds: ['a','unvisited'], tabs: [{id:'a',markdown:active},{id:'unvisited',markdown:other}]});
check('Unicode UTF-8 exact', () => assert.equal(candidate.bytes('中😀e\u0301'), Buffer.byteLength('中😀e\u0301')));
check('Final document exactly 12 MiB', () => assert.equal(candidate.budget(snap(''), '中'.repeat(limits.document/3)).status, 'ok'));
check('Final document +1 byte', () => assert.equal(candidate.budget(snap(''), '中'.repeat(limits.document/3)+'x').reason, 'document-budget'));
check('All tabs exactly 24 MiB', () => assert.equal(candidate.budget(snap('', 'x'.repeat(limits.document)), 'x'.repeat(limits.document)).sessionBytes, limits.session));
check('Unvisited tab makes session +1 byte', () => {const s=snap('', 'x'.repeat(limits.document));s.expectedTabIds.push('third');s.tabs.push({id:'third',markdown:'x'});assert.equal(candidate.budget(s,'x'.repeat(limits.document)).reason,'session-budget');});
check('Incomplete manifest refused', () => {const s=snap('');s.tabs.pop();assert.equal(candidate.budget(s,'x').reason,'incomplete-tab-manifest');});
check('Invalid Unicode refused', () => assert.equal(candidate.budget(snap(''),'\ud800').reason,'invalid-unicode'));
check('Missing tab ID refused', () => assert.equal(candidate.budget({tabs:[{markdown:''}],expectedTabIds:[undefined]},'').reason,'invalid-tab-id'));
check('Duplicate tab ID refused', () => {const s=snap('');s.tabs[1].id='a';assert.equal(candidate.budget(s,'').reason,'incomplete-tab-manifest');});
check('More than 20 tabs refused', () => {const s={activeId:'0',expectedTabIds:Array.from({length:21},(_,i)=>String(i)),tabs:Array.from({length:21},(_,i)=>({id:String(i),markdown:''}))};assert.equal(candidate.budget(s,'').reason,'incomplete-tab-manifest');});

const cases = [
 {name:'boundary forms code',base:'`x\n',a:2,b:2,text:'`',reason:'post-spin-unsupported-markup'},
 {name:'boundary forms remote image',base:'![x](\n',a:5,b:5,text:'//example.com/a)',reason:'post-spin-unsupported-markup'},
 {name:'boundary forms image',base:'![x](\n',a:5,b:5,text:'a)',reason:'post-spin-unsupported-markup'},
 {name:'boundary forms math',base:'$x\n',a:2,b:2,text:'$',reason:'post-spin-unsupported-markup'},
 {name:'boundary forms raw HTML',base:'<\n',a:1,b:1,text:'img src=a>',reason:'post-spin-unsupported-markup'},
 {name:'empty at start',a:0,b:0,text:''},
 {name:'whitespace at start',a:0,b:0,text:' \t\r\n '},
 {name:'email autolink',text:'a@example.com',a:2,b:2,reason:'autolink-unproven'},
 {name:'www autolink',text:'www.example.com',a:2,b:2,reason:'autolink-unproven'},
 {name:'middle document paragraph',base:'before\n\nabcdef\n\nafter\n',paragraph:1,text:'中文',a:2,b:2},
 {name:'whole paragraph bold',text:'**粗体**',a:0,b:6},
 {name:'selected dangerous scheme',text:'javascript:alert(1)',a:1,b:4,reason:'selected-link-scheme-unproven'},
 {name:'final session exact',text:'中文😀',a:2,b:2,sessionBoundary:0},
 {name:'final session +1',text:'中文😀',a:2,b:2,sessionBoundary:1,reason:'session-budget'},
 {name:'conversion expansion bound',text:'\\*'.repeat(20000),a:2,b:2,reason:'conversion-output-budget'},
 {name:'conversion node bound',text:'\\*'.repeat(6000),a:2,b:2,reason:'node-budget'},
 {name:'malicious snapshot',text:'X',a:2,b:2,malicious:true,reason:'document-not-plain-paragraphs'},
 {name:'mixed HTML',text:'X',formats:['text/plain','text/html'],a:0,b:0,reason:'unsupported-clipboard-formats'},
 {name:'file mixed',text:'X',fileCount:1,a:0,b:0,reason:'unsupported-clipboard-formats'},
 {name:'NUL',text:'a\0b',a:0,b:0,reason:'nul-character'},
 {name:'raw HTML',text:'<script>alert(1)</script>',a:0,b:0,reason:'raw-html-unproven'},
 {name:'paragraph fraction',text:'X',a:0,b:0,paragraph:0.5,reason:'invalid-paragraph-index'},
 {name:'plain middle',text:'中文😀',a:2,b:2}, {name:'replace forward',text:'新值',a:1,b:4},
 {name:'replace backward',text:'新值',a:4,b:1}, {name:'start',text:'开头',a:0,b:0}, {name:'end',text:'尾部',a:6,b:6},
 {name:'bold Markdown',text:'**加粗**',a:2,b:2}, {name:'emphasis Markdown',text:'*强调*',a:1,b:4},
 {name:'selected URL',text:'https://example.com/a?q=1&b=2',a:1,b:4},
 {name:'invalid URL',reason:'autolink-unproven',text:'https://',a:1,b:4}, {name:'unselected URL',reason:'autolink-unproven',text:'https://example.com',a:2,b:2},
 {name:'trim spaces',text:'  中文  ',a:2,b:2}, {name:'CRLF inline',text:'甲\r\n乙',a:2,b:2},
 {name:'whitespace selected',text:' \t\r\n ',a:1,b:4}, {name:'empty selected',text:'',a:1,b:4},
 {name:'combining text',text:'e\u0301',a:1,b:4}, {name:'escaped Markdown',text:'\\*literal\\*',a:2,b:2},
 {name:'multi paragraph',reason:'not-single-paragraph-input',text:'one\n\ntwo',a:2,b:2}, {name:'code',reason:'unsupported-inline-markup',text:'`code`',a:2,b:2},
 {name:'list',reason:'not-single-paragraph-input',text:'- item',a:2,b:2}, {name:'heading',reason:'not-single-paragraph-input',text:'# title',a:2,b:2},
 {name:'image',reason:'autolink-unproven',text:'![x](https://example.com/a.png)',a:2,b:2},
 {name:'formatted target',reason:'document-not-plain-paragraphs',base:'ab**cd**ef\n',text:'X',a:0,b:0,unsupported:true},
 {name:'selection overflow',reason:'selection-out-of-range',text:'X',a:0,b:99,unsupported:true},
 {name:'split surrogate',reason:'invalid-unicode',base:'a😀b\n',text:'X',a:2,b:2,unsupported:true},
 {name:'input bound',reason:'conversion-input-budget',text:'x'.repeat(limits.input+1),a:0,b:0,unsupported:true}
];
(async () => {
 let app;
 try {
  app = await electron.launch({args:[root],env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});
  const page = await app.firstWindow();
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  await page.waitForFunction(() => window.appReady);
  await page.evaluate(() => toggleSource(false));
  report.stableOptions = await page.evaluate(() => mdEditor.vditor.options.preview.markdown);
  report.sources = {};
  const hash = value => require('node:crypto').createHash('sha256').update(value).digest('hex');
  for (const file of ['src/ui/vendor/vditor/dist/index.min.js','src/ui/vendor/vditor/dist/js/lute/lute.min.js','prototypes/webview2/ir-paste-candidate.js','prototypes/webview2/ir-paste-candidate-test.js']) report.sources[file] = hash(fs.readFileSync(path.join(root,file))); 
  await page.route('https://**/*', route => {report.networkAttempts.push(route.request().url());return route.abort();});
  await page.route('http://**/*', route => {report.networkAttempts.push(route.request().url());return route.abort();});
  await page.evaluate(fs.readFileSync(path.join(__dirname,'ir-paste-candidate.js'),'utf8'));
  for (const fixture of cases) {
   const result = await page.evaluate(async f => {
    mdEditor.setValue(f.base || 'abcdef\n');
    await new Promise(r=>setTimeout(r,100));
    const ir=mdEditor.vditor.ir.element, p=ir.children[Number.isInteger(f.paragraph) ? f.paragraph : 0];
    const original=mdEditor.getValue();
    if (!f.unsupported) { ir.focus();getSelection().setBaseAndExtent(p.firstChild,f.a,p.firstChild,f.b); }
    const selection=getSelection(), beforeSelection={anchor:selection.anchorNode,anchorOffset:selection.anchorOffset,focus:selection.focusNode,focusOffset:selection.focusOffset};
    const beforeHTML=ir.innerHTML;
    const snapshot={formats:f.formats || ['text/plain'],fileCount:f.fileCount || 0,ir:beforeHTML,markdown:original,paragraph:f.paragraph || 0,selection:{anchor:f.a,focus:f.b},activeId:'a',expectedTabIds:['a','unvisited'],tabs:[{id:'a',markdown:original},{id:'unvisited',markdown:'未访问😀\n'}]};
    if (f.sessionBoundary !== undefined) {
      snapshot.expectedTabIds.push('third');
      snapshot.tabs[1].markdown='x'.repeat(12*1024*1024);
      snapshot.tabs.push({id:'third',markdown:'x'.repeat(12*1024*1024-17+f.sessionBoundary)});
    }
    if (f.malicious) snapshot.ir='<p data-block="0" onclick="alert(1)">abcdef</p><script>alert(1)</script>';
    const snapshotJSON=JSON.stringify(snapshot);
    let sharedSetterCalls=0;const oldSetter=mdEditor.vditor.lute.SetJSRenderers;
    mdEditor.vditor.lute.SetJSRenderers=function(...args){sharedSetterCalls++;return oldSetter.apply(this,args);};
    const candidate=MdDocIRPasteCandidate.prepare(snapshot,f.text,Lute,document);
    mdEditor.vditor.lute.SetJSRenderers=oldSetter;
    const unchanged=sharedSetterCalls===0 && JSON.stringify(snapshot)===snapshotJSON && ir.innerHTML===beforeHTML && mdEditor.getValue()===original && selection.anchorNode===beforeSelection.anchor && selection.anchorOffset===beforeSelection.anchorOffset && selection.focusNode===beforeSelection.focus && selection.focusOffset===beforeSelection.focusOffset;
    if (candidate.status!=='prepared') return {status:candidate.status,reason:candidate.reason,unchanged};
    const spins=[];const oldSpin=mdEditor.vditor.lute.SpinVditorIRDOM;mdEditor.vditor.lute.SpinVditorIRDOM=function(html){spins.push(html);return oldSpin.call(this,html);};
    const transfer=new DataTransfer();transfer.setData('text/plain',f.text);
    ir.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
    await new Promise(r=>setTimeout(r,300));
    mdEditor.vditor.lute.SpinVditorIRDOM=oldSpin; const stable=mdEditor.getValue();
    // Compare the caret by the Markdown of both sides of an independently captured stable Range.
    function caretContext(root,node,offset) {const range=document.createRange();range.selectNodeContents(root);range.setEnd(node,offset);const left=document.createElement('div');left.append(range.cloneContents());range.selectNodeContents(root);range.setStart(node,offset);const right=document.createElement('div');right.append(range.cloneContents());return [left.textContent,right.textContent];}
    ir.normalize();
    const stableCaret=caretContext(ir,getSelection().focusNode,getSelection().focusOffset);
    const stablePath=[];let stableNode=getSelection().focusNode;while(stableNode!==ir.children[f.paragraph || 0]){stablePath.unshift(Array.prototype.indexOf.call(stableNode.parentNode.childNodes,stableNode));stableNode=stableNode.parentNode;}
    const exactCaret=JSON.stringify(stablePath)===JSON.stringify(candidate.caret.nodePath) && getSelection().focusOffset===candidate.caret.offset;
    const d=document.implementation.createHTMLDocument(''),probe=d.createElement('div');probe.innerHTML=candidate.ir;
    let target=probe.children[candidate.caret.paragraph];const indices=candidate.caret.nodePath;const offset=candidate.caret.offset;for(const i of indices)target=target.childNodes[i];
    const range=d.createRange();range.selectNodeContents(probe);range.setEnd(target,offset);const left=range.cloneContents().textContent;range.selectNodeContents(probe);range.setStart(target,offset);const right=range.cloneContents().textContent;
    return {status:'prepared',unchanged,spins,candidateSpin:candidate.spinInput,equal:stable===candidate.markdown,stable,candidate:candidate.markdown,exactCaret,caretEqual:JSON.stringify(stableCaret)===JSON.stringify([left,right]),stableCaret,candidateCaret:[left,right],documentBytes:candidate.documentBytes,sessionBytes:candidate.sessionBytes};
   }, fixture);
   if(!result.unchanged || (result.status==='prepared'&&(!result.equal||!result.caretEqual||!result.exactCaret)) || (fixture.reason ? result.status!=='unsupported'||result.reason!==fixture.reason : result.status!=='prepared')) report.failed.push({name:fixture.name,...result});
   else if(result.status==='prepared') report.supported.push({name:fixture.name,...result});
   else report.unsupported.push({name:fixture.name,...result});
   console.log(fixture.name, JSON.stringify(result));
  }
 } catch(e) {report.failed.push({error:String(e),stack:e.stack});console.error(e);}
 finally {if(report.networkAttempts.length) report.failed.push({reason:'unexpected-network'}); if(app) { await app.evaluate(({app})=>app.exit(0)).catch(()=>{}); await app.close().catch(()=>{}); }fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT',out);}
 if(report.failed.length) process.exitCode=1;
})();
