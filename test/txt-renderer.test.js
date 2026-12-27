'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { extractFunction } = require('./helpers/extract-fn');
const renderer = fs.readFileSync(require.resolve('../src/ui/renderer.js'), 'utf8');
const history = require('../src/ui/document-history');

function harness({ text = 'a\r\nb\nc\r', readOnly = true, dirty = false } = {}) {
  const value = text.replace(/\r\n?/g, '\n');
  let editorText = value;
  let editorReadOnly = false;
  const area = { toggleAttribute() {}, setAttribute() {} };
  const calls = [];
  const editor = {
    getValue: () => editorText,
    setValue: v => { editorText = v; },
    insertValue: v => { editorText += v; },
    setReadOnly: v => { editorReadOnly = !!v; },
    setRawMode() {},
    setSourceMode() {},
    setImageBase() {},
    setSelection() {},
    focus() {},
    get _readOnly() { return editorReadOnly; },
    set _text(v) { editorText = v; },
  };
  const c = {
    linkHint: null, hintedLink: null,
    documentState: { id: 'txt', kind: 'txt', text, readOnly, dirty, readOnlyReason: 'Readonly exact-byte document' },
    session: { history: history.create(value) },
    cleanText: dirty ? null : value,
    sourceMode: true, loading: false, operation: false, composition: null, changedTimer: null, editRevision: 0,
    changeRequests: new Set(), clearTimeout,
    $: () => area,
    desktop: { change: async (...args) => { calls.push(args); return true; } },
    status() {}, historyIcons() {}, captureSelection: () => ({ start: 0, end: 0 }),
    current: () => editor.getValue(),
    toolbarLayout: { setLocked() {} },
    editor,
  };
  vm.createContext(c);
  vm.runInContext(renderer.split('\n').filter(line => /^const (isRaw|rawLabel)\s*=/.test(line)).join('\n'), c);
  for (const name of ['hideLinkHint', 'captureEdit', 'flush', 'syncCommitted', 'setEditLocked', 'historyStep', 'applyTextEdit', 'toggleSource', 'insert', 'imageFiles', 'prepareExport', 'command']) {
    vm.runInContext(extractFunction(renderer, name), c);
  }
  return { c, editor, calls };
}

test('readonly flush preserves exact mixed/CR bytes despite forged editor text and history projection', async () => {
  for (const text of ['a\rb\r', 'a\r\nb\nc\r', '']) {
    const h = harness({ text });
    h.editor._text = 'forged';
    h.c.session.history.record('forged history');
    await h.c.flush();
    assert.deepEqual(h.calls, [['txt', text, false, 0]]);
    assert.equal(h.c.documentState.dirty, false);
  }
});

test('readonly recovered dirty drafts retain dirty intent and exact source at sync', async () => {
  const h = harness({ dirty: true });
  h.editor._text = 'forged';
  await h.c.flush();
  assert.deepEqual(h.calls, [['txt', 'a\r\nb\nc\r', true, 0]]);
  assert.equal(h.c.documentState.dirty, true);
});

test('clean editable CRLF payload sends original bytes and edited payload sends LF canonical text', async () => {
  const h = harness({ text: 'a\r\nb\r\n', readOnly: false });
  await h.c.flush();
  assert.deepEqual(h.calls[0], ['txt', 'a\r\nb\r\n', false, 0]);
  h.editor._text = 'a\nb\nc\n';
  await h.c.flush();
  assert.deepEqual(h.calls[1], ['txt', 'a\nb\nc\n', true, 0]);
});

test('readonly direct capture, undo/redo, replacement and unlocking never mutate content', async () => {
  const h = harness();
  h.c.captureEdit('changed');
  assert.equal(h.c.session.history.canUndo, false);
  await h.c.historyStep('undo');
  await h.c.historyStep('redo');
  await assert.rejects(h.c.applyTextEdit('changed'), /Readonly/);
  h.c.setEditLocked(false);
  assert.equal(h.editor._readOnly, true);
  assert.equal(h.c.session.history.text, 'a\nb\nc\n');
  assert.deepEqual(h.calls, []);
});

test('TXT direct mode, image, export, copy and format commands are blocked before parsing or IPC', async () => {
  const h = harness({ readOnly: false });
  await h.c.toggleSource(false);
  assert.equal(h.c.sourceMode, true);
  await h.c.insert('![x](x.png)');
  assert.equal(h.c.session.history.canUndo, false);
  for (const action of [() => h.c.imageFiles([]), () => h.c.prepareExport(), () => h.c.command('export-docx'), () => h.c.command('copy-document')]) {
    await assert.rejects(action, /原文/);
  }
  assert.deepEqual(h.calls, []);
});

test('TXT source load sets raw mode, empty imageBase, and readonly notice without Markdown parsing', async () => {
  const h = harness(), c = h.c, nodes = new Map(), noop = () => {};
  const node = () => ({ value: '', hidden: false, textContent: '', title: '', readOnly: false, classList: { toggle: noop }, setAttribute: noop, toggleAttribute: noop, closest: () => ({ hidden: false }) });
  c.$ = selector => { if (!nodes.has(selector)) nodes.set(selector, node()); return nodes.get(selector); };
  let rawModeCalled = null, imageBaseCalled = null, valueCalled = null;
  Object.assign(c, {
    documentState: null, session: null, search: { cancelPending: noop, refresh: noop },
    statistics: { cancel: noop }, lineStatus: { remember: noop },
    sessions: new Map(), tabs: [], MdDocHistory: history,
    toolbarLayout: { setLocked: noop, setPlainText: noop, setSource: noop },
    status: noop, outline: noop, applyReadingPreferences: noop, renderRecent: noop, renderTabs: noop,
    editor: {
      setRawMode: (raw, kind) => { rawModeCalled = [raw, kind]; },
      setSourceMode: noop,
      setImageBase: base => { imageBaseCalled = base; },
      setValue: v => { valueCalled = v; },
      setReadOnly: v => { c._ro = v; },
    },
  });
  for (const name of ['loadDocument', 'updateMode']) vm.runInContext(extractFunction(renderer, name), c);
  const raw = '# Heading\r\n![image](x.png)\n<script>bad()</script>\r';
  await c.loadDocument({ id: 'new', kind: 'txt', readOnly: true, readOnlyReason: 'Preserve mixed EOL bytes', text: raw, dirty: false, name: 'raw.txt', eol: 'mixed', imageBase: 'mddoc://doc/x/' });
  assert.equal(c.documentState.text, raw);
  assert.equal(c.sourceMode, true);
  assert.deepEqual(rawModeCalled, [true, 'txt']);
  assert.equal(imageBaseCalled, '');
  assert.equal(valueCalled, raw.replace(/\r\n?/g, '\n'));
  assert.equal(c._ro, true);
  assert.equal(c.$('#document-readonly').hidden, false);
  assert.match(c.$('#document-readonly').textContent, /mixed EOL/);
});

function loadHarness() {
  const noop = () => {}, nodes = new Map();
  let lastVal = '';
  const c = {
    documentState: null, session: null, sessions: new Map(), tabs: [], loading: false, editRevision: 0,
    changedTimer: null, clearTimeout, sourceMode: false,
    search: { cancelPending: noop, refresh: noop }, statistics: { cancel: noop }, lineStatus: { remember: noop },
    MdDocHistory: history, status: noop, outline: noop, applyReadingPreferences: noop, renderRecent: noop,
    renderTabs: noop, updateMode: noop, historyIcons: noop, rememberSession: noop, restoreSelection: noop, toast: noop,
    editor: { setRawMode: noop, setSourceMode: noop, setImageBase: noop, setValue: v => { lastVal = v; }, getValue: () => lastVal },
    $: key => { if (!nodes.has(key)) nodes.set(key, { value: '', textContent: '', title: '' }); return nodes.get(key); },
  };
  vm.createContext(c);
  vm.runInContext(renderer.split('\n').find(line => /^const isRaw\s*=/.test(line)), c);
  vm.runInContext(extractFunction(renderer, 'loadDocument'), c);
  vm.runInContext("globalThis.normalizations=0;const originalReplace=String.prototype.replace;String.prototype.replace=function(pattern,replacement){if(replacement==='\\n'&&(pattern?.source==='\\\\r\\\\n?'||pattern?.source==='\\\\r\\\\n'))normalizations++;return originalReplace.call(this,pattern,replacement);};", c);
  return c;
}

test('new clean raw sessions normalize once and retain original BOM/EOL metadata', async () => {
  for (const kind of ['txt', 'c', 'h', 'json']) for (const raw of ['a\r\nb\r\n', 'a\nb\n', 'a\rb\r', 'a\r\nb\nc\r']) {
    const c = loadHarness(), readOnly = raw.includes('\r') && !/^(?:[^\r]*\r\n)*[^\r]*$/.test(raw);
    const state = { id: 'new', kind, text: raw, dirty: false, bom: true, readOnly, eolPolicy: readOnly ? 'mixed' : 'crlf', name: 'raw.' + kind };
    await c.loadDocument(state);
    assert.equal(c.normalizations, 1);
    assert.equal(c.session.history.text, raw.replace(/\r\n?/g, '\n'));
    assert.equal(c.session.cleanText, c.session.history.text);
    assert.equal(c.documentState.text, raw);
    assert.equal(c.documentState.bom, true);
    assert.equal(c.documentState.readOnly, readOnly);
    assert.equal(c.session.history.canUndo, false);
    assert.equal(c.session.history.stats.maxBytes, 2 * 1024 * 1024);
  }
});

test('new dirty recovery keeps unknown baseline and normalizes standalone CR consistently with CM6 while retaining original bytes', async () => {
  for (const kind of ['txt', 'markdown']) for (const dirty of [false, true]) {
    const c = loadHarness(), raw = 'a\r\nb\rc';
    await c.loadDocument({ id: 'new', kind, text: raw, dirty, name: 'draft' });
    assert.equal(c.normalizations, 1);
    assert.equal(c.session.history.text, 'a\nb\nc');
    assert.equal(c.session.cleanText, dirty ? null : c.session.history.text);
    assert.equal(c.documentState.dirty, dirty);
    assert.equal(c.documentState.text, raw);
  }
});

test('existing and active sessions reuse their history without renormalizing disk text', async () => {
  const c = loadHarness(), h = history.create('baseline');
  h.record('unsaved');
  const existing = { history: h, cleanText: 'baseline', mode: true, view: { start: 2, end: 2 } };
  c.sessions.set('existing', existing);
  await c.loadDocument({ id: 'existing', kind: 'txt', text: 'other\r\n', dirty: true, name: 'existing.txt' });
  assert.equal(c.normalizations, 0);
  assert.equal(c.session, existing);
  assert.equal(c.editor.getValue(), 'unsaved');
  assert.equal(c.session.cleanText, 'baseline');
  assert.equal(h.canUndo, true);
  await c.loadDocument({ id: 'existing', kind: 'txt', text: 'later\r\n', dirty: true, name: 'existing.txt' });
  assert.equal(c.normalizations, 0);
  assert.equal(c.session, existing);
  assert.equal(h.undo().text, 'baseline');
  assert.equal(h.redo().text, 'unsaved');
});
