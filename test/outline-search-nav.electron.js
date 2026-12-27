'use strict';
// Real hidden Electron regression for outline filter, Ctrl+Shift+O jump-to-heading,
// source line/column status + Ctrl+G go-to-line, JSON error jump, selection-seeded regex search/replace,
// and persisted PDF export toggles.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'outline-search-nav-' + Date.now());
fs.mkdirSync(out, { recursive: true });

const mdFile = path.join(out, 'guide.md');
const mdContent = [
  '# 总览文档',
  '',
  'ID_01: alpha_signal',
  'ID_02: beta_signal',
  '',
  '## 电源管理',
  '',
  '- [x] 完成电源状态机',
  '- [ ] 验证休眠电流',
  '',
  '### CAN 信号定义',
  '',
  '第 13 行内容用于测试跳转定位。',
  '',
  '## 测试验证计划',
  '',
  '尾部说明。',
  '',
].join('\n');
fs.writeFileSync(mdFile, mdContent, 'utf8');

const jsonFile = path.join(out, 'broken.json');
fs.writeFileSync(jsonFile, '{\n  "ok": 1,\n  "bad": }\n', 'utf8');

let app;
(async () => {
  app = await electron.launch({
    ...(process.env.MDDOC_EXECUTABLE
      ? { executablePath: process.env.MDDOC_EXECUTABLE, args: [mdFile] }
      : { args: [root, mdFile] }),
    env: { ...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1' },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  await page.waitForFunction(() => window.appReady === true);

  // 1. Outline quick filter in rich mode + verify Vditor inline-code Ctrl+G hotkey is disabled
  const inlineCodeHotkey = await page.evaluate(() => mdEditor.vditor.options.toolbar.find(t => t && t.name === 'inline-code')?.hotkey);
  assert.equal(inlineCodeHotkey, '', 'inline-code hotkey must be cleared so Ctrl+G belongs to Go-to-Line');
  assert.equal(await page.locator('#outline-filter-wrap').isVisible(), true);
  assert.equal(await page.locator('#outline button:not([hidden])').count(), 4);
  await page.locator('#outline-filter').fill('信号');
  assert.equal(await page.locator('#outline button:not([hidden])').count(), 1);
  assert.equal(await page.locator('#outline button:not([hidden])').first().textContent(), 'CAN 信号定义');
  await page.locator('#outline-filter-clear').click();
  assert.equal(await page.locator('#outline button:not([hidden])').count(), 4);

  // 2. Command palette jump-to-heading (Ctrl+Shift+O)
  await page.evaluate(() => command('jump-heading'));
  const paletteDialog = page.locator('dialog.command-palette');
  assert.equal(await paletteDialog.isVisible(), true);
  assert.equal(await paletteDialog.locator('h2').textContent(), '跳转到标题');
  await paletteDialog.getByRole('combobox').fill('测试验证');
  assert.equal(await paletteDialog.getByRole('option').count(), 1);
  await page.keyboard.press('Enter');
  assert.equal(await paletteDialog.isVisible(), false);
  assert.equal(await page.locator('#outline button.active').textContent(), '测试验证计划');

  // 3. Switch to source mode: cursor line/column status + Ctrl+G go-to-line
  await page.evaluate(() => toggleSource(true));
  assert.equal(await page.locator('#cursor-pos').isVisible(), true);
  await page.evaluate(() => command('goto-line'));
  const gotoDialog = page.locator('dialog.goto-line-dialog');
  assert.equal(await gotoDialog.isVisible(), true);
  await gotoDialog.locator('input').fill('13:4');
  await gotoDialog.locator('button[type="submit"]').click();
  assert.equal(await gotoDialog.isVisible(), false);
  assert.match(await page.locator('#cursor-pos').textContent(), /行 13, 列 4/);

  // 4. Selection-seeded search + regex capture-group replace + undo
  await page.evaluate(() => {
    const el = document.querySelector('#source');
    const idx = el.value.indexOf('alpha_signal');
    el.focus();
    el.setSelectionRange(idx, idx + 'alpha_signal'.length);
    command('find');
  });
  assert.equal(await page.locator('#document-search-query').inputValue(), 'alpha_signal');
  await page.locator('#document-search-regex').check();
  await page.locator('#document-search-query').fill('ID_(\\d+):\\s+(\\w+)');
  await page.waitForFunction(() => document.querySelector('#document-search-count').textContent === '1 / 2');
  // Re-invoking Ctrl+F while search input owns focus must not overwrite regex with stale textarea selection
  await page.evaluate(() => command('find'));
  assert.equal(await page.locator('#document-search-query').inputValue(), 'ID_(\\d+):\\s+(\\w+)');
  await page.locator('[data-search="toggle"]').click();
  await page.locator('#document-search-replacement').fill('SIG-$1=$2');
  await page.locator('[data-search="all"]').click();
  await page.waitForFunction(() => document.querySelector('#source').value.includes('SIG-01=alpha_signal'));
  assert(await page.locator('#source').inputValue().then(v => v.includes('SIG-02=beta_signal')));
  await page.locator('[data-search="close"]').click();
  await page.evaluate(() => command('undo'));
  assert(await page.locator('#source').inputValue().then(v => v.includes('ID_01: alpha_signal')));

  // 5. PDF export preferences toggle & persistence
  await page.locator('#export-toggle').click();
  await page.locator('#export-pdf-landscape').check();
  await page.locator('#export-pdf-page-numbers').check();
  await page.waitForFunction(async () => {
    const prefs = await desktop.refreshPreferences();
    return prefs.pdfLandscape === true && prefs.pdfPageNumbers === true;
  });
  await page.locator('#export-toggle').click();

  // 6. JSON syntax error -> "定位错误" button jumps to error line
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, jsonFile);
  await page.evaluate(() => command('open'));
  await page.waitForFunction(() => !document.querySelector('#raw-jump-error').hidden);
  assert.equal(await page.locator('#outline-filter-wrap').isVisible(), false);
  await page.locator('#raw-jump-error').click();
  assert.match(await page.locator('#cursor-pos').textContent(), /行 3, 列/);

  assert.deepEqual(errors, []);
  console.log('PASS outline-search-nav: filter, Ctrl+Shift+O, cursor line/col, Ctrl+G, regex search/replace, PDF toggles, JSON error jump');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  if (app) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {});
    await app.close().catch(() => {});
  }
});
