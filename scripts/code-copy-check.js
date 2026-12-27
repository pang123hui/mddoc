'use strict';
// Hidden isolated real-Electron binding tests. ALL clipboard boundaries are replaced
// in renderer memory before activation. This is not an OS clipboard end-to-end test.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {_electron: electron} = require('playwright');
const root = path.resolve(__dirname, '..'), dense = process.argv.includes('--dense');
const executable = process.env.MDDOC_EXECUTABLE && path.resolve(process.env.MDDOC_EXECUTABLE);
const out = path.join(root, 'test-output', 'code-copy-' + (dense ? 'dense-' : 'small-') + Date.now());
fs.mkdirSync(out, {recursive: true});
const payload = 'const 汉字 = "🙂 & <tag>";\n\n// blank lines retained\n\n';
const text = '# Copy fixture\n\nSelectable paragraph.\n\n' +
  (dense ? ('Large fixture text. '.repeat(50) + '\n\n').repeat(1150) : '') + '```js\n' + payload + '\n```\n';
const file = path.join(out, 'fixture.md'); fs.writeFileSync(file, text);
const report = {dense, fixtureBytes: Buffer.byteLength(text), checks: [], systemClipboardTouched: false,
  limitation: 'Trusted input and in-memory write-boundary/payload verification, not actual OS clipboard end-to-end.'};
let app, page; const errors = [];
const pass = name => {report.checks.push(name); console.log('PASS', name);};
const settle = async () => {await page.waitForTimeout(300);};
const state = () => page.evaluate(() => ({text: current(), dirty: documentState.dirty,
  history: session.history.stats, id: documentState.id, sourceMode}));
const button = () => page.locator('#editor .mddoc-code-copy-btn').last();
async function scrollToEnd() {
  await page.evaluate(() => {
    editor.scrollDOM.scrollTop = editor.scrollDOM.scrollHeight;
  });
  await settle();
}
async function activate(kind = 'pointer', outcome = 'success') {
  await button().waitFor({state: 'visible', timeout: 10000});
  if (kind === 'pointer' || kind === 'double') await page.evaluate(() => {
    editor.focus();
    editor.setSelection(12, 2);
  }); else await button().focus();
  await page.evaluate(outcome => {
    window.__outcome = outcome;
    window.__savedCopyView = {active: document.activeElement, sel: editor.getSelection()};
  }, outcome);
  const before = await state(), n = await page.evaluate(() => window.__writes.length);
  const cspBefore = await page.evaluate(() => window.__csp.length);
  assert(await button().evaluate(b => !b.hasAttribute('onclick') && !b.hasAttribute('onmouseover')));
  if (kind === 'pointer') await button().click();
  else if (kind === 'double') await button().dblclick();
  else await page.keyboard.press(kind);
  await settle();
  assert.equal(await page.evaluate(() => window.__csp.length), cspBefore, 'Activation does not execute any inline handler');
  assert.equal(await page.evaluate(() => window.__writes.length), n + (kind === 'double' ? 2 : 1));
  assert.deepEqual(await state(), before, 'Copy leaves exact Markdown, dirty state, undo/redo and mode/tab unchanged');
  assert(await page.evaluate(() => {
    const v = window.__savedCopyView, cur = editor.getSelection();
    return cur.anchor === v.sel.anchor && cur.head === v.sel.head;
  }), 'Selection anchor/head preserved');
  assert.equal(await button().getAttribute('aria-label'), outcome === 'success' ? '已复制' : '复制失败，请重试');
  assert.equal(await page.evaluate(() => window.__writes.at(-1)), payload);
}
(async () => {try {
  app = await electron.launch({...(executable ? {executablePath: executable, args: [file]} : {args: [root, file]}), env: {...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1'}, timeout: 60000});
  report.runtime = await app.evaluate(({app}) => ({isPackaged: app.isPackaged, version: app.getVersion(), appPath: app.getAppPath()}));
  if (executable) {
    assert(report.runtime.isPackaged, 'Executable run must use a packaged app');
    assert(report.runtime.appPath.endsWith('app.asar'), 'Executable run must load actual app.asar');
    assert.equal(report.runtime.version, require('../package.json').version, 'Packaged version must match candidate version');
    report.runtime.executablePath = executable;
    report.runtime.asarSha256 = require('node:crypto').createHash('sha256').update(fs.readFileSync(report.runtime.appPath)).digest('hex');
  }
  page = await app.firstWindow(); page.setDefaultTimeout(60000); page.on('pageerror', error => errors.push(String(error)));
  await app.evaluate(({BrowserWindow}) => {for (const w of BrowserWindow.getAllWindows()) {
    if (w.isVisible()) throw Error('Test window unexpectedly visible');
    w.webContents.setBackgroundThrottling(false);
  }});
  await page.waitForFunction(() => window.appReady); await page.evaluate(() => toggleSource(false)); await settle();
  if (dense) await scrollToEnd();
  await page.evaluate(() => {
    window.__writes = []; window.__copyEvents = []; window.__outcome = 'success'; window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => window.__csp.push({directive: e.violatedDirective, source: e.sourceFile, line: e.lineNumber, sample: e.sample}));
    document.execCommand = command => {
      if (command !== 'copy') throw Error('Unexpected execCommand: ' + command);
      const field = document.activeElement, data = new DataTransfer();
      data.setData('text/plain', field.value.substring(field.selectionStart, field.selectionEnd));
      const event = new ClipboardEvent('copy', {bubbles: true, cancelable: true, clipboardData: data});
      field.dispatchEvent(event);
      window.__copyEvents.push({outsideEditor: !field.closest('#editor'), prevented: event.defaultPrevented});
      window.__writes.push(data.getData('text/plain'));
      if (window.__outcome === 'throw') throw Error('Mock clipboard denied');
      return window.__outcome !== 'false';
    };
    const forbidden = () => {throw Error('Unexpected Clipboard API use');};
    for (const key of ['writeText', 'write', 'readText', 'read']) Object.defineProperty(navigator.clipboard, key, {value: forbidden, configurable: true});
  });
  const original = await state();
  await button().waitFor({state: 'visible'});
  for (let i = 0; i < 3; i++) await activate();
  pass('Three trusted clicks preserve selection, text, dirty state and history');
  for (const key of ['Enter', 'Space']) await activate(key);
  pass('Trusted Enter/Space activation preserves editor state');
  for (const failure of ['false', 'throw']) await activate('pointer', failure);
  pass('False and throwing writes show failure and preserve editor state');
  await page.evaluate(() => {
    window.__outcome = 'success';
    const b = document.querySelector('#editor .mddoc-code-copy-btn');
    b.click(); b.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    const clone = b.cloneNode(true); document.body.append(clone); clone.click(); clone.remove();
  });
  assert.equal(await page.evaluate(() => window.__writes.length), 7); pass('Synthetic activation and unowned clone do not copy');
  assert.deepEqual(await state(), original);
  await page.evaluate(async () => {await toggleSource(true); await toggleSource(false);}); await settle();
  if (dense) await scrollToEnd();
  await activate();
  assert.deepEqual(await state(), original); pass('Source/rich round trip and copy leave exact document/history');
  await page.evaluate(async () => {await applyTextEdit(current() + '\nHistory sentinel.\n');}); await settle();
  if (dense) await scrollToEnd();
  const edited = await state(); await activate(); await page.evaluate(() => historyStep('undo')); await settle();
  assert.equal((await state()).text, original.text); await page.evaluate(() => historyStep('redo')); await settle();
  assert.equal((await state()).text, edited.text); pass('Copy adds no undo entry; actual edit undo/redo remains exact');
  const id = original.id;
  await page.evaluate(async () => {await command('new');}); await settle();
  await page.evaluate(id => switchTab(id), id); await settle();
  if (dense) await scrollToEnd();
  await activate();
  assert.equal((await state()).text, edited.text); pass('Tab round trip retains edited code and copy binding');
  // Nested callout code block copy
  const calloutText = '# Callout copy\n\n:::callout note\n```js\n' + payload + '\n```\n:::\n';
  await page.evaluate(text => applyTextEdit(text), calloutText); await settle();
  await page.waitForFunction(() => document.querySelector('#editor .mddoc-callout-body .mddoc-code-copy-btn'));
  await activate(); await activate('Enter'); await activate('pointer', 'false'); await activate('double');
  assert(await page.evaluate(() => window.__copyEvents.every(e => e.outsideEditor && !e.prevented)));
  assert.equal(await page.evaluate(() => document.body.querySelectorAll(':scope > textarea').length), 0);
  pass('Nested callout code retains literal payload; scratch textareas removed');
  assert.deepEqual(await page.evaluate(() => window.__csp), []);
  assert.deepEqual(errors, []);
  assert.equal(fs.readFileSync(file, 'utf8'), text); pass('Zero CSP violations, renderer errors or fixture writes');
  report.completed = true;
} catch (error) {report.error = error.stack; console.error(error); process.exitCode = 1;}
finally {
  report.pageErrors = errors; fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (app) {await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {}); await app.close().catch(() => {});}
  console.log('REPORT', path.join(out, 'report.json'));
}})();
