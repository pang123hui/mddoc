'use strict';
const { _electron: electron } = require('playwright'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const out = path.resolve('test-output', 'integration-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const fixture = path.join(out, 'Engineering#1.md');
let original = Buffer.from('\ufeff# 工程文档\r\n\r\n**加粗** 与 *斜体*。\r\n\r\n[TOC]\r\n\r\n## 代码\r\n\r\n```cpp\r\nint main() { return 0; }\r\n```\r\n\r\n```python\r\nprint("hello")\r\n```\r\n\r\n```shell\r\necho hello\r\n```\r\n\r\n| A | B |\r\n| --- | --- |\r\n| 中文 | 2 |\r\n\r\n- [x] 测试\r\n\r\n```mermaid\r\nflowchart LR\r\n A[Start] --> B[Done]\r\n```\r\n\r\n$$\r\nE = mc^2\r\n$$\r\n');
original = Buffer.concat([original, Buffer.from('\r\n```mermaid\r\nsequenceDiagram\r\n    participant BCM\r\n    participant Door\r\n    BCM->>Door: Lock\r\n    Door-->>BCM: OK\r\n```\r\n\r\n```mermaid\r\nstateDiagram-v2\r\n    [*] --> Idle\r\n    Idle --> Active: ignition\r\n    Active --> [*]\r\n```\r\n')]);
fs.writeFileSync(fixture, original);

let app;
const report = [];
const pass = (name, data) => { report.push({ name, passed: true, ...data }); console.log('PASS', name, data || ''); };

(async () => {
  app = await electron.launch({
    ...(process.env.MDDOC_EXECUTABLE ? { executablePath: process.env.MDDOC_EXECUTABLE, args: [fixture] } : { args: ['.', fixture] }),
    env: { ...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1' },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForFunction(() => window.appReady === true);

  const runtimeVersion = await app.evaluate(({ app }) => app.getVersion());
  assert.equal(await page.locator('.version').textContent(), 'v' + runtimeVersion);
  pass('Footer version matches the running application');

  assert.equal(await app.evaluate(({ Menu }) => !!Menu.getApplicationMenu().getMenuItemById('compare')), false);
  assert(await page.evaluate(() => desktop.compareSnapshot === undefined && desktop.compareBrowse === undefined));
  await page.evaluate(() => command('palette'));
  await page.locator('.command-palette-option').first().waitFor();
  assert.equal(await page.locator('.command-palette-option').filter({ hasText: /另一份 Markdown 对比/ }).count(), 0);
  await page.keyboard.press('Escape');
  pass('Document comparison is absent from the menu, palette and desktop bridge');

  // Verify top viewport live preview (heading, bold, toolbar icons)
  assert(await page.locator('#editor .cm-md-h1').count());
  assert(await page.locator('#editor .cm-md-strong').count());
  assert(await page.locator('#editor-toolbar [data-type="bold"] svg').count());

  // Scroll through virtualized viewport to verify code highlight, table, KaTeX, and all 3 Mermaid diagrams render
  await page.evaluate(() => { mdEditor.scrollDOM.scrollTop = 450; });
  await page.waitForFunction(() => document.querySelectorAll('#editor .hljs-keyword').length > 0 && document.querySelectorAll('#editor table').length > 0, null, { timeout: 15000 });
  await page.evaluate(() => { mdEditor.scrollDOM.scrollTop = 1000; });
  await page.waitForFunction(() => document.querySelectorAll('#editor .language-mermaid svg').length > 0 && document.querySelectorAll('#editor .katex').length > 0, null, { timeout: 15000 });
  await page.evaluate(() => { mdEditor.scrollDOM.scrollTop = mdEditor.scrollDOM.scrollHeight; });
  await page.waitForFunction(() => document.querySelectorAll('#editor .language-mermaid svg').length >= 2, null, { timeout: 15000 });
  await page.evaluate(() => { mdEditor.scrollDOM.scrollTop = 0; });
  pass('Offline CM6 Live Preview: headings, bold, tables, code highlight, Mermaid, KaTeX, icons');

  await page.locator('[data-action="save"]').click();
  await page.waitForTimeout(450);
  assert.deepEqual(fs.readFileSync(fixture), original);
  pass('No-op save preserves BOM, CRLF and original Markdown bytes');

  await page.locator('#source-mode').click();
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => mdEditor.getValue()), original.toString('utf8').slice(1).replace(/\r\n/g, '\n'));
  await page.evaluate(() => flush());
  assert.equal((await page.evaluate(() => desktop.bootstrap())).document.dirty, false, 'Switching to unchanged source must stay clean');
  await page.evaluate(() => {
    const next = mdEditor.getValue() + '\n新增中文段落。\n';
    mdEditor.setValue(next);
    onInput(next);
  });
  await page.locator('#rich-mode').click();
  await page.waitForTimeout(200);
  assert((await page.evaluate(() => mdEditor.getValue())).includes('新增中文段落'));
  await page.locator('[data-action="save"]').click();
  await page.waitForTimeout(450);
  assert(fs.readFileSync(fixture, 'utf8').includes('新增中文段落'));
  assert.deepEqual(fs.readFileSync(fixture + '.bak'), original);
  pass('Source/rich roundtrip, edited save and previous-version backup');

  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 60;
    const g = c.getContext('2d'); g.fillStyle = '#496b52'; g.fillRect(0, 0, 120, 60);
    return c.toDataURL().split(',')[1];
  });
  const imported = await page.evaluate(async bytes => desktop.importImages([{ name: 'local image', bytes: new Uint8Array(bytes) }]), [...Buffer.from(png, 'base64')]);
  assert(imported[0].markdown.includes('%23'));
  await page.evaluate(md => {
    mdEditor.setSelection(0, 0);
    mdEditor.insertValue(md + '\n\n');
    mdEditor.setSelection(md.length + 2, md.length + 2);
  }, imported[0].markdown);
  await page.waitForTimeout(400);
  const image = page.locator('#editor .cm-md-image').first();
  await image.waitFor();
  assert(await image.evaluate(n => n.complete && n.naturalWidth > 0));
  pass('Local image archive and rendering with # in document filename');

  await page.evaluate(() => mdEditor.insertValue('\n<script>window.__pwn=1</script>\n<img src="https://example.invalid/tracker.png" onerror="window.__pwn=2">\n'));
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__pwn), undefined);
  const blocked = await page.evaluate(async () => { try { await fetch('https://example.invalid/a'); return false; } catch { return true; } });
  assert(blocked);
  const denial = await page.evaluate(async () => { const r = await fetch('mddoc://doc/not-valid/../../main.js'); return r.status; });
  assert(denial >= 400);
  assert.equal(await page.evaluate(() => typeof require), 'undefined');
  pass('Untrusted content, remote requests, invalid image capability and Node access blocked');

  for (const kind of ['html', 'pdf', 'png', 'docx']) {
    const target = path.join(out, 'export.' + kind);
    await app.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, target);
    await page.locator('#export-toggle').click();
    await page.locator(`[data-action="export-${kind}"]`).click();
    for (let i = 0; i < 100 && !fs.existsSync(target); i++) await page.waitForTimeout(200);
    assert(fs.existsSync(target), kind + ' output missing; ' + await page.locator('#toast').textContent());
    const b = fs.readFileSync(target);
    assert(b.length > 100);
    if (kind === 'pdf') assert(b.subarray(0, 4).equals(Buffer.from('%PDF')));
    if (kind === 'png') assert.equal(b.readUInt32BE(0), 0x89504e47);
    if (kind === 'docx') assert.equal(b.subarray(0, 2).toString(), 'PK');
    if (kind === 'html') {
      const html = b.toString('utf8');
      assert(!/<script[\s>]/i.test(html));
      assert(html.includes('data:image/png'));
      assert(html.includes('data:image/svg+xml'));
      const svgData = [...html.matchAll(/src="(data:image\/svg\+xml[^"]+)"/g)].map(m => decodeURIComponent(m[1])).join('');
      assert(svgData.includes('Start') && svgData.includes('Done'), 'Exported diagram labels must survive sanitization');
    }
    assert.equal(await page.locator('#export-stage *').count(), 0, 'Export staging DOM must be released after ' + kind);
    pass('Export ' + kind.toUpperCase(), { bytes: b.length, stageCleared: true });
    await page.waitForTimeout(250);
  }

  if (!process.env.MDDOC_EXECUTABLE) await page.screenshot({ path: path.join(out, 'editor.png'), fullPage: true });
  await page.locator('[data-action="theme"]').click();
  assert(await page.locator('body').evaluate(n => n.classList.contains('dark')));
  if (!process.env.MDDOC_EXECUTABLE) await page.screenshot({ path: path.join(out, 'dark.png'), fullPage: true });
  pass('Dark theme');

  fs.writeFileSync(fixture, 'EXTERNAL EDIT');
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  await page.locator('[data-action="save"]').click();
  await page.waitForTimeout(400);
  assert.equal(fs.readFileSync(fixture, 'utf8'), 'EXTERNAL EDIT');
  pass('External modification conflict cancel preserves disk content');

  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
  await page.evaluate(async () => { const state = await desktop.newDocument(); await loadDocument({ ...state, text: '# Recovered draft\n\n中文草稿。\n', dirty: true }); });
  await page.locator('#source-mode').click();
  await page.waitForTimeout(150);
  await page.evaluate(() => flush());
  const recovery = await page.evaluate(() => desktop.bootstrap());
  assert(recovery.document.dirty);
  assert(recovery.document.text.includes('中文草稿'));
  const recoveryTarget = path.join(out, 'recovered.md');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, recoveryTarget);
  await page.locator('[data-action="save"]').click();
  await page.waitForTimeout(350);
  assert(fs.readFileSync(recoveryTarget, 'utf8').includes('中文草稿'));
  pass('Recovered draft survives source-mode switch and Save without edits');

  await page.locator('[data-action="new"]').click();
  await page.waitForTimeout(200);
  await page.locator('#rich-mode').click();
  const content = page.locator('#editor .cm-content');
  await content.click();
  await page.keyboard.type('# Live heading');
  await page.keyboard.press('Enter');
  await page.keyboard.type('**Bold** ');
  await page.waitForTimeout(300);
  assert.match(await page.locator('#editor .cm-md-h1').innerText(), /Live heading/);
  assert(await page.locator('#editor .cm-md-strong').count());
  pass('Actual single-pane keyboard Markdown becomes Live Preview heading and bold');

  assert.deepEqual(errors, []);
  pass('No uncaught renderer errors');

  await page.locator('#source-mode').click();
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    const t = '# Close safety\n\n最后一个未延迟保存的字。\n';
    mdEditor.setValue(t);
    onInput(t);
  });
  const closeTarget = path.join(out, 'close-safety.md');
  await app.evaluate(({ dialog }, target) => {
    let closePrompt = 0;
    dialog.showMessageBox = async () => ({ response: closePrompt++ === 0 ? 0 : 1 });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, closeTarget);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  for (let i = 0; i < 100 && !fs.existsSync(closeTarget); i++) await new Promise(r => setTimeout(r, 100));
  assert(fs.readFileSync(closeTarget, 'utf8').includes('最后一个未延迟保存的字'));
  pass('Immediate close waits for renderer flush and saves final keystrokes');

  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log('OUTPUT', out);
  await app.close();
})().catch(async e => {
  console.error(e);
  if (app) {
    try {
      const p = await app.firstWindow();
      await p.screenshot({ path: path.join(out, 'failure.png') });
      console.error('TOAST', await p.locator('#toast').textContent());
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy()));
      await app.close();
    } catch {}
  }
  process.exitCode = 1;
});
