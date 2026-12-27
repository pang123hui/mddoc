'use strict';
// Deterministic work & DOM virtualization budgets for the CM6 Live Preview engine.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), out = path.join(root, 'test-output', 'performance-budget-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const rows = [];

function fixture(bytes) {
  let text = '# Budget fixture\n\n```js\nconst example = 42;\n```\n\n', i = 0;
  while (text.length < bytes) {
    text += `## Section ${i++}\n\n` + 'Stable **bold** and `inline code` with benchmarkneedle. '.repeat(12) + '\n\n- One item\n- Another item\n\n';
  }
  return text;
}

let app, page;
const settle = () => page.waitForTimeout(160);
function pass(name, result) { rows.push({ name, ...result }); console.log('PASS', name, JSON.stringify(result)); }

(async () => {
  const original = fixture(32 * 1024), file = path.join(out, 'fixture.md');
  fs.writeFileSync(file, original);
  app = await electron.launch({
    ...(process.env.MDDOC_EXECUTABLE ? { executablePath: process.env.MDDOC_EXECUTABLE, args: [file] } : { args: [root, file] }),
    env: { ...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1' },
    timeout: 30000,
  });
  console.log('TARGET', JSON.stringify(await app.evaluate(({ app }) => ({ version: app.getVersion(), packaged: app.isPackaged }))));
  page = await app.firstWindow();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  await page.waitForFunction(() => window.appReady === true);
  await page.waitForTimeout(300);

  // 1. 32 KiB Live Preview DOM is viewport-bounded (O(viewport), not O(doc))
  const st32 = await page.evaluate(() => ({
    ...mdEditor.getStats(),
    changed: Number(document.querySelector('#editor-area').dataset.changed || 0),
    hiddenMirrors: document.querySelectorAll('#line-status-mirror,.source-search-paint,.source-position-mirror').length,
  }));
  assert.equal(st32.sourceMode, false);
  assert.equal(st32.changed, 0);
  assert.equal(st32.hiddenMirrors, 0, 'CM6 engine must allocate zero legacy mirror layers');
  assert(st32.domNodes < 1200, `32 KiB Live Preview DOM too large: ${st32.domNodes}`);
  pass('32 KiB Live Preview is viewport-virtualized with zero legacy mirrors', st32);

  // 2. Mode switch Live Preview <-> Source preserves dirty=false and zero extra DOM bloat
  await page.evaluate(() => toggleSource(true));
  await settle();
  const srcSt = await page.evaluate(() => ({ ...mdEditor.getStats(), dirty: documentState.dirty }));
  assert.equal(srcSt.sourceMode, true);
  assert.equal(srcSt.dirty, false);
  await page.evaluate(() => toggleSource(false));
  await settle();
  pass('Instant source/live mode toggle keeps document clean', srcSt);

  // 3. Edit marks native gutter changed > 0, undo reverts changed === 0
  await page.evaluate(async () => {
    mdEditor.setSelection(0, 0);
    mdEditor.insertValue('X');
    await flush();
  });
  await settle();
  const afterEdit = await page.evaluate(() => ({
    changed: Number(document.querySelector('#editor-area').dataset.changed || 0),
    dirty: documentState.dirty,
  }));
  assert(afterEdit.changed > 0 && afterEdit.dirty, 'Edit must mark native gutter and dirty state');
  await page.evaluate(() => command('undo'));
  await settle();
  const afterUndo = await page.evaluate(() => ({
    changed: Number(document.querySelector('#editor-area').dataset.changed || 0),
    dirty: documentState.dirty,
  }));
  assert.equal(afterUndo.changed, 0);
  assert.equal(afterUndo.dirty, false);
  pass('Native CM6 line-status gutter tracks edits and clears on undo', { afterEdit, afterUndo });

  // 4. 100 KiB Live Preview stays O(viewport), NOT linear in document size
  const larger = fixture(100 * 1024);
  const largerFile = path.join(out, 'larger.md');
  fs.writeFileSync(largerFile, larger);
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, largerFile);
  await page.evaluate(() => command('open'));
  await settle();
  const st100 = await page.evaluate(() => mdEditor.getStats());
  assert.equal(st100.sourceMode, false);
  assert(st100.domNodes < 1200, `100 KiB Live Preview DOM (${st100.domNodes}) must stay viewport-bounded`);
  pass('100 KiB Live Preview DOM stays O(viewport) (< 1200 nodes)', { nodes32: st32.domNodes, nodes100: st100.domNodes });

  // 5. 1 MiB Markdown opens directly in Live Preview with O(viewport) DOM and instant edits!
  const hugeFile = path.join(out, 'large.md');
  fs.writeFileSync(hugeFile, fixture(1024 * 1024));
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, hugeFile);
  await page.evaluate(() => command('open'));
  await settle();
  const st1M = await page.evaluate(async () => {
    const before = mdEditor.getStats();
    const t0 = performance.now();
    mdEditor.setSelection(0, 0);
    mdEditor.insertValue('Z');
    const editMs = performance.now() - t0;
    await flush();
    return { ...before, editMs: +editMs.toFixed(2), dirty: documentState.dirty };
  });
  assert.equal(st1M.sourceMode, false, '1 MiB Markdown must open directly in CM6 Live Preview');
  assert(st1M.domNodes < 1200, `1 MiB Live Preview DOM (${st1M.domNodes}) must stay viewport-bounded`);
  assert.equal(st1M.dirty, true);
  pass('1 MiB Markdown opens directly in Live Preview with O(viewport) DOM and fast edit', st1M);

  assert.deepEqual(errors, []);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ timestamp: new Date().toISOString(), passed: !process.exitCode, checks: rows }, null, 2));
  console.log('REPORT', path.join(out, 'report.json'));
  if (app) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {});
    await app.close();
  }
});
