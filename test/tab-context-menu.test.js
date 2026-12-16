'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function harness({ initialDocs = [] } = {}) {
  const handlers = new Map();
  const sent = [];
  const copied = [];
  const revealed = [];
  let popped = 0;
  let builtTemplate = null;
  const webContents = {
    mainFrame: { url: 'mddoc://app/index.html' },
    isDestroyed: () => false,
    isCrashed: () => false,
    send: (channel, payload) => sent.push({ channel, payload }),
  };
  const win = { webContents, isDestroyed: () => false };
  const documents = new Map(initialDocs.map(d => [d.id, d]));
  const mainSrc = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = mainSrc.indexOf("register('tab-context-menu',");
  const end = mainSrc.indexOf("register('close-document',", start);
  assert(start >= 0 && end > start);
  const context = {
    win,
    documents,
    clipboard: { writeText: text => copied.push(text) },
    shell: { showItemInFolder: p => revealed.push(p) },
    Menu: {
      buildFromTemplate(template) {
        builtTemplate = template;
        return { popup: opts => { assert.equal(opts.window, win); popped++; } };
      },
    },
    register: (name, fn) => handlers.set(name, fn),
  };
  vm.createContext(context);
  vm.runInContext(mainSrc.slice(start, end), context);
  const invoke = handlers.get('tab-context-menu');
  return {
    invoke,
    get popped() { return popped; },
    get template() { return builtTemplate; },
    sent,
    copied,
    revealed,
  };
}

test('tab-context-menu rejects unknown or non-string ids without opening a menu', () => {
  const h = harness({ initialDocs: [{ id: 'a', path: 'C:\\docs\\a.md' }] });
  assert.equal(h.invoke(null), false);
  assert.equal(h.invoke('missing'), false);
  assert.equal(h.popped, 0);
  assert.equal(h.copied.length, 0);
  assert.equal(h.revealed.length, 0);
});

test('tab-context-menu disables path actions on unsaved tabs and single-tab close-others', () => {
  const h = harness({ initialDocs: [{ id: 'a', path: null }] });
  assert.equal(h.invoke('a'), true);
  assert.equal(h.popped, 1);
  const byLabel = Object.fromEntries(h.template.filter(x => x.label).map(x => [x.label, x]));
  assert.equal(byLabel['关闭其他标签'].enabled, false);
  assert.equal(byLabel['复制文件路径'].enabled, false);
  assert.equal(byLabel['在资源管理器中显示'].enabled, false);
  byLabel['关闭标签'].click();
  assert.deepEqual(JSON.parse(JSON.stringify(h.sent)), [{ channel: 'mddoc:tab-action', payload: { action: 'close', id: 'a' } }]);
});

test('tab-context-menu uses main-process path for clipboard/explorer and sends tab actions', () => {
  const h = harness({
    initialDocs: [
      { id: 'a', path: 'C:\\docs\\note.md' },
      { id: 'b', path: 'C:\\docs\\other.md' },
    ],
  });
  assert.equal(h.invoke('a'), true);
  const byLabel = Object.fromEntries(h.template.filter(x => x.label).map(x => [x.label, x]));
  assert.equal(byLabel['关闭其他标签'].enabled, true);
  assert.equal(byLabel['复制文件路径'].enabled, true);
  assert.equal(byLabel['在资源管理器中显示'].enabled, true);
  byLabel['复制文件路径'].click();
  byLabel['在资源管理器中显示'].click();
  byLabel['关闭其他标签'].click();
  assert.deepEqual(h.copied, ['C:\\docs\\note.md']);
  assert.deepEqual(h.revealed, ['C:\\docs\\note.md']);
  assert.deepEqual(JSON.parse(JSON.stringify(h.sent)), [{ channel: 'mddoc:tab-action', payload: { action: 'close-others', id: 'a' } }]);
});

test('preload exposes showTabMenu and onTabAction; callout dark hljs and reference clear exist', () => {
  const preload = fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8');
  assert.match(preload, /showTabMenu:\s*invoke\('tab-context-menu'\)/);
  assert.match(preload, /onTabAction:/);
  const renderer = fs.readFileSync(path.join(__dirname, '../src/ui/renderer.js'), 'utf8');
  assert.match(renderer, /hljs:\s*\{\s*style:\s*dark\s*\?\s*'github-dark'\s*:\s*'github'/);
  assert.match(renderer, /function clearCalloutReferences\(/);
  assert.match(renderer, /\['pointerdown','mousedown','click','contextmenu'\]/);
});

test('compositionGuard blocks contextmenu on .document-tab during active rich IME composition', () => {
  const toasts = [];
  const guard = require('../src/ui/composition-guard').create({
    doc: null,
    getComposition: () => ({ text: 'pin', ended: false, target: { contains: () => false } }),
    setComposition() {},
    getSession: () => null,
    getLoading: () => false,
    getSourceMode: () => false,
    getDocumentState: () => ({ readOnly: false }),
    captureEdit() {},
    captureSelection() {},
    syncCommitted() {},
    onInput() {},
    clearChangedTimer() {},
    toast(msg) { toasts.push(msg); },
  });
  let prevented = false;
  let stopped = false;
  guard.guardControl({
    type: 'contextmenu',
    target: { closest: sel => (sel.includes('.document-tab') ? {} : null) },
    preventDefault() { prevented = true; },
    stopImmediatePropagation() { stopped = true; },
  });
  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(toasts.length, 1);
});
