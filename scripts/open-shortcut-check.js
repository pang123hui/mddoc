'use strict';
// Hidden Electron mechanism gate, NOT an OS-native accelerator/IME acceptance test.
// Keyboard events are Playwright/CDP. The actual menu callback is exercised separately;
// it is never substituted for a missing native accelerator. Dialogs are test-only stubs.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const crypto = require('node:crypto'), {_electron: electron} = require('playwright');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'open-shortcut-' + Date.now());
const executable = process.env.MDDOC_EXECUTABLE && path.resolve(process.env.MDDOC_EXECUTABLE);
fs.mkdirSync(out, {recursive: true});
const first = path.join(out, 'first.md'), second = path.join(out, 'second.md');
const markdown = '# Open shortcut\n\nSelectable paragraph.\n\n```js\nconst plain = "汉字🙂";\n\n// blank line\n```\n\n:::callout note\n```js\nconst nested = "提示";\n\n// nested blank\n```\n:::\n';
const original = Buffer.from('\ufeff' + markdown.replace(/\n/g, '\r\n'));
const secondBytes = Buffer.from('# Second document\n\nUntouched second body.\n');
fs.writeFileSync(first, original); fs.writeFileSync(second, secondBytes);
const report = {checks: [], keyboardCases: [], dialogBoundary: 'showOpenDialog and isolated toolbar showSaveDialog stubs in main-process test memory',
  keyboardBoundary: 'Playwright/CDP trusted renderer input; native OS menu dispatch is not claimed',
  commandBoundary: 'Separate production menu callback -> mddoc:command -> command/run/flush -> dialog stub',
  clipboardBoundary: 'No clipboard writes in this gate; code-copy gates cover isolated write boundaries',
  compositionBoundary: 'CDP composition mechanism, not OS IME candidate acceptance'};
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let app, page; const errors = [];
const pass = name => {report.checks.push(name); console.log('PASS', name);};
const settle = async () => {await page.waitForTimeout(400); await page.waitForFunction(() => !operation);};
const state = () => page.evaluate(() => ({text: current(), logical: session.history.text, dirty: documentState.dirty,
  id: documentState.id, sourceMode, history: session.history.stats, tabs: tabs.map(t => t.id),
  sessions: [...sessions].map(([id, s]) => ({id, text: s.history.text, history: s.history.stats,
    dirty: id === documentState.id ? documentState.dirty : s.state.dirty}))}));
const selection = () => page.evaluate(() => {const {mode,start,end,direction,startPath,endPath,backward} = captureSelection();
  return {mode,start,end,direction,startPath,endPath,backward};});
const mainTrace = () => app.evaluate(() => ({commands: global.__shortcut.commands, dialogs: global.__shortcut.dialogs}));
async function invokeMenu(accelerator) {
  await app.evaluate(({Menu}, accelerator) => {
    const flatten = items => items.flatMap(i => [i, ...flatten(i.submenu?.items || [])]);
    const item = flatten(Menu.getApplicationMenu().items).find(i => i.accelerator === accelerator);
    if (!item) throw Error('Missing production accelerator: ' + accelerator);
    item.click();
  }, accelerator);
}
async function paragraph(backward = false) {
  await page.evaluate(async backward => {
    await toggleSource(false);
    const root = mdEditor.vditor.ir.element, p = root.querySelector('p');
    const t = document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode();
    root.focus({preventScroll: true});
    getSelection().setBaseAndExtent(t, backward ? 10 : 1, t, backward ? 1 : 10);
  }, backward);
}
async function tabCopy(callout) {
  await paragraph();
  const selector = callout ? '.mddoc-callout-body .mddoc-code-copy [role="button"]' : '.vditor-ir .mddoc-code-copy [role="button"]';
  await page.waitForSelector(selector);
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(callout => {const el = document.activeElement;
      return el.matches('.mddoc-code-copy [role="button"]') && !!el.closest('.mddoc-callout-body') === callout;
    }, callout)) return;
  }
  throw Error('Real Tab traversal did not reach ' + (callout ? 'callout' : 'ordinary') + ' copy span');
}
const focuses = [
  ['rich-forward', () => paragraph()], ['rich-backward', () => paragraph(true)],
  ['ordinary-copy-tab', () => tabCopy(false)], ['callout-copy-tab', () => tabCopy(true)],
  ['source', async () => {await page.evaluate(() => toggleSource(true)); await page.locator('#source').focus();
    await page.locator('#source').evaluate(el => el.setSelectionRange(2, 9, 'backward'));}],
  ['non-editor', async () => {await page.evaluate(() => toggleSource(false)); await page.locator('#font-size-value').focus();}]
];
async function rendererKey(name, chord = 'Control+o') {
  const before = await state(), view = await selection(), m0 = await mainTrace();
  await page.evaluate(() => {window.__shortcutKeys = [];});
  await page.keyboard.press(chord); await settle();
  const keys = await page.evaluate(() => window.__shortcutKeys), m1 = await mainTrace();
  assert(keys.some(e => e.phase === 'capture' && e.trusted && e.ctrl && e.key.toLowerCase() === 'o'), 'Trusted Ctrl+O must reach expected DOM focus');
  const capture = keys.find(e => e.phase === 'capture');
  const target = name.includes('copy-tab') ? 'SPAN' : name.endsWith('source') ? 'TEXTAREA' : name.endsWith('non-editor') ? 'BUTTON' : 'PRE';
  assert.equal(capture.target, target, name + ': exact focused element receives the key');
  if (target === 'SPAN') assert.equal(capture.callout, name.includes('callout'));
  assert.deepEqual(await selection(), view, name + ': renderer shortcut preserves directional selection');
  assert(keys.some(e => e.phase === 'bubble' && !e.prevented), 'Ctrl+O must not be consumed by Vditor ordered-list');
  assert.deepEqual(await state(), before, name + ': renderer Ctrl+O cannot format text or alter dirty/history/tabs');
  const commands = m1.commands.slice(m0.commands.length), dialogs = m1.dialogs.length - m0.dialogs.length;
  assert(commands.every(command => command === 'open')); assert(commands.length <= 1); assert.equal(dialogs, commands.length);
  report.keyboardCases.push({name, chord, keys, commands, dialogCalls: dialogs,
    observedRouting: commands.length ? 'Renderer input also reached native menu in this runtime' : 'Renderer only; no native menu dispatch from this input mechanism'});
}
async function cancelOpen(name) {
  const before = await state(), view = await selection(), m0 = await mainTrace();
  await invokeMenu('CmdOrCtrl+O');
  await page.waitForFunction(() => !operation); await settle();
  const m1 = await mainTrace();
  assert.deepEqual(m1.commands.slice(m0.commands.length), ['open']);
  assert.equal(m1.dialogs.length, m0.dialogs.length + 1);
  assert.deepEqual(await state(), before, name + ': separately delivered Open cancellation preserves all document state');
  assert.deepEqual(await selection(), view, name + ': cancelled Open preserves directional selection');
}
(async () => {try {
  app = await electron.launch({...(executable ? {executablePath: executable, args: [first]} : {args: [root, first]}),
    env: {...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1'}, timeout: 60000});
  page = await app.firstWindow(); page.setDefaultTimeout(30000); page.on('pageerror', e => errors.push(e.message));
  report.runtime = await app.evaluate(({app, BrowserWindow, dialog}) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win.isVisible()) throw Error('Isolated test window unexpectedly visible');
    win.webContents.setBackgroundThrottling(false);
    global.__shortcut = {commands: [], dialogs: [], reply: {canceled: true, filePaths: []}, hold: false, release: null};
    const send = win.webContents.send.bind(win.webContents);
    win.webContents.send = (channel, ...args) => {
      if (channel === 'mddoc:command') global.__shortcut.commands.push(args[0]);
      return send(channel, ...args);
    };
    dialog.showOpenDialog = async () => {
      const trace = global.__shortcut; trace.dialogs.push({at: Date.now(), held: trace.hold});
      if (trace.hold) return new Promise(resolve => {trace.release = resolve;});
      return trace.reply;
    };
    return {version: app.getVersion(), packaged: app.isPackaged, appPath: app.getAppPath(),
      userData: app.getPath('userData'), sessionData: app.getPath('sessionData')};
  });
  assert.equal(report.runtime.version, require('../package.json').version);
  assert.equal(report.runtime.packaged, !!executable);
  assert.equal(path.resolve(report.runtime.userData), path.join(out, 'data'));
  assert.equal(path.resolve(report.runtime.sessionData), path.join(out, 'data', 'session'));
  if (executable) {assert(report.runtime.appPath.endsWith('app.asar')); report.asarSha256 = hash(report.runtime.appPath);}
  report.rendererSha256 = hash(path.join(root, 'src/ui/renderer.js'));
  await page.waitForFunction(() => window.appReady); await settle();
  await page.evaluate(() => {
    window.__shortcutKeys = [];
    for (const [phase, capture] of [['capture', true], ['bubble', false]]) document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') __shortcutKeys.push({phase, key: e.key, code: e.code,
        ctrl: e.ctrlKey, alt: e.altKey, trusted: e.isTrusted, prevented: e.defaultPrevented,
        target: e.target.tagName, targetId: e.target.id, callout: !!e.target.closest('.mddoc-callout-body'),
        className: String(e.target.className), composing: e.isComposing});
    }, capture);
  });
  report.mergedOrderedList = await page.evaluate(() => {
    const item = mdEditor.vditor.options.toolbar.find(t => t.name === 'ordered-list');
    const button = document.querySelector('#editor-toolbar button[data-type="ordered-list"]');
    return {hotkey: item.hotkey, prefix: item.prefix, icon: item.icon, tipPosition: item.tipPosition,
      tooltip: button.getAttribute('aria-label'), hasIcon: !!button.querySelector('use')};
  });
  assert.equal(report.mergedOrderedList.hotkey, ''); assert.equal(report.mergedOrderedList.prefix, '1. ');
  assert.equal(report.mergedOrderedList.tipPosition, 's'); assert(report.mergedOrderedList.hasIcon);
  assert.equal(report.mergedOrderedList.tooltip, await page.evaluate(() => VditorI18n['ordered-list']));
  assert.match(report.mergedOrderedList.icon, /vditor-icon-ordered-list/);
  pass('Actual production merged ordered-list option has empty hotkey, unchanged prefix/icon and no misleading shortcut tooltip');
  const initial = await state(); assert.equal(initial.dirty, false); assert.equal(initial.history.undo, 0);
  for (const [name, focus] of focuses) {await focus(); await rendererKey('clean-' + name); await cancelOpen('clean-' + name);}
  pass('Clean rich forward/backward, Tab-focused ordinary/callout copy, source and non-editor Ctrl+O do not format or add history; separate Open cancellation preserves state');
  await page.evaluate(async () => {await applyTextEdit(session.history.text + '\nSentinel A.\n');
    await applyTextEdit(session.history.text + '\nSentinel B.\n'); await historyStep('undo');});
  const dirty = await state(); assert.equal(dirty.history.undo, 1); assert.equal(dirty.history.redo, 1);
  for (const [name, focus] of focuses) {await focus(); await rendererKey('dirty-' + name); await cancelOpen('dirty-' + name);}
  await page.evaluate(() => historyStep('undo')); assert.equal((await state()).logical, initial.logical);
  await page.evaluate(() => historyStep('redo')); assert.equal((await state()).logical, dirty.logical);
  pass('Dirty text, independent undo/redo branches and both selection directions survive every focus/cancel case');
  await paragraph(true);
  const beforeHeld = await state();
  await app.evaluate(() => {global.__shortcut.hold = true;}); await invokeMenu('CmdOrCtrl+O');
  await page.waitForFunction(() => operation && document.querySelector('#source').readOnly);
  assert.equal(await page.locator('.vditor-ir pre[contenteditable]').getAttribute('contenteditable'), 'false');
  const heldCalls = (await mainTrace()).dialogs.length;
  await invokeMenu('CmdOrCtrl+O'); await page.waitForTimeout(100); assert.equal((await mainTrace()).dialogs.length, heldCalls);
  await app.evaluate(() => {global.__shortcut.hold = false; global.__shortcut.release({canceled: true, filePaths: []});});
  await settle(); assert.deepEqual(await state(), beforeHeld);
  assert.equal(await page.locator('.vditor-ir pre[contenteditable]').getAttribute('contenteditable'), 'true');
  pass('Held Open uses existing edit lock; repeated production command cannot race another dialog; cancellation unlocks without edits');
  const firstId = (await state()).id;
  await app.evaluate((_, file) => {global.__shortcut.reply = {canceled: false, filePaths: [file]};}, second);
  await invokeMenu('CmdOrCtrl+O'); await page.waitForFunction(id => documentState.id !== id, firstId); await settle();
  const secondState = await state(); assert.equal(secondState.tabs.length, 2); assert.equal(secondState.dirty, false);
  assert.equal(secondState.logical, secondBytes.toString('utf8'));
  await page.evaluate(id => switchTab(id), firstId); assert.equal((await state()).logical, dirty.logical);
  assert.deepEqual((await state()).history, beforeHeld.history); assert.equal((await state()).dirty, true);
  await invokeMenu('CmdOrCtrl+O'); await settle(); assert.equal((await state()).id, secondState.id);
  assert.equal((await state()).tabs.length, 2);
  await app.evaluate(() => {global.__shortcut.reply = {canceled: true, filePaths: []};});
  pass('Opening a second document retains the first dirty draft/history; opening again selects its existing tab; disk bytes are not overwritten');
  // Ctrl+Alt+O must remain untouched at renderer level. Test its menu command separately.
  await paragraph(); const switchBefore = await state(), switchTrace = await mainTrace();
  await page.evaluate(() => {window.__shortcutKeys = [];}); await page.keyboard.press('Control+Alt+o'); await settle();
  const altKeys = await page.evaluate(() => __shortcutKeys); assert(altKeys.some(e => e.phase === 'bubble' && e.alt && !e.prevented));
  const switchAfter = await mainTrace(); assert.equal(switchAfter.dialogs.length, switchTrace.dialogs.length);
  assert(switchAfter.commands.slice(switchTrace.commands.length).every(x => x === 'switch-document'));
  if (await page.locator('.command-palette[open]').count()) await page.keyboard.press('Escape');
  assert.deepEqual(await state(), switchBefore);
  await invokeMenu('CmdOrCtrl+Alt+O'); await page.locator('.command-palette[open]').waitFor(); await page.keyboard.press('Escape');
  assert.deepEqual(await state(), switchBefore); pass('Ctrl+Alt+O remains unconsumed and never opens files; separate production quick-switch command still opens its palette');
  // Verify the formatting feature and unrelated renderer shortcuts, without a menu fallback.
  await page.evaluate(async () => {await command('new'); await applyTextEdit('Selectable paragraph.\n'); await toggleSource(false);});
  await paragraph(); const plain = await state();
  await page.locator('#editor-toolbar button[data-type="ordered-list"]').click();
  // Vditor reports toolbar edits after its normal undoDelay; observe, do not force flush.
  await page.waitForFunction(() => session.history.text === current() && /^1\. /.test(current())); await settle();
  const listed = await state(); assert.match(listed.logical, /^1\. Selectable paragraph\./);
  assert.equal(listed.history.undo, plain.history.undo + 1);
  await page.keyboard.press('Control+z'); await settle(); assert.equal((await state()).logical, plain.logical);
  await page.keyboard.press('Control+Shift+z'); await settle(); assert.equal((await state()).logical, listed.logical);
  await page.keyboard.press('Control+z'); await settle(); await paragraph();
  // This block tests production command transitions, not OS keyboard routing.
  // When flush changes logical text, run's existing view guard can leave BODY focused.
  // Use explicit production menu Undo/Redo here, not a fallback disguised as a key pass.
  const immediateBefore = await state(), cancelCalls = (await mainTrace()).dialogs.length;
  await page.locator('#editor-toolbar button[data-type="ordered-list"]').click();
  report.toolbarCancelBeforeInput = await page.evaluate(() => session.history.text !== current());
  assert(report.toolbarCancelBeforeInput, 'Exercise Open while toolbar input callback is still pending');
  await invokeMenu('CmdOrCtrl+O'); await settle();
  await page.waitForTimeout(await page.evaluate(() => mdEditor.vditor.options.undoDelay + 300));
  report.toolbarCancelFocus = await page.evaluate(() => document.activeElement.tagName);
  assert.equal((await mainTrace()).dialogs.length, cancelCalls + 1);
  assert.equal((await state()).logical, listed.logical);
  assert.equal((await state()).history.undo, immediateBefore.history.undo + 1);
  await invokeMenu('CmdOrCtrl+Z'); await settle(); assert.equal((await state()).logical, plain.logical);
  await paragraph();
  const toolbarSaved = path.join(out, 'toolbar-save.md'), saveBefore = await state();
  await app.evaluate(({dialog}, file) => {dialog.showSaveDialog = async () => ({canceled: false, filePath: file});}, toolbarSaved);
  await page.locator('#editor-toolbar button[data-type="ordered-list"]').click();
  report.toolbarSaveBeforeInput = await page.evaluate(() => session.history.text !== current());
  assert(report.toolbarSaveBeforeInput, 'Exercise Save while toolbar input callback is still pending');
  await invokeMenu('CmdOrCtrl+S'); await page.waitForFunction(() => !operation && !documentState.dirty); await settle();
  await page.waitForTimeout(await page.evaluate(() => mdEditor.vditor.options.undoDelay + 300));
  report.toolbarSaveFocus = await page.evaluate(() => document.activeElement.tagName);
  assert.equal(fs.readFileSync(toolbarSaved, 'utf8'), listed.logical);
  assert.equal((await state()).history.undo, saveBefore.history.undo + 1);
  await invokeMenu('CmdOrCtrl+Z'); await settle(); assert.equal((await state()).logical, plain.logical);
  assert.equal((await state()).dirty, true);
  await invokeMenu('CmdOrCtrl+Shift+Z'); await settle(); assert.equal((await state()).dirty, false);
  await invokeMenu('CmdOrCtrl+Z'); await settle(); await paragraph();
  pass('Immediate Open cancellation and Save flush pending toolbar input exactly once; saved baseline and one-step production-menu undo/redo stay correct');
  const boldBefore = await state(); await page.keyboard.press('Control+b');
  await page.waitForFunction(() => session.history.text === current() && current().includes('**')); await settle();
  assert.match((await state()).logical, /\*\*/); assert.equal((await state()).history.undo, boldBefore.history.undo + 1);
  await page.keyboard.press('Control+z'); await settle(); assert.equal((await state()).logical, boldBefore.logical);
  pass('Ordered-list toolbar remains a one-step edit with trusted Ctrl+Z/Shift+Z; Ctrl+B and undo still work');
  await page.evaluate(async () => {await command('new'); await toggleSource(false); focusRich();});
  await page.keyboard.type('1. Typed list'); await page.keyboard.press('Enter'); await page.keyboard.type('Second item');
  await page.waitForFunction(() => session.history.text === current() && current().includes('Second item')); await settle();
  assert.equal(await page.locator('.vditor-ir ol > li').count(), 2);
  const typed = (await state()).logical; assert.match(typed, /1\. Typed list/); assert.match(typed, /2\. Second item/);
  await page.evaluate(() => historyStep('undo')); assert.notEqual((await state()).logical, typed);
  await page.evaluate(() => historyStep('redo')); assert.equal((await state()).logical, typed);
  pass('Actual typed Markdown still creates an ordered list and its final editing step round-trips through undo/redo');
  // Active rich composition must not be blurred or rewritten by command/run/flush.
  await page.evaluate(async () => {await command('new'); await toggleSource(false); focusRich();});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', {text: 'ni', selectionStart: 2, selectionEnd: 2});
  const composing = await page.evaluate(() => ({html: mdEditor.vditor.ir.element.innerHTML, text: current(),
    logical: session.history.text, dirty: documentState.dirty, history: session.history.stats, id: documentState.id,
    focused: document.activeElement === mdEditor.vditor.ir.element, active: !!composition && !composition.ended}));
  assert(composing.active && composing.focused); const compositionDialogs = (await mainTrace()).dialogs.length;
  await page.keyboard.press('Control+o'); await page.waitForTimeout(100);
  await invokeMenu('CmdOrCtrl+O'); await settle();
  assert.equal((await mainTrace()).dialogs.length, compositionDialogs);
  assert.deepEqual(await page.evaluate(() => ({html: mdEditor.vditor.ir.element.innerHTML, text: current(),
    logical: session.history.text, dirty: documentState.dirty, history: session.history.stats, id: documentState.id,
    focused: document.activeElement === mdEditor.vditor.ir.element, active: !!composition && !composition.ended})), composing);
  assert.match(await page.locator('#toast').textContent(), /输入法/);
  await cdp.send('Input.insertText', {text: '你'}); await settle();
  const committed = await state(); assert.match(committed.logical, /你/); assert.equal(committed.history.undo, 1);
  await cancelOpen('committed-candidate'); await page.keyboard.press('Control+z'); await settle();
  assert.equal((await state()).logical, ''); await page.keyboard.press('Control+Shift+z'); await settle();
  assert.equal((await state()).logical, committed.logical);
  pass('Active CDP rich composition blocks Open before dialog/blur/DOM rewrite; completed candidate survives cancel and remains one atomic undo/redo');
  assert.deepEqual(fs.readFileSync(first), original); assert.deepEqual(fs.readFileSync(second), secondBytes);
  assert.deepEqual(errors, []); pass('BOM/CRLF fixture bytes and second file unchanged; no uncaught renderer errors');
  report.completed = true;
} catch (error) {
  report.error = error.stack; console.error(error); process.exitCode = 1;
  if (page) {report.failureState = await state().catch(() => null);
    report.failureKeys = await page.evaluate(() => window.__shortcutKeys).catch(() => null);
    report.failureFocus = await page.evaluate(() => ({tag: document.activeElement.tagName, id: document.activeElement.id})).catch(() => null);}
} finally {
  try {
    report.pageErrors = errors;
    if (app) report.mainTrace = await mainTrace().catch(() => null);
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  } finally {
    if (app) {await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {}); await app.close().catch(() => {});}
  }
  console.log('REPORT', path.join(out, 'report.json'));
}})();
