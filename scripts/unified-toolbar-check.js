'use strict';
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'unified-toolbar-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const fixture = path.join(out, 'toolbar-fixture.md');
const text = '# 工具栏检查\n\n保留正文与 **粗体**。\n\n## 第二节\n\n所有操作使用独立测试文件。\n';
fs.writeFileSync(fixture, text);
const report = { layout: [], passed: [], errors: [] };
let app, page;
const hidden = process.env.MDDOC_TEST_HIDDEN === '1';
// Hidden Electron windows can defer compositor frames even without background
// throttling. Paint both sides of the wait before measuring ResizeObserver/rAF
// work; never call the product layout function or relax geometry assertions.
async function paintHiddenFrame() {
  if (hidden) await app.evaluate(async ({ BrowserWindow }) => {
    await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true, stayAwake: true });
  });
}
async function settle() { await paintHiddenFrame(); await page.waitForTimeout(250); await paintHiddenFrame(); }
function pass(name) { report.passed.push(name); console.log('PASS', name); }
async function screenshot(name) {
  await app.evaluate(async ({ BrowserWindow }) => { await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); });
  await page.waitForTimeout(160);
  const image = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG().toString('base64'));
  fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(image, 'base64'));
}
async function resize(width, zoom = 1) {
  await app.evaluate(({ BrowserWindow }, { width, zoom }) => {
    const win = BrowserWindow.getAllWindows()[0]; win.setContentSize(width, 900); win.webContents.setZoomFactor(zoom);
  }, { width, zoom });
  await settle();
}
async function click(id) {
  if (!(await page.locator(id).isVisible())) await page.locator('#toolbar-more').click();
  await page.locator(id).click(); await settle();
}
async function fresh(source = false) {
  await page.evaluate(async text => { const state = await desktop.newDocument(); await loadDocument({ ...state, text, dirty: false }); }, text);
  if (source) await page.locator('#source-mode').click();
  await settle();
}
async function state() {
  return page.evaluate(() => ({ text: session.history.text, live: mdEditor.getValue(), dirty: documentState.dirty, view: captureSelection() }));
}
async function selected() {
  return page.evaluate(() => sourceMode ? document.querySelector('#source').value.slice(document.querySelector('#source').selectionStart, document.querySelector('#source').selectionEnd) : getSelection().toString());
}
(async () => {
  try {
    app = await electron.launch({ ...(process.env.MDDOC_EXECUTABLE ? { executablePath: process.env.MDDOC_EXECUTABLE, args: [fixture] } : { args: [root, fixture] }), env: { ...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1' }, timeout: 60000 });
    page = await app.firstWindow(); page.on('pageerror', error => report.errors.push(error.message));
    await app.evaluate(({ BrowserWindow, dialog }, hidden) => { const win = BrowserWindow.getAllWindows()[0]; win.webContents.setBackgroundThrottling(false); if (!hidden) win.showInactive(); dialog.showMessageBox = async () => ({ response: 1 }); }, hidden);
    await page.waitForFunction(() => window.appReady);
    for (const [width, zoom] of [[1967, 1], [1320, 1], [900, 1], [860, 1], [900, 1.25], [900, 1.5], [900, 2]]) {
      await resize(width, zoom);
      const data = await page.evaluate(() => {
        const toolbar = document.querySelector('#editor-toolbar'), r = toolbar.getBoundingClientRect();
        const controls = [...toolbar.querySelectorAll('.toolbar-group > button,.toolbar-group > .vditor-toolbar__item > button,#toolbar-more')].filter(el => el.getClientRects().length).map(el => ({ id: el.id || el.dataset.type, x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y, right: el.getBoundingClientRect().right, bottom: el.getBoundingClientRect().bottom }));
        return { width: innerWidth, toolbar: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height }, modeBottom: document.querySelector('.mode-switch').getBoundingClientRect().bottom, controls, more: !document.querySelector('#toolbar-more').hidden };
      });
      assert(data.modeBottom < data.toolbar.top, 'Modes stay above toolbar');
      assert(data.toolbar.height <= 49, 'Toolbar never wraps');
      for (const control of data.controls) {
        assert(control.x >= data.toolbar.left && control.right <= data.toolbar.right, 'No clipped control: ' + JSON.stringify({ width, zoom, control, toolbar: data.toolbar }));
        assert(control.y >= data.toolbar.top && control.bottom <= data.toolbar.bottom, 'One row: ' + control.id);
      }
      report.layout.push({ physicalWidth: width, zoom, ...data });
      await screenshot('rich-' + width + '-zoom-' + zoom);
      if (data.more) {
        await page.locator('#toolbar-more').focus(); await page.keyboard.press('ArrowDown');
        assert(await page.locator('#toolbar-more-panel').isVisible());
        assert.equal(await page.locator('#toolbar-more').getAttribute('aria-expanded'), 'true');
        await screenshot('more-' + width + '-zoom-' + zoom);
        const bounds = await page.locator('#toolbar-more-panel').evaluate(node => ({ bottom: node.getBoundingClientRect().bottom, areaBottom: document.querySelector('#editor-area').getBoundingClientRect().bottom }));
        assert(bounds.bottom <= bounds.areaBottom, 'Scrollable overflow panel stays inside the editor frame');
        await page.keyboard.press('Escape');
        assert(!(await page.locator('#toolbar-more-panel').isVisible()));
        assert.equal(await page.evaluate(() => document.activeElement.id), 'toolbar-more');
        await page.locator('#toolbar-more').click(); await page.locator('.document-bar').click({ position: { x: 1, y: 1 } });
        assert(!(await page.locator('#toolbar-more-panel').isVisible()));
      }
    }
    pass('Wide/narrow/125–200% zoom: single row, no clipped actions, modes above, keyboard/escape/outside dismissal');
    await resize(900, 1.5);
    for (const source of [false, true]) {
      await fresh(source);
      const before = await state();
      for (const id of ['#font-larger', '#font-smaller', '#font-size-value', '#page-width', '#page-width']) await click(id);
      const after = await state(); assert.equal(after.text, before.text); assert.equal(after.dirty, false);
      if (source) assert.equal(await page.locator('.toolbar-format').isVisible(), false);
      await screenshot(source ? 'source-narrow' : 'rich-narrow');
    }
    pass('Display controls in either mode preserve exact Markdown and clean state; source does not expose rich formatting');
    await resize(900, 2);
    for (const source of [false, true]) {
      for (const id of ['#insert-diagram', '#insert-math', '#insert-toc']) {
        await fresh(source);
        if (source) { await page.locator('#source').focus(); await page.keyboard.press('Control+Home'); await page.keyboard.press('End'); await page.keyboard.press('Shift+Home'); }
        else { await page.locator('.vditor-ir > pre > h1').click(); await page.keyboard.press('End'); await page.keyboard.press('Shift+Home'); }
        const before = await state(), selection = await selected();
        assert(!(await page.locator(id).isVisible()), 'Exercise action from overflow');
        await click(id);
        assert(!(await page.locator('#toolbar-more-panel').isVisible()));
        const inserted = await state(); assert.notEqual(inserted.text, before.text);
        if (id === '#insert-diagram') {
          assert(inserted.text.includes('# 工具栏检查'), 'Diagram preserves selected heading');
          if (!source) assert(await page.locator('.language-mermaid svg').count());
        }
        await page.evaluate(() => command('undo')); await settle();
        assert.equal((await state()).text, before.text); assert.equal(await selected(), selection);
        await page.evaluate(() => command('redo')); await settle(); assert.equal((await state()).text, inserted.text);
      }
    }
    pass('Overflow diagram/formula/TOC preserve rich and source selections with exact undo/redo');
    await fresh(); await page.locator('.vditor-ir > pre > p').first().click();
    await page.keyboard.press('Home'); await page.keyboard.press('Shift+End');
    const beforeFormat = await state();
    await click('[data-type="italic"]'); assert.notEqual((await state()).live, beforeFormat.live);
    await page.evaluate(() => command('undo')); await settle(); assert.equal((await state()).text, beforeFormat.text);
    pass('Native overflow format action uses preserved selection and existing history');
    await fresh();
    await page.locator('.vditor-ir > pre > p').first().click(); await page.keyboard.press('End');
    const beforeNative = await state();
    await click('[data-type="table"]'); assert(await page.locator('.vditor-ir table').count());
    await click('[data-type="undo"]'); assert.equal((await state()).text, beforeNative.text);
    await click('[data-type="redo"]'); assert(await page.locator('.vditor-ir table').count());
    await click('[data-type="undo"]'); assert.equal((await state()).text, beforeNative.text);
    assert.equal(await page.locator('[data-type="undo"]').getAttribute('aria-disabled'), 'true');
    await page.locator('.vditor-ir > pre > p').first().click(); await page.keyboard.press('End');
    await settle();
    await click('[data-type="headings"]');
    assert(await page.locator('.vditor-hint [data-tag="h3"]').isVisible(), 'Heading popup: ' + JSON.stringify(await page.evaluate(() => ({selection:captureSelection(),tag:getSelection().anchorNode?.parentElement?.outerHTML,button:document.querySelector('[data-type="headings"]').parentElement.outerHTML}))));
    await page.locator('.vditor-hint [data-tag="h3"]').click(); await settle();
    assert(await page.locator('.vditor-ir h3').count());
    await click('[data-type="undo"]'); assert.equal((await state()).text, beforeNative.text);
    pass('Native table/headings and actual overflow undo/redo buttons retain editor behavior and disabled state');
    await page.locator('.vditor-ir > pre > p').first().click(); await page.keyboard.press('End'); await settle();
    await page.locator('[data-type="headings"]').focus(); await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tag), 'h1');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.type), 'headings');
    assert(!(await page.locator('.vditor-hint [data-tag="h3"]').isVisible()));
    pass('Native heading submenu supports keyboard entry and Escape focus return');
    // A pointer-opened menu keeps editor focus; Escape must still dismiss it.
    await page.locator('.vditor-ir > pre > h1').click(); await page.locator('#toolbar-more').click();
    await page.keyboard.press('Escape'); assert(!(await page.locator('#toolbar-more-panel').isVisible()));
    // Source keyboard entry must skip hidden rich-text formatting controls.
    await fresh(true); await page.locator('#toolbar-more').focus(); await page.keyboard.press('Enter');
    assert(await page.evaluate(() => document.activeElement.closest('#toolbar-more-panel') && document.activeElement.getClientRects().length > 0));
    await page.keyboard.press('Escape');
    pass('Pointer-opened menu handles Escape and source keyboard entry reaches a visible action');
    await resize(900); await page.locator('#rich-mode').click(); await settle();
    await page.locator('#toolbar-more').click();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 620));
    await settle(); assert(!(await page.locator('#toolbar-more-panel').isVisible()), 'Height resize dismisses stale popup');
    await page.locator('#toolbar-more').click();
    const shortPanel = await page.locator('#toolbar-more-panel').evaluate(node => ({ bottom: node.getBoundingClientRect().bottom, areaBottom: document.querySelector('#editor-area').getBoundingClientRect().bottom }));
    assert(shortPanel.bottom <= shortPanel.areaBottom); await screenshot('short-window-more');
    await resize(900, 2);
    pass('Height-only resize recalculates accessible overflow room above the footer');
    // Image selection uses only a test-owned PNG and Markdown document.
    const imageFile = path.join(out, 'synthetic.png');
    const png = await app.evaluate(({ nativeImage }) => nativeImage.createFromBitmap(Buffer.alloc(8 * 8 * 4, 255), { width: 8, height: 8 }).toPNG().toString('base64'));
    fs.writeFileSync(imageFile, Buffer.from(png, 'base64'));
    for (const source of [false, true]) {
      await app.evaluate(({ dialog }, fixture) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fixture] }); }, fixture);
      await page.evaluate(() => command('open')); await settle();
      if (source !== await page.evaluate(() => sourceMode)) await page.locator(source ? '#source-mode' : '#rich-mode').click();
      if (source) { await page.locator('#source').focus(); await page.keyboard.press('Control+End'); }
      else { await page.locator('.vditor-ir > pre > p').last().click(); await page.keyboard.press('End'); }
      const beforeImage = await state();
      await app.evaluate(({ dialog }, image) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [image] }); }, imageFile);
      await click('#insert-image'); assert((await state()).text.includes('.assets/'));
      await page.evaluate(() => command('undo')); await settle();
      const restoredImage = await state(); assert.equal(restoredImage.text, beforeImage.text);
      for (const field of source ? ['start', 'end'] : ['startPath', 'start', 'endPath', 'end']) assert.deepEqual(restoredImage.view[field], beforeImage.view[field], 'Image undo restores ' + field);
    }
    pass('Overflow image insertion preserves rich/source caret and undo using only isolated test files');
    await resize(1320);
    if (await page.evaluate(() => sourceMode)) await page.locator('#rich-mode').click();
    await page.evaluate(async () => { for (const tab of [...tabs]) if (tab.id !== documentState.id) await closeTab(tab.id); });
    await settle();
    await page.locator('[data-action="theme"]').click(); await screenshot('dark-wide');
    await resize(900, 1.5); await page.locator('#toolbar-more').click(); await screenshot('dark-more-zoom-150');
    await page.keyboard.press('Escape');
    await resize(900); await page.locator('#toolbar-more').click(); await screenshot('dark-more'); await page.keyboard.press('Escape');
    await page.locator('#source-mode').click(); await screenshot('dark-source');
    assert.deepEqual(report.errors, []);
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log('OUTPUT', out);
  } catch (error) { if (page) await screenshot('failure').catch(() => {}); throw error; }
  finally { if (app) { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.destroy())).catch(() => {}); await app.close().catch(() => {}); } }
})().catch(error => { console.error(error); process.exitCode = 1; });
