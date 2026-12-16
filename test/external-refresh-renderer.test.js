'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const externalSync = require('../src/ui/external-sync');
const history = require('../src/ui/document-history');
const renderer = fs.readFileSync(require.resolve('../src/ui/renderer.js'), 'utf8');

function harness() {
  const state = { id: 'a', generation: 0, text: 'raw', dirty: false };
  const owner = { state, history: history.create('raw'), cleanText: 'raw' };
  const calls = [];
  const changeRequests = new Set();
  const pending = new Map();
  const notices = new Map();
  const retained = new Map();
  const sessions = new Map([['a', owner]]);
  const c = {
    externalPending: pending,
    externalNotices: notices,
    externalRetained: retained,
    changeRequests,
    session: owner,
    sessions,
    tabs: [state],
    documentState: state,
    cleanText: 'raw',
    sourceMode: true,
    editor: {},
    loading: false,
    operation: false,
    composition: null,
    changedTimer: null,
    clearTimeout() {},
    captureEdit() {},
    renderExternalNotice() {},
    toast() {},
    renderTabs() {},
    setEditLocked(value) { calls.push(['lock', value]); },
    syncCommitted: async () => {},
    desktop: {
      externalPrepare: async () => {
        calls.push(['prepare']);
        return { token: 't', document: { ...state, generation: 1, text: 'new' } };
      },
      externalFinish: async (_id, _token, applied) => {
        calls.push(['finish', applied]);
        return { ...state, generation: 1, text: 'new' };
      },
    },
    captureSelection: () => null,
    applyExternalDocument(next, target) {
      calls.push(['apply']);
      target.state = next;
    },
    restoreExternalView() {},
    restoreExternalSnapshot() { calls.push(['restore']); },
  };
  const sync = externalSync.create({
    $: () => null,
    doc: { activeElement: null, body: {} },
    getEditor: () => c.editor,
    getSession: () => c.session,
    getSessions: () => c.sessions,
    getTabs: () => c.tabs,
    getDocumentState: () => c.documentState,
    setDocumentState: next => { c.documentState = next; },
    setTabs: next => { c.tabs = next; },
    getCleanText: () => c.cleanText,
    getSourceMode: () => c.sourceMode,
    getLoading: () => c.loading,
    setLoading: v => { c.loading = v; },
    getOperation: () => c.operation,
    setOperation: v => { c.operation = v; },
    getComposition: () => c.composition,
    clearPendingTimers: () => { c.clearTimeout(c.changedTimer); },
    changeRequests,
    setEditLocked: v => c.setEditLocked(v),
    captureEdit: () => c.captureEdit(),
    syncCommitted: () => c.syncCommitted(),
    captureSelection: fresh => c.captureSelection(fresh),
    applyExternalDocument: (next, target, view, focused) => c.applyExternalDocument(next, target, view, focused),
    restoreExternalSnapshot: (old, focused) => c.restoreExternalSnapshot(old, focused),
    restoreExternalView: (view, focused) => c.restoreExternalView(view, focused),
    renderTabs: () => c.renderTabs(),
    toast: (msg, err) => c.toast(msg, err),
    desktop: c.desktop,
    pending,
    notices,
    retained,
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });
  return { sync, c, owner, calls, event: { id: 'a', generation: 0, version: 1, status: 'changed' } };
}

test('external events wait for active and ended-but-unsettled composition without blur or settlement', async () => {
  for (const ended of [false, true]) {
    const h = harness();
    h.c.composition = { ended };
    h.sync.pending.set('a', h.event);
    await h.sync.drainExternalChanges();
    assert.equal(h.sync.pending.size, 1);
    assert.deepEqual(h.calls, []);
  }
});

test('busy and loading operations queue events without preparing or applying', async () => {
  for (const key of ['operation', 'loading']) {
    const h = harness();
    h.c[key] = true;
    h.sync.pending.set('a', h.event);
    await h.sync.drainExternalChanges();
    assert.equal(h.sync.pending.size, 1);
    assert.deepEqual(h.calls, []);
  }
});

test('actual final live edit prevents clean auto reload even when main metadata still says clean', async () => {
  const h = harness();
  h.c.captureEdit = () => h.owner.history.record('last keystroke');
  h.sync.pending.set('a', h.event);
  await h.sync.drainExternalChanges();
  assert.equal(h.sync.notices.get('a').version, 1);
  assert.deepEqual(h.calls, []);
  assert.equal(h.owner.history.text, 'last keystroke');
  assert.equal(h.owner.history.canUndo, true);
});

test('clean reload waits for older change acknowledgement before reserving and commits after apply', async () => {
  const h = harness();
  let release;
  h.c.changeRequests.add(new Promise(resolve => { release = resolve; }));
  const reload = h.sync.reloadExternal(h.event, false);
  await Promise.resolve();
  assert.deepEqual(h.calls, [['lock', true]]);
  release();
  await reload;
  assert.deepEqual(h.calls, [['lock', true], ['prepare'], ['apply'], ['finish', true], ['lock', false]]);
  assert.equal(h.owner.state.generation, 1);
});

test('reload cancels pending debounce before reserving any candidate', async () => {
  const h = harness();
  const cleared = [];
  h.c.changedTimer = { debounce: true };
  h.c.clearTimeout = value => cleared.push(value);
  h.c.desktop.externalPrepare = async () => {
    assert(cleared.includes(h.c.changedTimer));
    return { busy: true };
  };
  await h.sync.reloadExternal(h.event, false);
  assert(cleared.includes(h.c.changedTimer));
});

test('inactive reload captures and synchronizes active last-keystroke before reservation without blocking on its dirty state', async () => {
  const h = harness();
  const active = h.owner;
  const inactive = { state: { id: 'b', generation: 0, text: 'disk B', dirty: false }, history: history.create('disk B'), cleanText: 'disk B' };
  const order = [];
  h.c.sessions.set('b', inactive);
  h.c.changedTimer = { pending: true };
  h.c.captureEdit = () => {
    order.push('capture A');
    active.history.record('A last keystroke');
    active.state.dirty = true;
  };
  h.c.syncCommitted = async () => {
    order.push('sync A');
    assert.equal(h.c.session, active);
    assert.equal(active.history.text, 'A last keystroke');
  };
  h.c.desktop.externalPrepare = async id => {
    order.push('reserve B');
    assert.equal(id, 'b');
    assert.deepEqual(order, ['capture A', 'sync A', 'reserve B']);
    return { token: 'b-token', document: { ...inactive.state, generation: 1, text: 'new B' } };
  };
  h.c.desktop.externalFinish = async (id, token, applied) => {
    assert.equal(id, 'b');
    assert.equal(token, 'b-token');
    assert.equal(applied, true);
    return { ...inactive.state, generation: 1, text: 'new B' };
  };
  await h.sync.reloadExternal({ ...h.event, id: 'b' }, false);
  assert.deepEqual(order, ['capture A', 'sync A', 'reserve B']);
  assert.equal(h.c.session, active);
  assert.equal(active.history.text, 'A last keystroke');
  assert.equal(active.history.canUndo, true);
  assert.equal(inactive.state.generation, 1);
});

test('Keep ignores exact-version replay but allows newer versions without altering content baseline', () => {
  const h = harness();
  h.sync.notices.set('a', h.event);
  h.sync.retainExternalVersion();
  h.sync.queueExternalChange(h.event);
  assert.equal(h.sync.pending.size, 0);
  assert.equal(h.sync.notices.size, 0);
  assert.equal(h.owner.cleanText, 'raw');
  assert.equal(h.owner.history.text, 'raw');
  h.sync.queueExternalChange({ ...h.event, version: 2 });
  assert.equal(h.sync.pending.get('a').version, 2);
  assert.equal(h.sync.retained.size, 0);
});

test('Keep suppression is scoped to document generation and bounded to twenty entries', () => {
  const h = harness();
  for (let i = 0; i < 21; i++) {
    h.c.documentState = { id: String(i) };
    h.sync.notices.set(String(i), { ...h.event, id: String(i) });
    h.sync.retainExternalVersion();
  }
  assert.equal(h.sync.retained.size, 20);
  assert.equal(h.sync.retained.has('0'), false);
  h.sync.queueExternalChange({ ...h.event, id: '20', generation: 1 });
  assert.equal(h.sync.pending.get('20').generation, 1);
  assert.equal(h.sync.retained.has('20'), false);
});

test('render failure restores local snapshot and cancels reservation without accepting new baseline', async () => {
  const h = harness();
  h.c.applyExternalDocument = () => { throw Error('render failed'); };
  await h.sync.reloadExternal(h.event, false);
  assert.equal(h.owner.state.generation, 0);
  assert(h.calls.some(c => c[0] === 'restore'));
  assert(h.calls.some(c => c[0] === 'finish' && c[1] === false));
  assert(!h.calls.some(c => c[0] === 'finish' && c[1] === true));
});

test('uncertain applied acknowledgement retries once and retains editing lock', async () => {
  const h = harness();
  let n = 0;
  h.c.desktop.externalFinish = async () => { n++; throw Error('transport'); };
  await h.sync.reloadExternal(h.event, false);
  assert.equal(n, 2);
  assert.equal(h.sync.isUncertain(), true);
  assert.equal(h.c.operation, true);
  assert(!h.calls.some(c => c[0] === 'lock' && c[1] === false));
  assert(!h.calls.some(c => c[0] === 'restore'));
});

test('old generation and closed-tab notifications cannot reload current sessions', async () => {
  const h = harness();
  h.sync.pending.set('a', { ...h.event, generation: 9 });
  h.sync.pending.set('closed', { ...h.event, id: 'closed' });
  await h.sync.drainExternalChanges();
  assert.equal(h.sync.pending.size, 0);
  assert.deepEqual(h.calls, []);
});

test('uncertain acknowledgement exposes exact-token retry without applying content twice', async () => {
  const h = harness();
  let n = 0;
  h.c.desktop.externalFinish = async (id, token, applied) => {
    assert.equal(id, 'a');
    assert.equal(token, 't');
    assert.equal(applied, true);
    if (++n < 3) throw Error('transport');
    return { ...h.owner.state, generation: 1 };
  };
  await h.sync.reloadExternal(h.event, false);
  assert.equal(typeof h.sync.getRetry(), 'function');
  await h.sync.retryUncertain();
  assert.equal(n, 3);
  assert.equal(h.calls.filter(c => c[0] === 'apply').length, 1);
  assert.equal(h.owner.state.generation, 1);
  assert.equal(h.sync.isUncertain(), false);
  assert.equal(h.c.operation, false);
});

test('persistent display restoration failure keeps lock and reservation until explicit retry', async () => {
  const h = harness();
  h.c.applyExternalDocument = () => { throw Error('render'); };
  let failed = true;
  h.c.restoreExternalSnapshot = () => { if (failed) throw Error('restore'); };
  await h.sync.reloadExternal(h.event, false);
  assert.equal(h.sync.isUncertain(), true);
  assert.equal(h.c.operation, true);
  assert(!h.calls.some(c => c[0] === 'finish'));
  failed = false;
  await h.sync.retryUncertain();
  assert(h.calls.some(c => c[0] === 'finish' && c[1] === false));
  assert.equal(h.sync.isUncertain(), false);
});

test('newer notifications coalesce and unchanged clears only notices, not a content baseline', () => {
  const h = harness();
  h.sync.queueExternalChange(h.event);
  h.sync.queueExternalChange({ ...h.event, version: 3 });
  h.sync.queueExternalChange({ ...h.event, version: 2 });
  assert.equal(h.sync.pending.get('a').version, 3);
  h.sync.queueExternalChange({ ...h.event, version: 4, status: 'unchanged' });
  assert.equal(h.sync.pending.size, 0);
  assert.equal(h.owner.history.text, 'raw');
});

test('inactive candidate replacement is text-only and does not construct editor DOM or activate it', () => {
  const start = renderer.search(/^function applyExternalDocument\(/m);
  assert(start >= 0);
  const rest = renderer.slice(start);
  const end = rest.slice(1).search(/\n(?:async )?function /);
  const def = end < 0 ? rest : rest.slice(0, end + 1);
  const context = {
    documentState: { id: 'a' },
    session: { state: { id: 'a' } },
    MdDocHistory: history,
    isRaw: s => ['txt', 'c', 'h', 'json'].includes(s?.kind),
  };
  vm.createContext(context);
  vm.runInContext(def, context);
  const inactive = { state: { id: 'b' }, history: history.create('before') };
  context.applyExternalDocument({ id: 'b', kind: 'txt', text: 'x\r\ny\r', readOnly: true }, inactive, null, null);
  assert.equal(inactive.history.text, 'x\ny\n');
  assert.equal(inactive.state.text, 'x\r\ny\r');
  assert.equal(context.documentState.id, 'a');
  assert.equal(inactive.history.canUndo, false);
});
