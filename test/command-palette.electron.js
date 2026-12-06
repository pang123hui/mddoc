'use strict';
// Standalone real Electron keyboard/DOM coverage; does not require renderer integration.
const {_electron: electron} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const out = path.resolve('test-output', 'command-palette-' + Date.now());
fs.mkdirSync(out, {recursive: true});
let app;
(async () => {
  app = await electron.launch({args: ['.'], env: {...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1'}, timeout: 60000});
  const page = await app.firstWindow();
  await page.waitForFunction(() => window.appReady === true);
  await page.evaluate(fs.readFileSync(path.resolve('src/ui/command-palette.js'), 'utf8'));
  await page.evaluate(() => {
    window.paletteRuns = []; window.paletteErrors = [];
    const source = document.createElement('textarea'); source.id = 'palette-test-source'; source.value = '原文 unchanged'; document.body.append(source);
    source.focus(); source.setSelectionRange(1, 3);
    window.testPalette = MdDocCommandPalette.create({commands: [
      {id: 'save', label: '保存文档', shortcut: 'Ctrl+S', run: () => paletteRuns.push({id: 'save', focused: document.activeElement.id, selection: [source.selectionStart, source.selectionEnd]})},
      {id: 'source', label: '切换源码', shortcut: 'Ctrl+/', run: () => paletteRuns.push({id: 'source'})},
      {id: 'disabled', label: '禁用命令', enabled: false, run: () => paletteRuns.push({id: 'disabled'})},
      {id: 'error', label: '<img src=x onerror=alert(1)>', run: async () => { throw new Error('expected'); }}
    ], onError: error => paletteErrors.push(error.message)});
    testPalette.open();
    [...document.querySelectorAll('dialog.command-palette')].at(-1).dataset.paletteTest='true';
  });
  const dialog = page.locator('dialog.command-palette[data-palette-test="true"]');
  const query = dialog.getByRole('combobox');
  assert(await dialog.isVisible());
  assert.equal(await dialog.getByRole('option').count(), 3);
  assert.equal(await dialog.locator('img').count(), 0, 'Labels must remain text');
  await page.keyboard.press('ArrowDown');
  assert.equal(await dialog.locator('[aria-selected=true] span').innerText(), '切换源码');
  assert.equal(await dialog.locator('[aria-selected=true] kbd').innerText(), 'Ctrl+/');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => paletteRuns), [{id: 'save', focused: 'palette-test-source', selection: [1, 3]}]);
  assert.equal(await dialog.isVisible(), false);
  await page.evaluate(() => { testPalette.open(); testPalette.open(); });
  await query.fill('missing');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  assert(await dialog.isVisible());
  assert.equal(await dialog.getByRole('status').innerText(), '没有匹配的命令');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'palette-test-source');
  await page.evaluate(() => testPalette.open());
  await query.fill('source');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => paletteRuns.at(-1).id), 'source');
  await page.evaluate(() => testPalette.open());
  await query.fill('error'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => paletteErrors.length === 1);
  assert.deepEqual(await page.evaluate(() => paletteErrors), ['expected']);
  await page.evaluate(() => testPalette.open());
  await page.keyboard.press('Tab');
  assert(await page.evaluate(() => document.activeElement.closest('dialog') !== null), 'Modal traps tab focus');
  await dialog.getByRole('button', {name: '关闭命令面板'}).click();
  assert.equal(await page.locator('#palette-test-source').inputValue(), '原文 unchanged');
  await page.evaluate(() => {
    const rich = document.createElement('div'); rich.id = 'palette-test-rich'; rich.contentEditable = 'true'; rich.textContent = 'Rich selection'; document.body.append(rich); rich.focus();
    const range = document.createRange(); range.setStart(rich.firstChild, 2); range.setEnd(rich.firstChild, 6);
    const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    testPalette.open();
  });
  await query.dispatchEvent('keydown', {key: 'Enter', isComposing: true});
  assert(await dialog.isVisible(), 'IME confirmation must not execute a command');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.getSelection().toString()), 'ch s');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'palette-test-rich');
  await page.evaluate(() => { testPalette.destroy(); testPalette.open(); });
  assert.equal(await dialog.count(), 0);
  console.log('PASS command palette: keyboard, filtering, selection/focus restoration, repeat open, empty result, disabled commands, literal labels, errors, modal tab and teardown');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (app) { await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().forEach(window => window.destroy())); await app.close(); }
});
