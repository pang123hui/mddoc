'use strict';
// Hidden Electron mechanism gate, NOT an OS-native accelerator/IME acceptance test.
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
const report = {checks: [], keyboardCases: []};
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let app, page; const errors = [];
const pass = name => {report.checks.push(name); console.log('PASS', name);};
const settle = async () => {await page.waitForTimeout(300); await page.waitForFunction(() => !operation);};
const state = () => page.evaluate(() => ({text: current(), logical: session.history.text, dirty: documentState.dirty,
  id: documentState.id, sourceMode, history: session.history.stats, tabs: tabs.map(t => t.id)}));
const selection = () => page.evaluate(() => {const s = captureSelection(); return {anchor: s.anchor, head: s.head, direction: s.direction};});
const mainTrace = () => app.evaluate(() => ({commands: global.__shortcut.commands, dialogs: global.__shortcut.dialogs}));
async function invokeMenu(accelerator) {
  await app.evaluate(({Menu}, accelerator) => {
    const flatten = items => items.flatMap(i => [i, ...flatten(i.submenu?.items || [])]);
    const item = flatten(Menu.getApplicationMenu().items).find(i => i.accelerator === accelerator);
    if (!item) throw Error('Missing production accelerator: ' + accelerator);
    item.click();
  }, accelerator);
}
async function selectParagraph(backward = false) {
  await page.evaluate(async backward => {
    await toggleSource(false);
    const idx = editor.getValue().indexOf('Selectable paragraph.');
    editor.focus();
    editor.setSelection(backward ? idx + 10 : idx + 1, backward ? idx + 1 : idx + 10);
  }, backward);
}
const focuses = [
  ['rich-forward', () => selectParagraph(false)],
  ['rich-backward', () => selectParagraph(true)],
  ['source', async () => {await page.evaluate(async () => {await toggleSource(true); editor.focus(); editor.setSelection(9, 2);});}],
  ['non-editor', async () => {await page.evaluate(() => toggleSource(false)); await page.locator('#font-size-value').focus();}]
];
async function rendererKey(name, chord = 'Control+o') {
  const before = await state(), view = await selection(), m0 = await mainTrace();
  await page.evaluate(() => {window.__shortcutKeys = [];});
  await page.keyboard.press(chord); await settle();
  const keys = await page.evaluate(() => window.__shortcutKeys), m1 = await mainTrace();
  assert(keys.some(e => e.phase === 'capture' && e.trusted && e.ctrl && e.key.toLowerCase() === 'o'), 'Trusted Ctrl+O must reach expected DOM focus');
  assert.deepEqual(await selection(), view, name + ': renderer shortcut preserves directional selection');
  assert(keys.some(e => e.phase === 'bubble' && !e.prevented), 'Ctrl+O must not be consumed by editor');
  assert.deepEqual(await state(), before, name + ': renderer Ctrl+O cannot format text or alter dirty/history/tabs');
  const commands = m1.commands.slice(m0.commands.length), dialogs = m1.dialogs.length - m0.dialogs.length;
  assert(commands.every(command => command === 'open')); assert(commands.length <= 1); assert.equal(dialogs, commands.length);
  report.keyboardCases.push({name, chord, commands, dialogCalls: dialogs});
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
    return {version: app.getVersion(), packaged: app.isPackaged, appPath: app.getAppPath()};
  });
  assert.equal(report.runtime.version, require('../package.json').version);
  assert.equal(report.runtime.packaged, !!executable);
  await page.waitForFunction(() => window.appReady); await settle();
  await page.evaluate(() => {
    window.__shortcutKeys = [];
    for (const [phase, capture] of [['capture', true], ['bubble', false]]) document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') __shortcutKeys.push({phase, key: e.key, code: e.code,
        ctrl: e.ctrlKey, alt: e.altKey, trusted: e.isTrusted, prevented: e.defaultPrevented, target: e.target.tagName});
    }, capture);
  });
  const initial = await state(); assert.equal(initial.dirty, false); assert.equal(initial.history.undo, 0);
  for (const [name, focus] of focuses) {await focus(); await rendererKey('clean-' + name); await cancelOpen('clean-' + name);}
  pass('Clean rich forward/backward, source and non-editor Ctrl+O do not format or add history; Open cancel preserves state');
  await page.evaluate(async () => {await applyTextEdit(session.history.text + '\nSentinel A.\n');
    await applyTextEdit(session.history.text + '\nSentinel B.\n'); await historyStep('undo');});
  const dirty = await state(); assert.equal(dirty.history.undo, 1); assert.equal(dirty.history.redo, 1);
  for (const [name, focus] of focuses) {await focus(); await rendererKey('dirty-' + name); await cancelOpen('dirty-' + name);}
  await page.evaluate(() => historyStep('undo')); assert.equal((await state()).logical, initial.logical);
  await page.evaluate(() => historyStep('redo')); assert.equal((await state()).logical, dirty.logical);
  pass('Dirty text, independent undo/redo branches and both selection directions survive every focus/cancel case');
  await selectParagraph(true);
  const beforeHeld = await state();
  await app.evaluate(() => {global.__shortcut.hold = true;}); await invokeMenu('CmdOrCtrl+O');
  await page.waitForFunction(() => operation && editor.view.state.readOnly);
  const heldCalls = (await mainTrace()).dialogs.length;
  await invokeMenu('CmdOrCtrl+O'); await page.waitForTimeout(100); assert.equal((await mainTrace()).dialogs.length, heldCalls);
  await app.evaluate(() => {global.__shortcut.hold = false; global.__shortcut.release({canceled: true, filePaths: []});});
  await settle(); assert.deepEqual(await state(), beforeHeld);
  assert.equal(await page.evaluate(() => editor.view.state.readOnly), false);
  pass('Held Open uses edit lock; repeated command cannot race dialog; cancellation unlocks cleanly');
  const firstId = (await state()).id;
  await app.evaluate((_, file) => {global.__shortcut.reply = {canceled: false, filePaths: [file]};}, second);
  await invokeMenu('CmdOrCtrl+O'); await page.waitForFunction(id => documentState.id !== id, firstId); await settle();
  const secondState = await state(); assert.equal(secondState.tabs.length, 2); assert.equal(secondState.dirty, false);
  assert.equal(secondState.logical, secondBytes.toString('utf8'));
  await page.evaluate(id => switchTab(id), firstId); assert.equal((await state()).logical, dirty.logical);
  await app.evaluate(() => {global.__shortcut.reply = {canceled: true, filePaths: []};});
  pass('Opening second document retains first dirty draft/history without overwriting disk');
  // Ctrl+Alt+O quick-switch palette
  await selectParagraph(); const switchBefore = await state();
  await invokeMenu('CmdOrCtrl+Alt+O'); await page.locator('.command-palette[open]').waitFor(); await page.keyboard.press('Escape');
  assert.deepEqual(await state(), switchBefore);
  pass('Ctrl+Alt+O quick-switch command opens palette cleanly');
  // Ordered-list toolbar button + Ctrl+B + Ctrl+Z/Shift+Z
  await page.evaluate(async () => {await command('new'); await applyTextEdit('Selectable paragraph.\n'); await toggleSource(false);});
  await selectParagraph(); const plain = await state();
  await page.locator('#editor-toolbar button[data-type="ordered-list"]').click();
  await settle();
  const listed = await state(); assert.match(listed.logical, /^1\. Selectable paragraph\./);
  assert.equal(listed.history.undo, plain.history.undo + 1);
  await invokeMenu('CmdOrCtrl+Z'); await settle(); assert.equal((await state()).logical, plain.logical);
  await invokeMenu('CmdOrCtrl+Shift+Z'); await settle(); assert.equal((await state()).logical, listed.logical);
  await invokeMenu('CmdOrCtrl+Z'); await settle(); await selectParagraph();
  const boldBefore = await state(); await page.keyboard.press('Control+b'); await settle();
  assert.match((await state()).logical, /\*\*/);
  await invokeMenu('CmdOrCtrl+Z'); await settle(); assert.equal((await state()).logical, boldBefore.logical);
  pass('Ordered-list toolbar button, Ctrl+B and Undo/Redo work cleanly');
  // Active composition blocks Open before dialog/blur/DOM rewrite
  await page.evaluate(async () => {await command('new'); await toggleSource(false); editor.focus();});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', {text: 'ni', selectionStart: 2, selectionEnd: 2});
  const compositionDialogs = (await mainTrace()).dialogs.length;
  await page.keyboard.press('Control+o'); await page.waitForTimeout(100);
  await invokeMenu('CmdOrCtrl+O'); await settle();
  assert.equal((await mainTrace()).dialogs.length, compositionDialogs);
  assert.equal(await page.evaluate(() => !!composition && !composition.ended && editor.hasFocus()), true);
  assert.match(await page.locator('#toast').textContent(), /输入法/);
  await cdp.send('Input.insertText', {text: '你'}); await settle();
  const committed = await state(); assert.match(committed.logical, /你/);
  await cancelOpen('committed-candidate');
  pass('Active CDP composition blocks Open; completed candidate survives cancel');
  assert.deepEqual(fs.readFileSync(first), original); assert.deepEqual(fs.readFileSync(second), secondBytes);
  assert.deepEqual(errors, []); pass('Fixtures unchanged; no uncaught renderer errors');
  report.completed = true;
} catch (error) {
  report.error = error.stack; console.error(error); process.exitCode = 1;
} finally {
  report.pageErrors = errors;
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (app) {await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {}); await app.close().catch(() => {});}
  console.log('REPORT', path.join(out, 'report.json'));
}})();
