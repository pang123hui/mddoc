'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadPrefsHarness(atomicWriteAsyncImpl) {
  const mainSrc = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const varsStart = mainSrc.indexOf('let win,closing=false');
  const prefsStart = mainSrc.indexOf('function storePrefs(');
  const prefsEnd = mainSrc.indexOf('function writeRecovery(');
  const ipcPrefsStart = mainSrc.indexOf("register('preferences',");
  const ipcPrefsEnd = mainSrc.indexOf("register('open-link',");
  const willQuitStart = mainSrc.indexOf("app.on('will-quit',");
  assert(varsStart >= 0 && prefsStart > varsStart && prefsEnd > prefsStart);
  assert(ipcPrefsStart >= 0 && ipcPrefsEnd > ipcPrefsStart && willQuitStart >= 0);

  const handlers = new Map();
  const listeners = new Map();
  const syncWrites = [];
  const context = {
    SIDEBAR_BOUNDS: { minWidth: 180, maxWidth: 480 },
    themeBackgroundColor: t => (t === 'dark' ? '#121212' : '#ffffff'),
    path,
    dataDir: 'C:\\data',
    prefs: { theme: 'light', fontSize: 18, pageWidth: 'wide', recent: [] },
    emptyDocument: () => ({ id: 'doc-1' }),
    documents: new Map(),
    monitor: { dispose() {} },
    recoveryTimer: undefined,
    recoveryWritePending: false,
    recoveryRetryNeeded: false,
    captureWindowState: (_win, base) => ({ changed: true, state: { ...(base || {}), width: 1200 } }),
    atomicWrite: (file, payload) => { syncWrites.push({ file, data: JSON.parse(payload) }); },
    atomicWriteAsync: atomicWriteAsyncImpl,
    register: (name, fn) => handlers.set(name, fn),
    app: { on: (ev, fn) => listeners.set(ev, fn) },
    console: { error() {} },
    setTimeout,
    clearTimeout,
  };
  const varsDecl = mainSrc.slice(varsStart, varsStart + mainSrc.slice(varsStart).indexOf('\n')).replace(/^let /, 'var ');
  vm.createContext(context);
  vm.runInContext(
    varsDecl + '\n' +
    mainSrc.slice(prefsStart, prefsEnd) + '\n' +
    mainSrc.slice(ipcPrefsStart, ipcPrefsEnd) + '\n' +
    mainSrc.slice(willQuitStart),
    context
  );
  context.win = { isDestroyed: () => false, setBackgroundColor() {} };
  context.windowTrackingReady = true;
  return { context, handlers, listeners, syncWrites };
}

test('async preferences queue survives rejected IPC without unhandled rejections or runPrefsAsync starvation', async () => {
  let rejectNext = true;
  const asyncWrites = [];
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const h = loadPrefsHarness(async (file, payload, opts) => {
      if (rejectNext) {
        rejectNext = false;
        throw new Error('EACCES');
      }
      if (opts?.shouldAbort?.()) return false;
      asyncWrites.push(JSON.parse(payload));
      return true;
    });

    await assert.rejects(() => h.handlers.get('preferences')({ fontSize: 22 }), /EACCES/);
    assert.equal(h.context.prefs.fontSize, 18);
    await new Promise(r => setImmediate(r));

    h.context.windowStateDirty = true;
    h.context.runPrefsAsync();
    await new Promise(r => setImmediate(r));
    assert.equal(h.context.windowStateDirty, false);

    const res = await h.handlers.get('preferences')({ fontSize: 20 });
    assert.equal(res.fontSize, 20);
    assert.equal(asyncWrites.length, 2);
    assert.equal(asyncWrites[1].fontSize, 20);

    await new Promise(r => setImmediate(r));
    assert.equal(unhandled.length, 0);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('concurrent remember() aborts are retried without dropping recent files, and flushWindowState saves pending prefs', async () => {
  const asyncWrites = [];
  let rememberedOnce = false;
  const h = loadPrefsHarness(async (_file, payload, opts) => {
    if (!rememberedOnce) {
      rememberedOnce = true;
      h.context.remember('C:\\docs\\a.md');
    }
    if (opts?.shouldAbort?.()) return false;
    asyncWrites.push(JSON.parse(payload));
    return true;
  });

  const saved = await h.handlers.get('preferences')({ theme: 'dark' });
  assert.equal(saved.theme, 'dark');
  assert.deepEqual([...saved.recent], ['C:\\docs\\a.md']);
  assert.equal(h.syncWrites.length, 1);
  assert.equal(asyncWrites.length, 1);
  assert.equal(asyncWrites[0].theme, 'dark');
  assert.deepEqual(asyncWrites[0].recent, ['C:\\docs\\a.md']);

  const h2 = loadPrefsHarness(async () => new Promise(() => {}));
  h2.context.prefs.recent = ['C:\\docs\\keep.md'];
  const pTheme = h2.handlers.get('preferences')({ theme: 'dark' });
  const pClear = h2.handlers.get('clear-recent')();
  assert.equal(typeof pTheme.then, 'function');
  assert.equal(typeof pClear.then, 'function');
  await new Promise(r => setImmediate(r));
  h2.context.closing = true;
  h2.listeners.get('will-quit')();
  assert.equal(h2.syncWrites.length, 1);
  assert.equal(h2.syncWrites[0].data.theme, 'dark');
  assert.deepEqual(h2.syncWrites[0].data.recent, []);
});
