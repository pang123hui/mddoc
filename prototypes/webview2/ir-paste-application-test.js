'use strict';
// Owned hidden Electron + owned console core, synthetic text only. Never OS clipboard.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {_electron: electron} = require('playwright');
const {WireClient, FaultTransport} = require('../webview2-paste-wire-tests/wire-client');
const root = path.resolve(__dirname, '../..');
const out = path.join(root, 'test-output', 'ir-paste-application-' + Date.now());
const dotnet = process.argv[2] || path.join(root, 'test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe');
const dll = process.argv[3] || path.join(root, 'test-output/webview2-paste-wire-tests/bin/Release/net8.0/PasteWire.Tests.dll');
fs.mkdirSync(out, {recursive:true});
const report = {recorded:new Date().toISOString(), passed:[], failed:[], networkAttempts:[], pageErrors:[], limitations:[
  'Test-only Playwright binding links real C# core and coordinator to the real editor. No product listeners/IPC changed.',
  'Synthetic ClipboardEvent oracle is not system clipboard, native keyboard or WebView2 acceptance.',
  'App historyStep flushes the Electron host, not the independent C# core. Cross-host history/reconciliation is not implemented.',
  'No distributed atomicity, authentication, durable recovery, visual/viewport, time or memory guarantee.'
]};
for (const file of ['src/ui/vendor/vditor/dist/index.min.js','src/ui/vendor/vditor/dist/js/lute/lute.min.js',
  'src/ui/renderer.js','src/ui/document-history.js','prototypes/webview2/ir-paste-candidate.js',
  'prototypes/webview2/ir-paste-application.js','prototypes/webview2/ir-paste-application-test.js',
  'prototypes/webview2/paste-transaction-coordinator.js','prototypes/webview2/PasteTransactionCore.cs']) {
  (report.sources ||= {})[file] = crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');
}
report.assembly = crypto.createHash('sha256').update(fs.readFileSync(dll)).digest('hex');
let app, page, host, faults, fixtureSequence=0;
async function test(name, body) {
  try { const evidence = await body(); report.passed.push({name,evidence}); console.log('PASS', name); }
  catch(error) { report.failed.push({name,error:String(error),stack:error.stack}); console.error('FAIL',name,error); }
}
async function setup(fixture) {
  const file=path.join(out,'fixture-'+(++fixtureSequence)+'.md');
  fs.writeFileSync(file,fixture.base||'abcdef\n');
  await app.evaluate(({dialog},file)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});
    dialog.showMessageBox=async()=>({response:1});
  },file);
  return page.evaluate(async f => {
    clearTimeout(changedTimer); clearTimeout(mdEditor.vditor.ir.processTimeoutId);
    const previous=documentState.id;await command('open');await closeTab(previous);
    await toggleSource(false);
    clearTimeout(changedTimer); clearTimeout(mdEditor.vditor.ir.processTimeoutId);
    const root = mdEditor.vditor.ir.element, p = root.children[f.paragraph || 0];
    root.focus(); getSelection().setBaseAndExtent(p.firstChild,f.a,p.firstChild,f.b);
    session.history.select(captureSelection());
    window.__fixture = {epoch:1,generation:1,ime:false};
    window.__observe = () => {
      const r = mdEditor.vditor.ir.element, s = getSelection();
      const at = node => {const a=[];while(node&&node!==r){a.unshift([...node.parentNode.childNodes].indexOf(node));node=node.parentNode;}return a;};
      return {markdown:mdEditor.getValue(),ir:r.innerHTML,historyText:session.history.text,
        selection:{anchorPath:at(s.anchorNode),anchor:s.anchorOffset,focusPath:at(s.focusNode),focus:s.focusOffset},
        stats:session.history.stats,dirty:documentState.dirty,revision:editRevision};
    };
    window.__makeApplication = () => MdDocIRPasteApplication.create({
      read: () => ({editor:mdEditor,session,documentId:documentState.id,
        documentGeneration:__fixture.generation,epoch:__fixture.epoch,editorId:'owned-editor',revision:editRevision,
        mode:sourceMode?'source':'rich',ime:__fixture.ime,blocked:loading||operation,
        tabs:[{id:documentState.id,markdown:session.history.text},...(__fixture.additionalTabs||[])]}),
      captureHistorySelection:captureSelection,
      historyChange:MdDocHistory.change,
      beforeWrite: () => {clearTimeout(changedTimer);clearTimeout(mdEditor.vditor.ir.processTimeoutId);serializationCache?.invalidate();},
      recordApplied: text => {captureEdit(text,false);editRevision++;status(text);}
    },MdDocIRPasteCandidate,Lute,document);
    return {documentId:documentState.id,...__observe()};
  },fixture);
}
async function prepare(fixture) {
  const before = await setup(fixture);
  const core = await host.request('reset',{DocumentId:before.documentId,Text:before.markdown});
  faults = new FaultTransport(host);
  const prepared = await page.evaluate(({fixture,version}) => {
    __fixture.generation=version.DocumentGeneration;
    window.__application=__makeApplication();
    window.__prepared=__application.prepare(fixture.text,fixture.formats||['text/plain'],fixture.fileCount||0);
    window.__transaction=MdDocPasteCoordinator.create({transport:__pasteWire,capture:__application.capture,apply:__application.apply});
    if (__prepared.status==='prepared') __transaction.start('own',{version,candidate:__prepared.candidate});
    return __prepared;
  },{fixture,version:core.Version});
  if (prepared.status==='prepared') await page.waitForFunction(()=>__transaction.inspect().state==='prepared');
  return {before,core,prepared};
}
async function commit() {
  await page.evaluate(()=>__transaction.commit());
  await page.waitForFunction(()=>['applied','needs-resync','rejected','cancelled'].includes(__transaction.inspect().state));
  return page.evaluate(()=>({transaction:__transaction.inspect(),application:__application.inspect(),view:__observe()}));
}
async function oracle(fixture) {
  await setup(fixture);
  return page.evaluate(async f => {
    const transfer=new DataTransfer(); transfer.setData('text/plain',f.text);
    mdEditor.vditor.ir.element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
    await new Promise(r=>setTimeout(r,350));
    mdEditor.vditor.ir.element.normalize();
    await flush(); return __observe();
  },fixture);
}
(async()=>{
 try {
  host = new WireClient(dotnet,dll);
  app=await electron.launch({args:[root],env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});
  page=await app.firstWindow(); page.on('pageerror',e=>report.pageErrors.push(e.message));
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];if(w.isVisible())throw Error('test-window-not-hidden');w.webContents.setBackgroundThrottling(false);});
  await page.route('https://**/*',route=>{report.networkAttempts.push(route.request().url());return route.abort();});
  await page.route('http://**/*',route=>{report.networkAttempts.push(route.request().url());return route.abort();});
  await page.waitForFunction(()=>window.appReady);
  await page.evaluate(fs.readFileSync(path.join(__dirname,'ir-paste-candidate.js'),'utf8'));
  await page.evaluate(fs.readFileSync(path.join(__dirname,'ir-paste-application.js'),'utf8'));
  await page.evaluate('(()=>{const module={exports:{}};'+fs.readFileSync(path.join(__dirname,'paste-transaction-coordinator.js'),'utf8')+';window.MdDocPasteCoordinator=module.exports;})()');
  await page.exposeFunction('__pasteWire',(kind,payload,id)=>faults.transport(kind,payload,id));
  const cases=[
    {name:'plain middle',a:2,b:2,text:'中文😀'},
    {name:'forward replacement',a:1,b:4,text:'新值'},
    {name:'paragraph start',a:0,b:0,text:'开头'},
    {name:'paragraph end',a:6,b:6,text:'尾部'},
    {name:'bold insertion',a:2,b:2,text:'**加粗**'},
    {name:'selected URL',a:1,b:4,text:'https://example.com/a?q=1&b=2'},
    {name:'middle document paragraph',base:'before\n\nabcdef\n\nafter\n',paragraph:1,a:2,b:2,text:'e\u0301😀'},
    {name:'inline CRLF',a:2,b:2,text:'甲\r\n乙'}
  ];
  for (const fixture of cases) await test(fixture.name+' real apply and one app undo/redo',async()=>{
    const stable=await oracle(fixture), h=await prepare(fixture);
    assert.equal(h.prepared.status,'prepared');
    assert.equal((await host.request('snapshot')).Text,h.before.markdown);
    const applied=await commit();
    assert.equal(applied.transaction.state,'applied'); assert.equal(applied.application.applied,true);
    assert.equal(applied.view.markdown,stable.markdown); assert.deepEqual(applied.view.selection,stable.selection);
    assert.equal(applied.view.historyText,stable.markdown); assert.equal(applied.view.stats.undo,1); assert.equal(applied.view.stats.redo,0);
    assert.equal(applied.view.dirty,true);
    const committed=await host.request('snapshot');assert.equal(committed.Text,stable.markdown);
    assert.equal(committed.PasteApplications,1);assert.equal(committed.RecoveryRevision,1);assert.equal(committed.Dirty,true);
    // Explicit normal app flush, never a fabricated C# history synchronization.
    await page.evaluate(()=>flush()); const electronAfter=await page.evaluate(()=>desktop.bootstrap());
    assert.equal(electronAfter.document.text,stable.markdown);assert.equal(electronAfter.document.dirty,true);
    const undo=await page.evaluate(async()=>{await historyStep('undo');return __observe();});
    assert.equal(undo.markdown,h.before.markdown);assert.deepEqual(undo.selection,h.before.selection);
    assert.equal(undo.stats.undo,0);assert.equal(undo.stats.redo,1);assert.equal(undo.dirty,false);
    const coreAfterUndo=await host.request('snapshot');assert.deepEqual(coreAfterUndo,committed);
    const electronUndo=await page.evaluate(()=>desktop.bootstrap());assert.equal(electronUndo.document.text,h.before.markdown);
    const redo=await page.evaluate(async()=>{await historyStep('redo');return __observe();});
    assert.equal(redo.markdown,stable.markdown);assert.deepEqual(redo.selection,applied.view.selection);
    assert.equal(redo.stats.undo,1);assert.equal(redo.stats.redo,0);
    assert.equal((await host.request('snapshot')).PasteApplications,1);
    const noMoreRedo=await page.evaluate(async()=>{await historyStep('redo');return __observe();});
    assert.deepEqual(noMoreRedo,redo);
    assert.equal(faults.calls.filter(c=>c.kind==='prepare').length,1);assert.equal(faults.calls.filter(c=>c.kind==='commit').length,1);
    return {before:h.before,stable,applied,undo,redo,committed,coreAfterUndo,electronAfter:electronAfter.document,electronUndo:electronUndo.document};
  });
  for(const fixture of [
    {name:'empty start',a:0,b:0,text:'',reason:'no-text-change-history',status:'passThrough'},
    {name:'whitespace selected',a:1,b:4,text:' \t\r\n ',reason:'no-text-change-history',status:'passThrough'},
    {name:'reverse selection',a:4,b:1,text:'新值',reason:'reverse-history-selection-unproven',status:'passThrough'},
    {name:'mixed HTML format',a:2,b:2,text:'X',formats:['text/plain','text/html'],reason:'unsupported-clipboard-formats',status:'passThrough'},
    {name:'code input',a:2,b:2,text:'`code`',reason:'unsupported-inline-markup',status:'passThrough'},
    {name:'NUL input',a:2,b:2,text:'a\0b',reason:'nul-character',status:'rejected'},
    {name:'malformed Unicode',a:2,b:2,text:'\ud800',reason:'invalid-unicode',status:'rejected'}
  ]) await test(fixture.name+' is never owned or mutated',async()=>{
    const h=await prepare(fixture);assert.equal(h.prepared.status,fixture.status);assert.equal(h.prepared.reason,fixture.reason);
    const after=await page.evaluate(()=>__observe());assert.equal(after.markdown,h.before.markdown);assert.deepEqual(after.selection,h.before.selection);
    assert.deepEqual(after.stats,h.before.stats);assert.equal(faults.calls.length,0);
    assert.equal((await host.request('snapshot')).PasteApplications,0);return {decision:h.prepared,before:h.before,after};
  });
  await test('existing production history loses reverse selection direction',async()=>{
    const fixture={a:4,b:1,text:'新值'},before=await setup(fixture);
    const result=await page.evaluate(async f=>{
      const saved=captureSelection(),transfer=new DataTransfer();transfer.setData('text/plain',f.text);
      mdEditor.vditor.ir.element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
      await new Promise(r=>setTimeout(r,350));await flush();await historyStep('undo');return {saved,undo:__observe()};
    },fixture);
    assert.equal(before.selection.anchor,4);assert.equal(before.selection.focus,1);
    assert.equal(result.saved.start,1);assert.equal(result.saved.end,4);
    assert.equal(result.undo.markdown,before.markdown);assert.equal(result.undo.selection.anchor,1);assert.equal(result.undo.selection.focus,4);
    return {before,...result,limitation:'Ordered text range is restored, but reverse anchor/focus direction is lost by current production history.'};
  });
  for(const mode of ['entry','byte']) await test(mode+' history capacity is declined before ownership',async()=>{
    await setup({a:2,b:2,text:'X'});
    const evidence=await page.evaluate(mode=>{
      const base=session.history.text;
      if(mode==='entry'){for(let i=0;i<201;i++)session.history.record('entry '+i+'\n');session.history.record(base);}
      else {session.history.record('x'.repeat(1200000));session.history.record(base);}
      session.history.select(captureSelection());const before=__observe(),application=__makeApplication(),decision=application.prepare('X');
      return {before,decision,after:__observe()};
    },mode);
    assert.equal(evidence.decision.status,'passThrough');assert.equal(evidence.decision.reason,'history-limit-unproven');
    if(mode==='entry')assert.equal(evidence.before.stats.undo,evidence.before.stats.maxEntries);
    else {assert(evidence.before.stats.bytes>evidence.before.stats.maxBytes);assert(evidence.before.stats.undo<evidence.before.stats.maxEntries);}
    assert.deepEqual(evidence.after,evidence.before);return evidence;
  });
  for(const mode of ['document','session']) await test(mode+' budget violation is rejected without fallback',async()=>{
    await setup({a:2,b:2,text:'X'});
    const evidence=await page.evaluate(mode=>{
      __fixture.additionalTabs=mode==='document'?[{id:'large',markdown:'x'.repeat(12*1024*1024+1)}]:
        [{id:'first',markdown:'x'.repeat(12*1024*1024)},{id:'second',markdown:'x'.repeat(12*1024*1024)}];
      const before=__observe(),application=__makeApplication(),decision=application.prepare('X');
      delete __fixture.additionalTabs;return {before,decision,after:__observe()};
    },mode);
    assert.equal(evidence.decision.status,'rejected');assert.equal(evidence.decision.reason,mode==='document'?'existing-document-budget':'session-budget');
    assert.deepEqual(evidence.after,evidence.before);return evidence;
  });
  for(const mutation of ['selection','revision','document','generation','epoch ABA','mode','IME']) await test('stale '+mutation+' cancels before host commit',async()=>{
    const h=await prepare({a:2,b:2,text:'X'});
    await page.evaluate(async kind=>{
      if(kind==='selection'){const p=mdEditor.vditor.ir.element.firstChild;getSelection().setBaseAndExtent(p.firstChild,1,p.firstChild,1);}
      if(kind==='revision')editRevision++;
      if(kind==='document')await command('new');
      if(kind==='generation')__fixture.generation++;
      if(kind==='epoch ABA'){__fixture.epoch+=2;}
      if(kind==='mode')await toggleSource(true);
      if(kind==='IME')__fixture.ime=true;
    },mutation);
    const beforeCommit=await page.evaluate(()=>__application.capture());await page.evaluate(()=>__transaction.commit());
    await page.waitForFunction(()=>__transaction.inspect().state==='cancelled');
    const evidence=await page.evaluate(()=>({transaction:__transaction.inspect(),application:__application.inspect(),view:__application.capture()}));
    assert.equal(evidence.application.attempted,false);assert.deepEqual(evidence.view,beforeCommit);
    assert.equal(faults.calls.filter(c=>c.kind==='commit').length,0);assert.equal((await host.request('snapshot')).Text,h.before.markdown);
    return evidence;
  });
  await test('same-HTML node replacement is rejected at actual apply',async()=>{
    const h=await prepare({a:2,b:2,text:'X'});
    await page.evaluate(()=>{const r=mdEditor.vditor.ir.element;r.innerHTML=r.innerHTML;getSelection().setBaseAndExtent(r.firstChild.firstChild,2,r.firstChild.firstChild,2);});
    const result=await commit();assert.equal(result.transaction.state,'needs-resync');assert.equal(result.application.reason,'stale-application-view');
    assert.equal(result.view.markdown,h.before.markdown);assert.equal(result.view.stats.undo,0);assert.equal((await host.request('snapshot')).PasteApplications,1);return result;
  });
  await test('local typing after host commit is preserved when reply arrives',async()=>{
    await prepare({a:2,b:2,text:'X'});faults.next('commit',{holdReply:true});await page.evaluate(()=>__transaction.commit());
    const deadline=Date.now()+5000;while(!faults.calls.at(-1).received){if(Date.now()>deadline)throw Error('held-reply-timeout');await new Promise(r=>setTimeout(r,5));}
    const call=faults.calls.at(-1);assert.equal(call.actualReply.State,'Committed');
    const local=await page.evaluate(()=>{const r=mdEditor.vditor.ir.element;r.firstChild.firstChild.data='local typing\n';getSelection().setBaseAndExtent(r.firstChild.firstChild,5,r.firstChild.firstChild,5);onInput();return __observe();});
    faults.releaseReply(call);await page.waitForFunction(()=>__transaction.inspect().state==='needs-resync');
    const result=await page.evaluate(()=>({transaction:__transaction.inspect(),application:__application.inspect(),view:__observe()}));
    assert.equal(result.application.attempted,false);assert.deepEqual(result.view,local);
    const core=await host.request('snapshot');assert.equal(core.PasteApplications,1);assert.notEqual(core.Text,local.markdown);return {local,...result,core};
  });
  for(const afterWrite of [false,true]) await test('DOM '+(afterWrite?'post-write':'pre-write')+' failure never rolls back or retries',async()=>{
    const h=await prepare({a:2,b:2,text:'X'});
    await page.evaluate(afterWrite=>{const r=mdEditor.vditor.ir.element,original=r.replaceChildren;window.__restoreReplace=()=>{delete r.replaceChildren;};r.replaceChildren=function(...nodes){if(afterWrite)original.apply(this,nodes);throw Error('injected-dom-failure');};},afterWrite);
    const result=await commit();await page.evaluate(()=>__restoreReplace());
    assert.equal(result.transaction.state,'needs-resync');assert.equal(result.application.phase,'dom-write');assert.equal(result.application.reason,'injected-dom-failure');
    assert.equal(result.view.historyText,h.before.markdown);assert.equal(result.view.stats.undo,0);
    assert.equal(result.view.markdown,afterWrite?h.prepared.result.markdown:h.before.markdown);
    const beforeRetry=await page.evaluate(()=>__observe());
    const retry=await page.evaluate(()=>__application.apply(__prepared.candidate,__prepared.view));assert.equal(retry,false);
    assert.deepEqual(await page.evaluate(()=>__observe()),beforeRetry);assert.equal((await host.request('snapshot')).PasteApplications,1);
    return {...result,afterWrite,limitation:afterWrite?'DOM changed but history did not. Explicit reconciliation required; no automatic flush or rollback.':'Host committed; local DOM unchanged. Explicit reconciliation required.'};
  });
  await test('pending app and Vditor callbacks do not add a second history entry',async()=>{
    const h=await prepare({a:2,b:2,text:'X'});
    await page.evaluate(()=>__transaction.cancel());await page.waitForFunction(()=>__transaction.inspect().state==='cancelled');
    // Real app onInput schedules changedTimer; real setValue schedules Vditor processTimeoutId.
    // Re-prepare after those fixture actions, while both timers still exist.
    await page.evaluate(()=>{mdEditor.setValue(mdEditor.getValue(),true);const r=mdEditor.vditor.ir.element;getSelection().setBaseAndExtent(r.firstChild.firstChild,2,r.firstChild.firstChild,2);onInput();});
    faults=new FaultTransport(host);
    const pending=await page.evaluate(version=>{
      const timers={changed:!!changedTimer,vditor:!!mdEditor.vditor.ir.processTimeoutId};
      __application=__makeApplication();__prepared=__application.prepare('X');
      __transaction=MdDocPasteCoordinator.create({transport:__pasteWire,capture:__application.capture,apply:__application.apply});
      __transaction.start('own',{version,candidate:__prepared.candidate});return timers;
    },h.core.Version);
    await page.waitForFunction(()=>__transaction.inspect().state==='prepared');const result=await commit();assert.equal(result.transaction.state,'applied');
    await page.waitForTimeout(700);await page.evaluate(()=>flush());const settled=await page.evaluate(()=>__observe());
    assert.equal(settled.markdown,h.prepared.result.markdown);assert.equal(settled.stats.undo,1);assert.equal(settled.stats.redo,0);
    const electron=await page.evaluate(()=>desktop.bootstrap());assert.equal(electron.document.text,settled.markdown);
    const core=await host.request('snapshot');assert.equal(core.Text,settled.markdown);assert.equal(core.PasteApplications,1);assert.equal(core.Retention.PreparedCount,0);
    await page.waitForTimeout(650);
    const recovery=JSON.parse(fs.readFileSync(path.join(out,'data','recovery.json'),'utf8'));
    assert.equal(recovery.documents.length,1);assert.equal(recovery.documents[0].text,settled.markdown);
    return {pending,result,settled,core,recovery,limitation:'Timer IDs are reported, not a general scheduler quiescence proof. Adapter clears both before its synchronous write. Recovery is the isolated Electron draft file, not C# durable recovery.'};
  });
 } catch(error) {report.failed.push({name:'runner',error:String(error),stack:error.stack});console.error(error);}
 finally {
  if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{});}
  if(host){try{report.hostExit=await host.close();}catch(error){report.failed.push({name:'host-cleanup',error:String(error)});}report.wireTranscript=host.transcript;}
  if(report.networkAttempts.length||report.pageErrors.length)report.failed.push({name:'unexpected-runtime-effects'});
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT',out);
  if(report.failed.length)process.exitCode=1;
 }
})();
