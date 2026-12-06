'use strict';
// Isolated fresh-process measurements; never represents OS cold-cache startup.
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '..');
const arg = key => process.argv.find(value => value.startsWith(key + '='))?.slice(key.length + 1);
const label = (arg('--label') || 'current').replace(/[^a-z0-9_-]/gi, '_');
const sizes = (arg('--sizes') || '32,100').split(',').map(Number);
const samples = Number(arg('--samples') || 3);
if (!sizes.length || sizes.some(n => !Number.isInteger(n) || n < 1 || n > 2048) || !Number.isInteger(samples) || samples < 1 || samples > 10) throw Error('Invalid sizes/samples');
const out = path.join(root, 'test-output', `rich-performance-${label}-${Date.now()}`);
fs.mkdirSync(out, { recursive: true });
const snapshot = path.join(out, 'snapshot');
fs.mkdirSync(snapshot); fs.cpSync(path.join(process.env.MDDOC_PERF_APP || root, 'src'), path.join(snapshot, 'src'), { recursive: true });
fs.copyFileSync(path.join(process.env.MDDOC_PERF_APP || root, 'package.json'), path.join(snapshot, 'package.json'));
function hash(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
const report = { label, timestamp: new Date().toISOString(), platform: process.platform, cpu: os.cpus()[0].model,
  electronVersion: require('electron/package.json').version,
  luteSha256: hash(path.join(snapshot, 'src/ui/vendor/vditor/dist/js/lute/lute.min.js')), rendererSha256: hash(path.join(snapshot, 'src/ui/renderer.js')), lineStatusSha256: hash(path.join(snapshot, 'src/ui/line-status.js')),
  methodology: 'Frozen source; generated ASCII Markdown with headings, links, bold, inline code, lists, quotes, tables and fenced JS (no network/images). Fresh hidden Electron and isolated profile per sample, OS cache uncontrolled, no forced GC. appReady is not settled paint. First find starts immediately after instrumentation following appReady, waits for count and correct source selection plus forced layout and next task. Metrics contain instrumentation overhead. CDP layout metrics are cumulative differences; idle scroll includes 120ms waiting. 30s per stage, no arbitrary walltime CI gate. If layoutPolicy.active is true, offscreen block geometry is intentionally deferred: richReturnMs is usable viewport plus complete DOM, not eager layout of every offscreen block. Optional after-navigation explicitly focuses the root and sets its caret before timing; it includes 150ms settlement, two animation frames, metadata inspection and any layout fallback. Compare navigation timings only when covered=true and logical endpoints agree.', cases: [] };
report.sourceSha256 = Object.fromEntries(['main.js', 'preload.js', 'ui/renderer.js', 'ui/line-status.js', 'ui/table-layout.js', 'ui/document-history.js', 'ui/serialization-cache.js', 'ui/viewport-layout.js', 'ui/style.css', 'ui/index.html', 'ui/vendor/vditor/dist/index.min.js'].filter(file => fs.existsSync(path.join(snapshot, 'src', file))).map(file => [file, hash(path.join(snapshot, 'src', file))]));
if (process.env.MDDOC_EXECUTABLE) { report.executable=process.env.MDDOC_EXECUTABLE; report.packagedAsarSha256=hash(path.join(path.dirname(process.env.MDDOC_EXECUTABLE),'resources','app.asar')); }
const save = () => fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
function fixture(kib) {
  let text = '# Rich performance fixture\n\n', i = 0;
  while (Buffer.byteLength(text) < kib * 1024) text += `## Section ${i++}\n\n` +
    'Stable benchmarkneedle text with **bold**, `code` and [local anchor](#section). '.repeat(7) +
    '\n\n> A quoted paragraph.\n\n- First item\n- Second item\n\n| Name | Value |\n| --- | --- |\n| Alpha | Stable |\n\n```js\nconst answer = 42;\n```\n\n';
  return text;
}
async function bounded(promise, stage) { let timer; try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error(stage + ' exceeded 30000ms')), 30000); })]); } finally { clearTimeout(timer); } }
function metricsDelta(before, after) { const old = Object.fromEntries(before.metrics.map(m => [m.name, m.value])); return Object.fromEntries(after.metrics.filter(m => /^(LayoutCount|LayoutDuration|RecalcStyleCount|RecalcStyleDuration|TaskDuration|ScriptDuration|JSHeapUsedSize|Nodes)$/.test(m.name)).map(m => [m.name, /^(JSHeapUsedSize|Nodes)$/.test(m.name) ? m.value : m.value - (old[m.name] || 0)])); }
async function instrumentation(page) {
  await page.evaluate(() => {
    window.__perf = { calls: {}, longTasks: [] };
    for (const [target, names] of [[mdEditor, ['getValue', 'setValue']], [mdEditor.vditor.lute, ['VditorIRDOM2Md', 'Md2VditorIRDOM']]]) for (const name of names) {
      const original = target[name]; target[name] = function (...args) { const t = performance.now(); try { return original.apply(this, args); } finally { const s = __perf.calls[name] ||= { count: 0, ms: 0 }; s.count++; s.ms += performance.now() - t; } };
    }
    new PerformanceObserver(list => __perf.longTasks.push(...list.getEntries().map(e => ({ start: e.startTime, ms: e.duration })))).observe({ type: 'longtask', buffered: false });
  });
}
async function snapshotCalls(page) { return page.evaluate(() => ({...structuredClone(__perf),serializationCache:typeof serializationCache==='undefined'?null:serializationCache?.stats})); }
(async () => {
  save(); console.log('OUTPUT', out);
  for (const kib of sizes) for (let sample = 1; sample <= samples; sample++) {
    const text = fixture(kib), file = path.join(out, `${kib}-${sample}.md`); fs.writeFileSync(file, text);
    const row = { kib, sample, bytes: Buffer.byteLength(text), characters: text.length, fixtureSha256: hash(file), errors: [] }; report.cases.push(row); save();
    let app;
    try {
      const start = performance.now();
      app = await electron.launch({ ...(process.env.MDDOC_EXECUTABLE ? {executablePath:process.env.MDDOC_EXECUTABLE,args:[file]} : {args:[snapshot,file]}), env: { ...process.env, MDDOC_TEST_DATA: path.join(out, `${kib}-${sample}-data`), MDDOC_TEST_HIDDEN: '1' }, timeout: 30000 });
      const page = await bounded(app.firstWindow(), 'first window'); page.on('pageerror', e => row.errors.push(e.message));
      await bounded(app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false)), 'unthrottle');
      await bounded(page.waitForFunction(() => window.appReady, {}, { polling: 25, timeout: 30000 }), 'appReady');
      row.openReadyMs = performance.now() - start;
      row.initialMode = await page.evaluate(() => document.querySelector('#source').hidden ? 'rich' : 'source');
      const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable');
      await instrumentation(page);
      row.initialDOM = await page.evaluate(() => ({ nodes: document.querySelectorAll('*').length, richNodes: mdEditor.vditor.ir.element.querySelectorAll('*').length, sourceMirrorNodes: document.querySelector('#line-status-mirror').childElementCount }));
      const before = await cdp.send('Performance.getMetrics');
      const findDispatch = performance.now();
      row.find = await bounded(page.evaluate(async () => {
        const t = performance.now(), tick = () => new Promise(r => setTimeout(r, 0));
        await command('find');
        const input = document.querySelector('#document-search-query'), source = document.querySelector('#source');
        input.value = 'benchmarkneedle'; input.dispatchEvent(new Event('input', { bubbles: true }));
        while (source.hidden || source.value.slice(source.selectionStart, source.selectionEnd) !== 'benchmarkneedle') { if (performance.now() - t > 28000) throw Error('Find did not select source match'); await tick(); }
        const selectedMs = performance.now() - t;
        source.getBoundingClientRect(); await tick();
        return { selectedMs, nextTaskMs: performance.now() - t, count: document.querySelector('#document-search-count').textContent, selection: [source.selectionStart, source.selectionEnd] };
      }), 'first find selected/layout/next-task');
      row.find.roundTripMs = performance.now() - findDispatch;
      row.find.cost = await snapshotCalls(page); row.find.cdp = metricsDelta(before, await cdp.send('Performance.getMetrics'));
      await page.evaluate(() => { search.close(); __perf.calls = {}; __perf.longTasks = []; });
      const richBefore = await cdp.send('Performance.getMetrics');
      row.richReturnMs = await bounded(page.evaluate(async () => { const t = performance.now(); await toggleSource(false); mdEditor.vditor.ir.element.getBoundingClientRect(); await new Promise(r => setTimeout(r, 0)); return performance.now() - t; }), 'rich return');
      row.richReturnCost = await snapshotCalls(page); row.richReturnCdp = metricsDelta(richBefore, await cdp.send('Performance.getMetrics'));
      row.layoutPolicy = await page.evaluate(() => typeof viewportLayout==='undefined'?{active:false}:{eligible:viewportLayout.enabled,suspended:viewportLayout.suspended,threshold:viewportLayout.threshold,active:mdEditor.vditor.ir.element.classList.contains('mddoc-viewport-layout')});
      await page.waitForTimeout(400);
      await page.evaluate(() => { __perf.calls = {}; __perf.longTasks = []; });
      row.cleanScroll = await bounded(page.evaluate(async () => {
        const root = mdEditor.vditor.ir.element, t = performance.now(); root.scrollTop = 150; root.dispatchEvent(new Event('scroll')); await new Promise(r => setTimeout(r, 120));
        return { nextTaskMs: performance.now() - t, cost: structuredClone(__perf), sourceMirrorNodes: document.querySelector('#line-status-mirror').childElementCount };
      }), 'clean scroll');
      if (process.argv.includes('--resources')) {
        const metrics = () => app.evaluate(({app}) => { const processes=app.getAppMetrics().map(p=>({pid:p.pid,type:p.type,cpu:p.cpu,memory:p.memory})); return {processes,workingSetKB:processes.reduce((n,p)=>n+(p.memory?.workingSetSize||0),0),privateBytesKB:processes.reduce((n,p)=>n+(p.memory?.privateBytes||0),0),cpuPercent:processes.reduce((n,p)=>n+(p.cpu?.percentCPUUsage||0),0)}; });
        row.richSettled = await metrics(); await page.waitForTimeout(1000); row.richIdle = await metrics();
      }
      row.renderingState = await page.evaluate(() => ({codeBlocks:mdEditor.vditor.ir.element.querySelectorAll('.vditor-ir__preview code').length,highlightedCode:mdEditor.vditor.ir.element.querySelectorAll('.vditor-ir__preview code .hljs-keyword').length,elements:mdEditor.vditor.ir.element.querySelectorAll('*').length,loadedScriptIds:Array.from(document.scripts).filter(s=>s.id).map(s=>s.id)}));
      if (!(row.renderingState.codeBlocks > 0 && row.renderingState.codeBlocks === row.renderingState.highlightedCode)) throw new Error('Fixed JavaScript fixture must retain all syntax highlighting');
      if(process.argv.includes('--after-navigation')){
        const navigationState=()=>{const root=mdEditor.vditor.ir.element,s=getSelection(),inside=!!(s.rangeCount&&root.contains(s.anchorNode)&&root.contains(s.focusNode));const path=node=>{const a=[];while(node&&node!==root){a.unshift([...node.parentNode.childNodes].indexOf(node));node=node.parentNode;}return a;};let caret=null,topIndex=null;if(inside){const r=document.createRange();r.setStart(s.focusNode,s.focusOffset);r.collapse(true);const c=r.getBoundingClientRect(),box=root.getBoundingClientRect();caret={top:c.top,bottom:c.bottom,height:c.height,rootTop:box.top,rootBottom:box.bottom,visible:c.height>0&&c.bottom>box.top&&c.top<box.bottom};let n=s.focusNode.nodeType===1?s.focusNode:s.focusNode.parentElement;if(n===root)topIndex=s.focusOffset===root.childNodes.length?root.children.length-1:null;else{while(n&&n.parentElement!==root)n=n.parentElement;topIndex=[...root.children].indexOf(n);}}return {activeElement:document.activeElement?.id||document.activeElement?.className,activeRoot:document.activeElement===root,selectionInside:inside,collapsed:s.isCollapsed,anchor:inside?{path:path(s.anchorNode),offset:s.anchorOffset}:null,focus:inside?{path:path(s.focusNode),offset:s.focusOffset}:null,focusTopLevelIndex:topIndex,topLevelCount:root.children.length,caret,scrollTop:root.scrollTop,scrollHeight:root.scrollHeight,layoutActive:root.classList.contains('mddoc-viewport-layout')};};
        await page.evaluate(()=>{const root=mdEditor.vditor.ir.element,p=root.querySelector('p')||root.firstElementChild,range=document.createRange(),walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);let text;while(text=walker.nextNode())if(text.data.replace(/\u200b/g,'').length)break;if(!text)throw Error('Navigation fixture has no visible text start');let offset=0;while(text.data[offset]==='\u200b')offset++;root.focus({preventScroll:true});range.setStart(text,offset);range.collapse(true);getSelection().removeAllRanges();getSelection().addRange(range);root.scrollTop=0;});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        const navigationBefore=await page.evaluate(navigationState);if(!navigationBefore.activeRoot||!navigationBefore.selectionInside||!navigationBefore.caret?.visible)throw Error('Navigation not covered: focused visible text caret precondition failed');
        const navMetrics=await cdp.send('Performance.getMetrics'),t=performance.now();await page.keyboard.press('Control+End');const dispatchMs=performance.now()-t;await page.waitForTimeout(150);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));const navigationAfter=await page.evaluate(navigationState),withSettlementMs=performance.now()-t;
        const covered=navigationAfter.activeRoot&&navigationAfter.selectionInside&&navigationAfter.collapsed&&navigationAfter.focusTopLevelIndex===navigationAfter.topLevelCount-1&&navigationAfter.caret?.visible;
        row.keyboardNavigation={dispatchMs,withSettlementMs,settlementMs:150,additionalAnimationFrames:2,before:navigationBefore,after:navigationAfter,covered,coverageFailure:covered?null:'Focused native Ctrl+End did not produce a visible caret in the final top-level block; timing is not equivalent navigation evidence',cdp:metricsDelta(navMetrics,await cdp.send('Performance.getMetrics')),resources:await app.evaluate(({app})=>{const p=app.getAppMetrics();return {workingSetKB:p.reduce((n,x)=>n+(x.memory?.workingSetSize||0),0),privateBytesKB:p.reduce((n,x)=>n+(x.memory?.privateBytes||0),0)}}),layout:{active:navigationAfter.layoutActive,scrollTop:navigationAfter.scrollTop}};if(!covered)throw Error(row.keyboardNavigation.coverageFailure);
      }
      // First native editing transaction in rich mode, after the mode round-trip.
      // Separate from fresh-process first-find; does not pretend to be human typing.
      row.richEdit = await bounded(page.evaluate(async () => {
        const root = mdEditor.vditor.ir.element, paragraph = root.querySelector('p'), range = document.createRange();
        root.focus(); range.selectNodeContents(paragraph); range.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(range);
        const start = performance.now();
        const applied = document.execCommand('insertText', false, 'X');
        const inputMs = performance.now() - start;
        await flush(); root.getBoundingClientRect(); await new Promise(r => setTimeout(r, 0));
        return { applied, inputMs, flushedNextTaskMs: performance.now() - start, dirty: documentState.dirty };
      }), 'first rich edit/flush/next-task');
      if (!row.richEdit.applied || !row.richEdit.dirty) throw Error('Rich edit was not applied/persisted as dirty');
      row.richEditCost = await snapshotCalls(page);
      row.richToSourceMs = await bounded(page.evaluate(async () => { const t = performance.now(); await toggleSource(true); document.querySelector('#source').getBoundingClientRect(); await new Promise(r => setTimeout(r, 0)); return performance.now() - t; }), 'edited rich to source');
      if (process.argv.includes('--changelog')) {
        row.changelog = await bounded(page.evaluate(async () => { const t = performance.now(); await command('help-changelog'); const result = { openMs: performance.now() - t, releaseCount: document.querySelectorAll('.mddoc-release').length }; help.close(); return result; }), 'first changelog open');
        if (!row.changelog.releaseCount) throw Error('Changelog did not render release sections');
      }
      if (row.errors.length) throw Error('Renderer errors: ' + row.errors.join('; '));
      row.runtime = await bounded(app.evaluate(({app}) => ({version:app.getVersion(),isPackaged:app.isPackaged})), 'runtime identity');
      row.completed = true;
    } catch (error) { row.failure = error.message; process.exitCode = 1; }
    finally {
      save(); console.log(JSON.stringify(row));
      if (app) { try { await bounded(app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())), 'destroy test windows'); await bounded(app.close(), 'close test app'); } catch { app.process().kill(); } }
    }
  }
  console.log('REPORT', path.join(out, 'report.json'));
})().catch(error => { console.error(error); process.exitCode = 1; save(); });
