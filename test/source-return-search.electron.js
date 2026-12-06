'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { _electron: electron } = require('playwright');
const { cleanupOwnedApp } = require('../scripts/performance-baseline');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'source-return-search-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const a = path.join(out, 'a.md'), b = path.join(out, 'b.md');
const original = '# A\n\nALPHA_ONLY_MARK first.\n\nALPHA_ONLY_MARK second.\n';
const other = '# B\n\nBETA_ONLY_MARK only.\n';
fs.writeFileSync(a, original); fs.writeFileSync(b, other);
const report = { checks: [] };
let app, child, page;
const check = name => { report.checks.push(name); console.log('PASS', name); };
const settle = () => page.waitForTimeout(200);
async function highlights() {
  return page.evaluate(() => {
    const root = editor.vditor.ir.element;
    return [...(CSS.highlights.get('mddoc-search-hit') || [])].map(r => ({
      text: r.toString(), parentText: r.startContainer.parentElement.textContent,
      owned: root.contains(r.startContainer) && root.contains(r.endContainer)
    }));
  });
}
async function find(query) {
  // Hidden windows cannot validate OS accelerator delivery without focus takeover.
  // Invoke the real native menu item bound to Ctrl+F, not a renderer shortcut stub.
  const binding = await app.evaluate(({ Menu, BrowserWindow }) => {
    function find(menu) {
      for (const item of menu.items) {
        if (item.accelerator === 'CmdOrCtrl+F') return item;
        if (item.submenu) { const nested = find(item.submenu); if (nested) return nested; }
      }
    }
    const item = find(Menu.getApplicationMenu());
    if (!item || !item.enabled) throw Error('Native Ctrl+F menu item unavailable');
    item.click(item, BrowserWindow.getAllWindows()[0], {});
    return { accelerator: item.accelerator, enabled: item.enabled };
  });
  (report.nativeMenuBindings ||= []).push(binding);
  await page.locator('#document-search-query').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('#document-search-query').fill(query);
  await settle();
}
(async () => {
  try {
    assert(process.env.MDDOC_EXECUTABLE, 'This combined regression requires the actual staged package.');
    const env = { ...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    app = await electron.launch({ executablePath: process.env.MDDOC_EXECUTABLE, args: [a, b], env, timeout: 60000 });
    child = app.process(); page = await app.firstWindow();
    await page.waitForFunction(() => window.appReady && tabs.length === 2 && !operation && !loading && !launchDraining && !launchPending);
    assert.equal(path.resolve(await app.evaluate(({ app }) => app.getPath('userData'))), path.join(out, 'data'));
    report.runtime = await app.evaluate(({ app, BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false);
      return { packaged: app.isPackaged, version: app.getVersion(), appPath: app.getAppPath() };
    });
    assert(report.runtime.packaged);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    const ids = await page.evaluate(() => tabs.map(t => ({ id: t.id, path: t.path })));
    const aid = ids.find(t => t.path === a).id, bid = ids.find(t => t.path === b).id;
    await page.evaluate(id => switchTab(id), bid);
    await find('ONLY_MARK');
    let hits = await highlights();
    assert.equal(hits.length, 1); assert(hits.every(h => h.owned && h.parentText.includes('BETA_ONLY_MARK')));
    await page.keyboard.press('Escape');
    check('The native Ctrl+F menu action establishes the other tab\'s distinct rendered search result');

    await page.evaluate(async id => { await switchTab(id); await toggleSource(true); }, aid);
    await page.locator('#source').fill(original + '\nUnsaved active tail.\n');
    await page.evaluate(() => flush());
    const dirtyText = await page.evaluate(() => session.history.text);
    // Create the detached baseline once, then exercise its actual warm return.
    await page.evaluate(async ({ aid, bid }) => { await switchTab(bid); await switchTab(aid); await switchTab(bid); }, { aid, bid });
    const beforeHits = await page.evaluate(() => lineStatus.savedCacheStats.hits);
    await page.evaluate(async id => { await switchTab(id); await toggleSource(false); }, aid);
    // No deliberate settling delay between rendered return and Ctrl+F.
    await find('ONLY_MARK');
    assert((await page.evaluate(() => lineStatus.savedCacheStats.hits)) > beforeHits);
    hits = await highlights();
    assert.equal(hits.length, 2);
    assert(hits.every(h => h.text === 'ONLY_MARK' && h.owned && h.parentText.includes('ALPHA_ONLY_MARK') && !h.parentText.includes('BETA_ONLY_MARK')));
    report.activeHighlights = hits;
    report.highlightColor = await page.evaluate(() => getComputedStyle(editor.vditor.ir.element, '::highlight(mddoc-search-hit)').backgroundColor);
    assert.equal(report.highlightColor, 'rgb(255, 241, 118)');
    await page.screenshot({ path: path.join(out, 'active-search.png') });
    check('Cached source return, immediate rendered conversion and native Find highlight only the active document in yellow');
    await page.locator('#document-search-query').fill('BETA_ONLY_MARK'); await settle();
    assert.equal((await highlights()).length, 0);
    await page.locator('#document-search-query').fill('ALPHA_ONLY_MARK'); await settle();
    assert.equal((await highlights()).length, 2);
    await page.keyboard.press('Escape'); await settle();
    assert.equal(await page.locator('#document-search').isVisible(), false);
    assert.equal((await highlights()).length, 0);
    assert.deepEqual(await page.evaluate(() => ({ text: session.history.text, dirty: documentState.dirty, source: sourceMode, locked: operation || loading })), { text: dirtyText, dirty: true, source: false, locked: false });
    assert.equal(fs.readFileSync(a, 'utf8'), original);
    await page.evaluate(id => switchTab(id), bid);
    assert.deepEqual(await page.evaluate(() => ({ text: session.history.text, dirty: documentState.dirty })), { text: other, dirty: false });
    assert.equal(fs.readFileSync(b, 'utf8'), other);
    assert.deepEqual(errors, []);
    check('Search dismissal clears highlights, keeps the active dirty draft and leaves the other tab and both disk files untouched');
    report.pass = true;
  } finally {
    report.cleanup = await cleanupOwnedApp(app, child);
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log('OUTPUT', out);
  }
})().catch(error => {
  report.error = String(error.stack || error);
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.error(error); process.exitCode = 1;
});
