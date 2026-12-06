'use strict';
// Deterministic work/DOM budgets. Wall-clock timeouts detect hangs, not speed.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), out = path.join(root, 'test-output', 'performance-budget-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const rows = [];
function fixture(bytes) { let text = '# Budget fixture\n\n```js\nconst example = 42;\n```\n\n', i = 0; while (text.length < bytes) text += `## Section ${i++}\n\n` + 'Stable **bold** and `inline code` with benchmarkneedle. '.repeat(12) + '\n\n- One item\n- Another item\n\n'; return text; }
let app, page;
const settle = () => page.waitForTimeout(160);
function pass(name, result) { rows.push({ name, ...result }); console.log('PASS', name, JSON.stringify(result)); }
(async () => {
  const original = fixture(32 * 1024), file = path.join(out, 'fixture.md'); fs.writeFileSync(file, original);
  app = await electron.launch({ ...(process.env.MDDOC_EXECUTABLE ? {executablePath:process.env.MDDOC_EXECUTABLE,args:[file]} : {args:[root,file]}), env: { ...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1' }, timeout: 30000 });
  console.log('TARGET',JSON.stringify(await app.evaluate(({app})=>({version:app.getVersion(),packaged:app.isPackaged}))));
  page = await app.firstWindow(); page.setDefaultTimeout(30000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  await page.waitForFunction(() => window.appReady); await page.waitForTimeout(500);
  const exactReuse=await page.evaluate(()=>{const a=mdEditor.getValue(),before=serializationCache.stats,b=mdEditor.getValue(),after=serializationCache.stats;return {equal:a===b,hitDelta:after.hits-before.hits,missDelta:after.misses-before.misses,characters:after.cachedCharacters,limit:after.maxCharacters};});
  assert(exactReuse.equal);assert.equal(exactReuse.hitDelta,1);assert.equal(exactReuse.missDelta,0);assert(exactReuse.characters<=exactReuse.limit);pass('Exact unchanged rich HTML reuses one bounded serialization',exactReuse);
  await page.evaluate(() => { window.__wholeDocumentReads = 0; const getValue = mdEditor.getValue.bind(mdEditor); mdEditor.getValue = () => { __wholeDocumentReads++; return getValue(); }; });
  // Prime any one-time pending render, then prove scroll/resize only reuse data.
  await page.evaluate(() => lineStatus.schedule()); await settle();
  const scroll = await page.evaluate(async () => {
    __wholeDocumentReads = 0;
    for (let i = 0; i < 3; i++) { mdEditor.vditor.ir.element.scrollTop += 100; lineStatus.schedule(); await new Promise(r => setTimeout(r, 100)); }
    const g = document.querySelector('#line-status-gutter');
    return { reads: __wholeDocumentReads, changed: Number(g.dataset.changed), richNodes: mdEditor.vditor.ir.element.querySelectorAll('*').length };
  });
  assert.equal(scroll.reads, 0, 'Unchanged scroll must not serialize the whole rich document'); assert.equal(scroll.changed, 0);
  pass('Warm clean rich scroll performs zero full-document reads', scroll);
  const lock = await page.evaluate(async () => {
    __wholeDocumentReads = 0; const root = mdEditor.vditor.ir.element;
    root.setAttribute('contenteditable', 'false'); await new Promise(r => setTimeout(r, 100));
    root.setAttribute('contenteditable', 'true'); await new Promise(r => setTimeout(r, 100));
    return { reads: __wholeDocumentReads };
  });
  assert.equal(lock.reads, 0, 'Outer editing locks must not invalidate root.innerHTML');
  pass('Root editing locks preserve the Markdown cache', lock);
  const preview = await page.evaluate(async () => {
    const before = mdEditor.getValue();
    __wholeDocumentReads = 0;
    const code = mdEditor.vditor.ir.element.querySelector('.vditor-ir__preview code');
    if (!code) throw Error('Code preview fixture did not render');
    code.append(document.createTextNode(' /* rendered preview decoration */'));
    await new Promise(r => setTimeout(r, 100));
    const result = { reads: __wholeDocumentReads, changed: Number(document.querySelector('#line-status-gutter').dataset.changed) };
    result.markdownUnchanged = mdEditor.getValue() === before;
    return result;
  });
  assert.equal(preview.reads, 0, 'Preview-only mutations must not serialize Markdown'); assert.equal(preview.changed, 0); assert(preview.markdownUnchanged, 'Vditor must ignore preview decoration in its real Markdown output');
  pass('Async preview decoration preserves the source cache', preview);
  const codeEdit = await page.evaluate(async () => {
    __wholeDocumentReads = 0;
    const code = mdEditor.vditor.ir.element.querySelector('pre.vditor-ir__marker--pre code'), before = code.textContent;
    code.textContent = before.replace('42', '43');
    await new Promise(r => setTimeout(r, 120));
    const result = { reads: __wholeDocumentReads, changed: Number(document.querySelector('#line-status-gutter').dataset.changed) };
    code.textContent = before; await new Promise(r => setTimeout(r, 120));
    return result;
  });
  assert(codeEdit.reads > 0 && codeEdit.changed > 0, 'Source code edits must invalidate and remain marked');
  pass('Real fenced-code source edits invalidate the cache', codeEdit);
  const outerEdit = await page.evaluate(async () => {
    const preview = mdEditor.vditor.ir.element.querySelector('.vditor-ir__preview'), parent = preview.parentElement, next = preview.nextSibling;
    __wholeDocumentReads = 0; preview.remove(); await new Promise(r => setTimeout(r, 120));
    const reads = __wholeDocumentReads; parent.insertBefore(preview, next); await new Promise(r => setTimeout(r, 120));
    return { reads };
  });
  assert(outerEdit.reads > 0, 'Outer preview removal must still invalidate the document cache');
  pass('Outer DOM replacement is not hidden by the preview filter', outerEdit);
  await page.evaluate(() => toggleSource(true)); await settle();
  const sourceClean = await page.evaluate(() => ({ nodes: document.querySelector('#line-status-mirror').childElementCount, changed: Number(document.querySelector('#line-status-gutter').dataset.changed) }));
  assert.equal(sourceClean.nodes, 0, 'Clean source needs no line-layout mirror'); assert.equal(sourceClean.changed, 0);
  pass('Clean source allocates zero mirror line nodes', sourceClean);
  const geometry = await page.evaluate(() => {
    const source = document.querySelector('#source'), scroll = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
    const originalOwn = Object.getOwnPropertyDescriptor(source, 'scrollTop'), intoView = Element.prototype.scrollIntoView;
    let scrollReads = 0, tabScrolls = 0;
    Object.defineProperty(source, 'scrollTop', { configurable: true, get() { scrollReads++; return scroll.get.call(this); }, set(value) { scroll.set.call(this, value); } });
    Element.prototype.scrollIntoView = function (...args) { if (this.closest('#document-tabs')) tabScrolls++; return intoView.apply(this, args); };
    try {
      source.setSelectionRange(source.value.length, source.value.length);
      source.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText', data: 'X' }));
      source.setRangeText('X', source.selectionStart, source.selectionEnd, 'end');
      source.dispatchEvent(new Event('input', { bubbles: true }));
      source.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'X' }));
      return { scrollReads, tabScrolls };
    } finally {
      if (originalOwn) Object.defineProperty(source, 'scrollTop', originalOwn); else delete source.scrollTop;
      Element.prototype.scrollIntoView = intoView;
    }
  });
  assert.equal(geometry.scrollReads, 0, 'Typing history capture must not force textarea layout');
  assert.equal(geometry.tabScrolls, 0, 'Dirty-label updates must not scroll the unchanged active tab');
  pass('Source beforeinput/input/keyup performs no synchronous scroll geometry', geometry);
  await page.locator('#source').fill(original.replace('Stable', 'Changed')); await page.waitForTimeout(400);
  assert(Number(await page.locator('#line-status-gutter').getAttribute('data-changed')) > 0, 'Changed source still renders markers');
  await page.locator('#source').fill(original); await page.waitForTimeout(400);
  assert.equal(await page.locator('#line-status-mirror > *').count(), 0, 'Reverted source releases obsolete mirror DOM');
  pass('Source edits remain marked and revert releases mirror', {});
  await page.evaluate(() => toggleSource(false)); await page.waitForTimeout(400);
  const mutated = await page.evaluate(async () => {
    __wholeDocumentReads = 0;
    mdEditor.vditor.ir.element.querySelector('p').append(document.createTextNode(' changed'));
    lineStatus.schedule(); await new Promise(r => setTimeout(r, 160));
    return { reads: __wholeDocumentReads, changed: Number(document.querySelector('#line-status-gutter').dataset.changed) };
  });
  assert(mutated.reads > 0, 'A DOM mutation must invalidate text cache'); assert(mutated.changed > 0, 'Changed rich content must still be marked');
  pass('Rich DOM mutation invalidates cache and preserves markers', mutated);
  // Fixed locked-dependency fixture: DOM growth must remain proportional, not
  // create a second full rich tree or multiply line/block data quadratically.
  const larger = fixture(100 * 1024);
  const largerFile = path.join(out, 'larger.md'); fs.writeFileSync(largerFile, larger);
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, largerFile);
  await page.evaluate(() => command('open')); await settle();
  const nodes100 = await page.evaluate(() => mdEditor.vditor.ir.element.querySelectorAll('*').length);
  const domLimit = Math.ceil(scroll.richNodes * larger.length / original.length * 1.15 + 100);
  assert(nodes100 > scroll.richNodes * 2, 'Larger file must actually load before checking growth');
  assert(nodes100 <= domLimit, `${nodes100} nodes exceeded proportional budget ${domLimit}`);
  pass('Rich DOM node growth stays within linear fixture budget', { nodes32: scroll.richNodes, nodes100, domLimit });
  const largeFile = path.join(out, 'large.md'); fs.writeFileSync(largeFile, fixture(1024 * 1024));
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, largeFile);
  await page.evaluate(() => command('open')); await settle();
  const large = await page.evaluate(() => ({ source: !document.querySelector('#source').hidden, richNodes: mdEditor.vditor.ir.element.querySelectorAll('*').length, mirrorNodes: document.querySelector('#line-status-mirror').childElementCount }));
  assert.equal(large.source, true); assert(large.richNodes < 10, 'Default large-file open must not materialize a full rich tree'); assert.equal(large.mirrorNodes, 0);
  pass('1MiB source-first load retains no full rich or mirror DOM', large);
  assert.deepEqual(errors, []);
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ timestamp: new Date().toISOString(), passed: !process.exitCode, checks: rows }, null, 2));
  console.log('REPORT', path.join(out, 'report.json'));
  if (app) { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {}); await app.close(); }
});
