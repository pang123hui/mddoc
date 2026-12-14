'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

function createMainHarness(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-exit-resilience-'));
  const handlers = new Map();
  const appEvents = new Map();
  const winEvents = new Map();
  const wcEvents = new Map();
  const sentCommands = [];
  const errorBoxes = [];
  const messageResults = [...(options.messageResults || [])];
  let appQuitCount = 0;
  let appExitCount = 0;
  let winCloseCount = 0;
  let winDestroyed = false;
  let wcDestroyed = false;
  let wcCrashed = false;
  let whenReadyCallback;
  let fsOverride = null;

  class FakeBrowserWindow {
    constructor() {
      FakeBrowserWindow.instance = this;
      this.webContents = {
        mainFrame: { url: 'mddoc://app/index.html' },
        on(name, fn) { wcEvents.set(name, fn); },
        setWindowOpenHandler() {},
        send(channel, ...args) { sentCommands.push({ channel, args }); },
        isDestroyed() { return wcDestroyed; },
        isCrashed() { return wcCrashed; },
      };
    }
    on(name, fn) { winEvents.set(name, fn); }
    setTitle() {}
    show() {}
    close() { winCloseCount++; }
    isDestroyed() { return winDestroyed; }
    async loadURL() {}
  }

  const electron = {
    app: {
      isPackaged: false,
      setPath() {},
      setAppUserModelId() {},
      requestSingleInstanceLock: () => options.singleInstanceLock ?? true,
      exit: () => { appExitCount++; },
      quit: () => { appQuitCount++; },
      whenReady: () => ({ then(fn) { whenReadyCallback = fn; return { catch() {} }; } }),
      on(name, fn) { appEvents.set(name, fn); },
      getVersion: () => '0.3.43',
    },
    BrowserWindow: FakeBrowserWindow,
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    dialog: {
      showMessageBox: async () => {
        if (!messageResults.length) return { response: 1 };
        const next = messageResults.shift();
        return typeof next === 'function' ? next() : { response: next };
      },
      showErrorBox: (title, message) => errorBoxes.push({ title, message }),
      showSaveDialog: async () => ({ canceled: true }),
      showOpenDialog: async () => ({ canceled: true }),
    },
    Menu: {
      getApplicationMenu: () => null,
      setApplicationMenu() {},
      buildFromTemplate: template => template,
    },
    protocol: {
      registerSchemesAsPrivileged() {},
      handle() {},
    },
    session: {
      defaultSession: {
        setPermissionRequestHandler() {},
        setPermissionCheckHandler() {},
        webRequest: { onBeforeRequest() {} },
        on() {},
      },
      fromPartition() { return electron.session.defaultSession; },
    },
    nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) },
    shell: { openExternal: async () => {} },
  };

  const req = createRequire(require.resolve('../src/main.js'));
  const fsProxy = new Proxy(fs, {
    get(target, prop) {
      if (fsOverride && prop in fsOverride) return fsOverride[prop];
      return target[prop];
    },
  });
  const context = {
    require: name => (name === 'electron' ? electron : name === 'node:fs' ? fsProxy : req(name)),
    __dirname: path.dirname(require.resolve('../src/main.js')),
    process: { env: { MDDOC_TEST_DATA: dir, MDDOC_TEST_HIDDEN: '1' }, execPath: process.execPath, argv: [], cwd: () => dir },
    Buffer,
    TextDecoder,
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    Response,
  };
  const source = fs.readFileSync(require.resolve('../src/main.js'), 'utf8');
  vm.createContext(context);
  vm.runInContext(
    source + '\nglobalThis.__exitApi={documents,recoveryFile,monitor,recordRecovery,writeRecovery,closeController,get doc(){return doc;},get busy(){return busy;},set busy(v){busy=v;},get closing(){return closing;},set closing(v){closing=v;},get closeRequested(){return closeRequested;},set closeRequested(v){closeRequested=v;},get rendererReady(){return rendererReady;},set rendererReady(v){rendererReady=v;},get recoveryTimer(){return recoveryTimer;},set recoveryTimer(v){recoveryTimer=v;},get win(){return win;},dispose(){clearTimeout(recoveryTimer);monitor.dispose();}};',
    context
  );
  const api = context.__exitApi;
  t.after(() => {
    api.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  return {
    dir,
    api,
    handlers,
    appEvents,
    winEvents,
    wcEvents,
    sentCommands,
    errorBoxes,
    setFsOverride(next) { fsOverride = next; },
    getCounts: () => ({ appQuitCount, appExitCount, winCloseCount }),
    setState(next) {
      if ('winDestroyed' in next) winDestroyed = next.winDestroyed;
      if ('wcDestroyed' in next) wcDestroyed = next.wcDestroyed;
      if ('wcCrashed' in next) wcCrashed = next.wcCrashed;
    },
    async ready() {
      if (whenReadyCallback) await whenReadyCallback();
    },
    call(name, ...args) {
      const event = {
        sender: api.win.webContents,
        senderFrame: api.win.webContents.mainFrame,
      };
      return handlers.get('mddoc:' + name)(event, ...args);
    },
  };
}

test('secondary single-instance exit skips registering ready window creation', async t => {
  const h = createMainHarness(t, { singleInstanceLock: false });
  assert.equal(h.getCounts().appExitCount, 1);
  await h.ready();
  assert.equal(h.api.win, undefined);
});

test('closing when renderer crashed, destroyed, or not ready uses closeController.completeClose and cleans recovery', async t => {
  for (const mode of ['crashed', 'destroyed', 'not-ready']) {
    const h = createMainHarness(t, { messageResults: [1] });
    await h.ready();
    if (mode === 'crashed') h.setState({ wcCrashed: true });
    else if (mode === 'destroyed') h.setState({ wcDestroyed: true });
    else h.api.rendererReady = false;

    h.api.doc.dirty = true;
    h.api.doc.text = 'unsaved content';
    h.api.writeRecovery();
    assert.equal(fs.existsSync(h.api.recoveryFile), true);

    let prevented = false;
    h.winEvents.get('close')({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(h.sentCommands.length, 0);

    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.api.closing, true);
    assert.equal(h.api.closeRequested, false);
    assert.equal(h.getCounts().winCloseCount, 1);
    assert.equal(fs.existsSync(h.api.recoveryFile), false);

    // Once closing, recordRecovery() must remain a no-op and never recreate recovery.json.
    h.api.recordRecovery();
    assert.equal(h.api.recoveryTimer, undefined);
    assert.equal(fs.existsSync(h.api.recoveryFile), false);
  }
});

test('render-process-gone completes a pending closeRequested without wedging the app', async t => {
  const h = createMainHarness(t, { messageResults: [1] });
  await h.ready();
  await h.call('renderer-ready');
  assert.equal(h.api.rendererReady, true);

  let prevented = false;
  h.winEvents.get('close')({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(h.api.closeRequested, true);
  assert.equal(h.sentCommands[0].args[0], 'close-flush');

  h.wcEvents.get('render-process-gone')();
  assert.equal(h.api.rendererReady, false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.api.closing, true);
  assert.equal(h.getCounts().winCloseCount, 1);
});

test('closeController.completeClose cancels cleanly and surfaces error box if recovery unlink fails', async t => {
  const h = createMainHarness(t);
  await h.ready();
  fs.writeFileSync(h.api.recoveryFile, 'locked');
  h.setFsOverride({
    unlinkSync(file) {
      if (file === h.api.recoveryFile) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      return fs.unlinkSync(file);
    },
  });
  h.api.closeRequested = true;
  const result = await h.api.closeController.completeClose({ fromRenderer: false });
  assert.equal(result.canceled, true);
  assert.equal(h.api.closing, false);
  assert.equal(h.getCounts().winCloseCount, 0);
  assert.equal(h.errorBoxes.length, 1);
  assert.match(h.errorBoxes[0].message, /无法清理恢复草稿/);
});

test('will-quit clears pending recoveryTimer and disposes monitor', async t => {
  const h = createMainHarness(t);
  await h.ready();
  let disposed = false;
  h.api.monitor.dispose = () => { disposed = true; };
  h.api.recordRecovery();
  assert.notEqual(h.api.recoveryTimer, undefined);
  h.appEvents.get('will-quit')();
  assert.equal(h.api.recoveryTimer, undefined);
  assert.equal(disposed, true);
});

test('renderer close-flush notifies closeCancel when blocked or failed and skips flush when session is absent', async () => {
  const source = fs.readFileSync(require.resolve('../src/ui/renderer.js'), 'utf8');
  const start = source.indexOf('async function command(id){');
  const end = source.indexOf('\n(async()=>{const boot=await bootPromise;', start);
  assert.ok(start >= 0 && end > start);
  const fnSource = source.slice(start, end);

  for (const scenario of ['busy-operation', 'flush-throws', 'close-ready-busy', 'no-session']) {
    let cancelCalls = 0;
    let closeReadyCalls = 0;
    let flushCalls = 0;
    const toasts = [];
    const ctx = {
      session: scenario === 'no-session' ? null : { history: { text: 'abc' }, state: {}, cleanText: 'abc', renderedText: 'abc' },
      loading: false,
      documentState: { id: 'doc1', kind: 'markdown' },
      tabs: [],
      sessions: new Map(),
      cleanText: 'abc',
      baseline: null,
      sourceMode: false,
      isRaw: () => false,
      flush: async () => {
        flushCalls++;
        if (scenario === 'flush-throws') throw new Error('请先完成或取消输入法候选，再重试。');
      },
      rememberSession() {},
      renderTabs() {},
      status() {},
      toast: (msg, err) => toasts.push({ msg, err }),
      lineStatus: { remember() {} },
      savedBaseline: () => null,
      $: () => ({ set textContent(_) {}, set title(_) {} }),
      desktop: {
        closeReady: async () => { closeReadyCalls++; return scenario === 'close-ready-busy' ? { busy: true } : true; },
        closeCancel: async () => { cancelCalls++; return true; },
      },
      run: async action => {
        if (scenario === 'busy-operation') return;
        try { await action(); } catch (e) { toasts.push({ msg: e.message, err: true }); }
      },
    };
    vm.createContext(ctx);
    vm.runInContext(fnSource, ctx);
    await ctx.command('close-flush');
    if (scenario === 'busy-operation') {
      assert.equal(flushCalls, 0);
      assert.equal(closeReadyCalls, 0);
      assert.equal(cancelCalls, 1);
    } else if (scenario === 'flush-throws') {
      assert.equal(flushCalls, 1);
      assert.equal(closeReadyCalls, 0);
      assert.equal(cancelCalls, 1);
      assert.match(toasts[0].msg, /输入法候选/);
    } else if (scenario === 'close-ready-busy') {
      assert.equal(flushCalls, 1);
      assert.equal(closeReadyCalls, 1);
      assert.equal(cancelCalls, 1);
    } else {
      assert.equal(flushCalls, 0);
      assert.equal(closeReadyCalls, 1);
      assert.equal(cancelCalls, 0);
    }
  }
});

test('close-cancel resets closeRequested even while main busy is true unless closing', async t => {
  const h = createMainHarness(t);
  await h.ready();
  h.api.closeRequested = true;
  h.api.busy = true;
  assert.equal(await h.call('close-cancel'), true);
  assert.equal(h.api.closeRequested, false);

  h.api.closeRequested = true;
  h.api.closing = true;
  assert.equal(await h.call('close-cancel'), true);
  assert.equal(h.api.closeRequested, true);
});

test('closeController.completeClose falls back to app.quit if win is destroyed during async mayLeave', async t => {
  const h = createMainHarness(t, {
    messageResults: [() => { h.setState({ winDestroyed: true }); return { response: 1 }; }],
  });
  await h.ready();
  h.api.doc.dirty = true;
  h.api.closeRequested = true;
  await h.api.closeController.completeClose({ fromRenderer: false });
  assert.equal(h.api.closing, true);
  assert.equal(h.getCounts().winCloseCount, 0);
  assert.equal(h.getCounts().appQuitCount, 1);
});

test('captureOperationView returns null safely when session is not yet initialized', () => {
  const source = fs.readFileSync(require.resolve('../src/ui/renderer.js'), 'utf8');
  const line = source.split('\n').find(l => l.includes('function captureOperationView('));
  assert.ok(line);
  const ctx = {
    session: null,
    sourceMode: false,
    document: { activeElement: { closest: () => ({ id: 'editor-area' }) } },
    captureSelection() { throw new Error('should not capture selection without session'); },
  };
  vm.createContext(ctx);
  vm.runInContext(line, ctx);
  assert.equal(ctx.captureOperationView(), null);
});

test('debounced async recovery writes recovery.json without blocking and never resurrects after close cleanup', async t => {
  const h = createMainHarness(t, { messageResults: [1] });
  await h.ready();
  h.api.doc.dirty = true;
  h.api.doc.text = 'async debounced draft';
  h.api.recordRecovery();
  assert.equal(fs.existsSync(h.api.recoveryFile), false);
  for (let i = 0; i < 60 && !fs.existsSync(h.api.recoveryFile); i++) {
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal(fs.existsSync(h.api.recoveryFile), true);
  assert.equal(JSON.parse(fs.readFileSync(h.api.recoveryFile, 'utf8')).documents[0].text, 'async debounced draft');

  h.api.doc.text = 'canceled before quit';
  h.api.recordRecovery();
  h.api.closeRequested = true;
  assert.equal(await h.api.closeController.completeClose({ fromRenderer: false }), true);
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.equal(fs.existsSync(h.api.recoveryFile), false);
});

test('will-quit synchronously flushes pending dirty draft when not closing cleanly', async t => {
  const h = createMainHarness(t);
  await h.ready();
  h.api.doc.dirty = true;
  h.api.doc.text = 'urgent quit draft';
  h.api.recordRecovery();
  assert.equal(fs.existsSync(h.api.recoveryFile), false);
  h.appEvents.get('will-quit')();
  assert.equal(h.api.recoveryTimer, undefined);
  assert.equal(fs.existsSync(h.api.recoveryFile), true);
  assert.equal(JSON.parse(fs.readFileSync(h.api.recoveryFile, 'utf8')).documents[0].text, 'urgent quit draft');
});
