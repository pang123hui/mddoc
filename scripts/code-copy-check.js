'use strict';
// Hidden isolated real-Electron binding tests. ALL clipboard boundaries are replaced
// in renderer memory before activation. This is not an OS clipboard end-to-end test.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {_electron: electron} = require('playwright');
const {patchVditorMermaidPolicy} = require('./vditor-mermaid-policy-patch');
const root = path.resolve(__dirname, '..'), dense = process.argv.includes('--dense');
const executable = process.env.MDDOC_EXECUTABLE && path.resolve(process.env.MDDOC_EXECUTABLE);
const out = path.join(root, 'test-output', 'code-copy-' + (dense ? 'dense-' : 'small-') + Date.now());
const snapshot = path.join(out, 'snapshot');
fs.mkdirSync(out, {recursive: true});
if (!executable) {
fs.mkdirSync(snapshot, {recursive: true});
fs.cpSync(path.join(root, 'src'), path.join(snapshot, 'src'), {recursive: true});
fs.copyFileSync(path.join(root, 'package.json'), path.join(snapshot, 'package.json'));
fs.writeFileSync(path.join(snapshot, 'src/ui/vendor/vditor/dist/index.min.js'),
  patchVditorMermaidPolicy(fs.readFileSync(path.join(root, 'node_modules/vditor/dist/index.min.js'))));
}
const payload = 'const 汉字 = "🙂 & <tag>";\n\n// blank lines retained\n\n';
const text = '# Copy fixture\n\nSelectable paragraph.\n\n' +
  (dense ? ('Large fixture text. '.repeat(50) + '\n\n').repeat(1150) : '') + '```js\n' + payload + '\n```\n';
const file = path.join(out, 'fixture.md'); fs.writeFileSync(file, text);
const report = {dense, fixtureBytes: Buffer.byteLength(text), checks: [], systemClipboardTouched: false,
  limitation: 'Trusted input and in-memory write-boundary/payload verification, not actual OS clipboard end-to-end.'};
let app, page; const errors = [];
const pass = name => {report.checks.push(name); console.log('PASS', name);};
const settle = async () => {await page.waitForTimeout(450);};
const state = () => page.evaluate(() => ({text: current(), dirty: documentState.dirty,
  history: session.history.stats, id: documentState.id, sourceMode}));
const button = () => page.locator('.vditor-ir pre.vditor-ir__preview .vditor-copy [role="button"]').last();
async function activate(kind = 'pointer', outcome = 'success') {
  await page.locator('.vditor-ir pre.vditor-ir__preview').last().hover(); await button().hover();
  if (kind === 'pointer' || kind === 'double') await page.evaluate(() => {
    const root = mdEditor.vditor.ir.element, node = root.querySelector('h1').lastChild;
    root.focus({preventScroll: true}); getSelection().setBaseAndExtent(node, node.textContent.length, node, 0);
  }); else await button().focus();
  await page.evaluate(outcome => {
    window.__outcome = outcome;
    const s = getSelection(), root = mdEditor.vditor.ir.element;
    window.__savedCopyView = {active: document.activeElement, a: s.anchorNode, ao: s.anchorOffset,
      f: s.focusNode, fo: s.focusOffset, scroll: root.scrollTop};
  }, outcome);
  const before = await state(), n = await page.evaluate(() => window.__writes.length);
  await page.evaluate(kind => {window.__copyPhase = 'activation-' + kind;}, kind);
  const cspBefore = await page.evaluate(() => window.__csp.length);
  assert(await button().evaluate(b => !b.hasAttribute('onclick') && !b.hasAttribute('onmouseover')));
  if (kind === 'pointer') await button().locator('svg').click();
  else if (kind === 'double') await button().locator('svg').dblclick();
  else {await page.keyboard.down(kind); await page.keyboard.down(kind); await page.keyboard.up(kind);}
  await settle();
  assert.equal(await page.evaluate(() => window.__csp.length), cspBefore, 'Activation does not execute any inline handler');
  assert.equal(await page.evaluate(() => window.__writes.length), n + (kind === 'double' ? 2 : 1));
  assert.deepEqual(await state(), before, 'Copy leaves exact Markdown, dirty state, undo/redo and mode/tab unchanged');
  assert(await page.evaluate(() => {
    const v = window.__savedCopyView, s = getSelection();
    return document.activeElement === v.active && s.anchorNode === v.a && s.anchorOffset === v.ao &&
      s.focusNode === v.f && s.focusOffset === v.fo && mdEditor.vditor.ir.element.scrollTop === v.scroll;
  }), 'Focus, backwards selection and editor scroll preserved');
  assert.equal(await button().getAttribute('aria-label'), outcome === 'success' ? '已复制' : '复制失败，请重试');
  assert.equal(await page.evaluate(() => window.__writes.at(-1)), payload);
}
(async () => {try {
  app = await electron.launch({...(executable ? {executablePath: executable, args: [file]} : {args: [snapshot, file]}), env: {...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1'}, timeout: 60000});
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
    assertHidden(w); w.webContents.setBackgroundThrottling(false);
  } function assertHidden(w) {if (w.isVisible()) throw Error('Test window unexpectedly visible');}});
  await page.waitForFunction(() => window.appReady); await page.evaluate(() => toggleSource(false)); await settle();
  await page.evaluate(() => {
    window.__writes = []; window.__copyEvents = []; window.__outcome = 'success'; window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => window.__csp.push({directive: e.violatedDirective, source: e.sourceFile, line: e.lineNumber, sample: e.sample, phase: window.__copyPhase || 'render-or-idle'}));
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
  if (process.argv.includes('--csp-probe')) {
    await page.evaluate(() => {window.__copyPhase = 'controlled-render'; setRichValue(current());}); await settle();
    report.renderWarningsBeforeActivation = await page.evaluate(() => window.__csp);
    assert(report.renderWarningsBeforeActivation.length > 0);
    assert(report.renderWarningsBeforeActivation.every(e => e.phase === 'controlled-render' && e.directive === 'script-src-attr'));
    await activate(); await activate('Enter');
    report.warningsAfterActivation = await page.evaluate(() => window.__csp);
    assert.deepEqual(report.warningsAfterActivation, report.renderWarningsBeforeActivation);
    pass('Controlled render alone emits blocked upstream attribute warnings; pointer/keyboard activation adds none');
    report.completed = true; return;
  }
  // Start from the preceding editable root with the pointer away: genuine Tab
  // navigation must discover the visible control without hover or programmatic focus.
  await page.mouse.move(0, 0);
  await page.locator('#source-mode').focus();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if (await button().evaluate(b => b === document.activeElement)) break;
  }
  assert(await button().evaluate(b => b === document.activeElement));
  assert(await button().evaluate(b => getComputedStyle(b).outlineStyle !== 'none'));
  pass('Tab reaches visible copy control without hover and displays focus ring');
  assert.equal(await button().evaluate(b => b.previousElementSibling.value), payload);
  pass('Offscreen payload retains Unicode, language, special characters and blank lines');
  for (let i = 0; i < 3; i++) await activate();
  pass('Three trusted nested SVG clicks preserve focus/selection/scroll, text, dirty state and history');
  for (const key of ['Enter', 'Space']) await activate(key);
  pass('Trusted Enter/Space repeat suppression and unchanged editor state');
  for (const failure of ['false', 'throw']) await activate('pointer', failure);
  pass('False and throwing writes show failure and preserve editor state');
  await page.evaluate(() => {
    window.__outcome = 'success';
    const b = document.querySelector('.vditor-copy [role="button"]');
    b.click(); b.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    const clone = b.parentElement.cloneNode(true); document.body.append(clone); clone.lastElementChild.click(); clone.remove();
  });
  assert.equal(await page.evaluate(() => window.__writes.length), 7); pass('Synthetic activation and unowned clone do not copy');
  assert.deepEqual(await state(), original, 'Synthetic activation cannot fall through to editor key handlers');
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => setRichValue(current())); await settle(); await activate();
  }
  pass('Rebuilt blocks receive one working handler each');
  await page.evaluate(async () => {await toggleSource(true); await toggleSource(false);}); await settle(); await activate();
  assert.deepEqual(await state(), original); pass('Source/rich round trip and copy leave exact document/history');
  await page.evaluate(async () => {await applyTextEdit(current() + '\nHistory sentinel.\n');}); await settle();
  const edited = await state(); await activate(); await page.evaluate(() => historyStep('undo')); await settle();
  assert.equal((await state()).text, original.text); await page.evaluate(() => historyStep('redo')); await settle();
  assert.equal((await state()).text, edited.text); pass('Copy adds no undo entry; actual edit undo/redo remains exact');
  const id = original.id;
  await page.evaluate(async () => {await command('new');}); await settle();
  await page.evaluate(id => switchTab(id), id); await settle(); await activate();
  assert.equal((await state()).text, edited.text); pass('Tab round trip retains edited code and copy binding');
  // Render asynchronously into the owned callout body, then move it intact into
  // the editor. This also exercises the callout capture-phase copy formatter.
  const calloutText = '# Callout copy\n\n:::callout note\n```js\n' + payload + '\n```\n:::\n';
  await page.evaluate(text => applyTextEdit(text), calloutText); await settle();
  await page.waitForFunction(() => document.querySelector('.mddoc-callout-body .mddoc-code-copy'));
  await activate(); await activate('Enter'); await activate('pointer', 'false'); await activate('double');
  await page.evaluate(() => calloutEditor.refreshContext()); await settle();
  await page.waitForFunction(() => document.querySelector('.mddoc-callout-body .mddoc-code-copy'));
  await activate();
  assert(await page.evaluate(() => window.__copyEvents.every(e => e.outsideEditor && !e.prevented)));
  assert.equal(await page.evaluate(() => document.body.querySelectorAll(':scope > textarea').length), 0);
  pass('Nested callout code, asynchronous rebuild and simulated copy-event propagation retain literal payload; scratch textareas removed');
  report.renderCspViolations = await page.evaluate(() => window.__csp);
  // Upstream's innerHTML construction can report blocked inline attributes before
  // renderMenu removes them. Activation above must produce no new violations.
  assert(report.renderCspViolations.every(e => e.directive === 'script-src-attr'));
  assert.deepEqual(errors, []);
  assert.equal(fs.readFileSync(file, 'utf8'), text); pass('No activation CSP violations, renderer errors or fixture writes; upstream render warnings recorded');
  report.completed = true;
} catch (error) {report.error = error.stack; console.error(error); process.exitCode = 1;}
finally {
  report.pageErrors = errors; fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (app) {await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {}); await app.close().catch(() => {});}
  console.log('REPORT', path.join(out, 'report.json'));
}})();
