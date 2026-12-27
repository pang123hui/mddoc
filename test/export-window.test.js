'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { createExportService } = require('../src/export-service');

function fixture(mode = {}) {
  const events = {};
  const writes = [];
  const windows = [];
  const createdSessions = [];
  const s = {
    webRequest: { onBeforeRequest(callback) { s.beforeRequest = callback; } },
    protocol: { handle(scheme, handler) { assert.equal(scheme, 'mddoc'); s.handler = handler; } },
    setPermissionRequestHandler() {},
    setPermissionCheckHandler() {},
  };
  let serial = 0;

  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.destroyed = false;
      this.webContents = {
        id: ++serial,
        session: s,
        setWindowOpenHandler(handler) { this.openHandler = handler; },
        on(event, handler) { events[event] = handler; },
        executeJavaScript: async code => (code.includes('scrollHeight') ? (mode.height || 400) : undefined),
        printToPDF: async () => {
          if (mode.hang) return new Promise(() => {});
          if (mode.crash) {
            events['render-process-gone']?.(null, { reason: 'killed' });
            return new Promise(() => {});
          }
          if (mode.print) throw Error('print failed');
          return Buffer.from('PDF');
        },
        capturePage: async () => {
          if (mode.delayedCapture) {
            await new Promise(resolve => setTimeout(resolve, 80));
            return { toPNG: () => Buffer.from('PNG') };
          }
          if (mode.capture) throw Error('capture failed');
          return { toPNG: () => Buffer.from('PNG') };
        },
      };
      windows.push(this);
    }
    async loadURL(url) {
      this.url = url;
      if (mode.load) throw Error('load failed');
      const response = s.handler({ url, method: 'GET' });
      assert.equal(response.status, 200);
      this.html = await response.text();
      this.headers = response.headers;
    }
    setContentSize() {}
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
  }

  const service = createExportService({
    isRawText: require('../src/document-kind').isRawText,
    session: {
      fromPartition(name, options) {
        createdSessions.push({ name, options });
        return s;
      },
    },
    secureSession: () => { s.secured = (s.secured || 0) + 1; },
    BrowserWindow,
    dialog: { showSaveDialog: async () => ({ canceled: !!mode.canceled, filePath: 'result.pdf' }) },
    nativeImage: {},
    fs: { promises: { readFile: async () => Buffer.from('') } },
    getWin: () => ({}),
    path,
    crypto: { randomUUID: () => `token-${serial + 1}` },
    atomicWrite: (file, bytes) => {
      if (mode.write) throw Error('write failed');
      writes.push({ file, bytes });
    },
    imagePath: (dir, src) => path.join(dir, src),
    timeoutMs: mode.timeoutMs || 60000,
    setTimeout,
    clearTimeout,
  });

  return { api: service, s, writes, windows, createdSessions, events, mode };
}

const payload = { html: '<p>complete content</p><img src="data:image/png;base64,AA==">', css: 'p{color:red}' };
const doc = { path: 'synthetic.md' };

test('large export uses a short in-memory capability and revokes the document after success', async () => {
  const f = fixture();
  await f.api.exportDocument('pdf', { ...payload, html: payload.html + 'x'.repeat(3 * 1024 * 1024) }, doc);
  assert.equal(f.windows.length, 1);
  const w = f.windows[0];
  assert(w.url.startsWith('mddoc://export/'));
  assert(w.url.length < 100);
  assert(w.html.length > 3 * 1024 * 1024);
  assert.equal(w.headers.get('cache-control'), 'no-store');
  assert.match(w.headers.get('content-security-policy'), /script-src 'none'/);
  assert.equal(f.api.exportPages.size, 0);
  assert(w.destroyed);
  assert.equal(f.s.handler({ url: w.url, method: 'GET' }).status, 403);
  for (const key of ['sandbox', 'contextIsolation', 'webSecurity']) assert.equal(w.options.webPreferences[key], true);
  assert.equal(w.options.webPreferences.nodeIntegration, false);
  assert.equal(w.options.webPreferences.preload, undefined);
  assert.equal(w.webContents.openHandler().action, 'deny');
  let prevented = false;
  f.events['will-navigate']({ preventDefault() { prevented = true; } });
  assert(prevented);
});

test('export session exposes exactly an active main-frame capability to its owning web contents', () => {
  const f = fixture();
  f.api.getExportSession();
  const url = 'mddoc://export/active';
  const entry = { html: 'private synthetic bytes', csp: "script-src 'none'", webContentsId: 42 };
  f.api.exportPages.set(url, entry);
  const allowed = details => {
    let answer;
    f.s.beforeRequest({ url, method: 'GET', resourceType: 'mainFrame', webContentsId: 42, ...details }, result => {
      answer = !result.cancel;
    });
    return answer;
  };
  assert.equal(allowed({}), true);
  for (const details of [
    { method: 'POST' },
    { resourceType: 'subFrame' },
    { resourceType: 'image' },
    { webContentsId: 43 },
    { url: url + '?other' },
    { url: url + '/../active' },
    { url: 'mddoc://app/icon.png' },
    { url: 'mddoc://doc/123/p.png' },
    { url: 'file:///C:/Windows/win.ini' },
    { url: 'https://example.invalid/tracker' },
    { url: 'blob:mddoc://export/123' },
    { url: 'data:text/html,hello' },
  ]) {
    assert.equal(allowed(details), false, JSON.stringify(details));
  }
  assert(allowed({ url: 'data:image/png;base64,AA==', resourceType: 'image' }));
  assert(allowed({ url: 'data:font/woff2;base64,AA==', resourceType: 'font' }));
  assert.equal(f.s.handler({ url, method: 'POST' }).status, 403);
  assert.equal(f.s.handler({ url: url + '?other', method: 'GET' }).status, 403);
  assert.equal(f.s.handler({ url, method: 'GET' }).status, 200);
  f.api.exportPages.delete(url);
  assert.equal(allowed({}), false);
  assert.equal(f.s.handler({ url, method: 'GET' }).status, 403);
});

test('all export failures and cancel paths release document bytes and windows; retries reuse only session', async () => {
  for (const mode of [{ load: true }, { print: true }, { capture: true }, { write: true }, { height: 17001 }]) {
    const f = fixture(mode);
    const kind = mode.capture || mode.height ? 'png' : 'pdf';
    await assert.rejects(f.api.exportDocument(kind, payload, doc));
    assert.equal(f.api.exportPages.size, 0, JSON.stringify(mode));
    assert(f.windows[0].destroyed);
    Object.keys(mode).forEach(k => delete mode[k]);
    await f.api.exportDocument('pdf', payload, doc);
    assert.equal(f.api.exportPages.size, 0);
    assert(f.windows[1].destroyed);
    assert.equal(f.createdSessions.length, 1);
    assert.equal(f.s.secured, 1);
    assert.equal(f.createdSessions[0].name, 'export');
    assert.equal(f.createdSessions[0].options.cache, false);
  }
  const canceled = fixture({ canceled: true });
  assert.equal(await canceled.api.exportDocument('pdf', payload, doc), null);
  assert.equal(canceled.api.exportPages.size, 0);
  assert.equal(canceled.windows.length, 0);
  assert.equal(canceled.createdSessions.length, 0);
  assert.equal(canceled.writes.length, 0);
});

test('HTML exports still produce a standalone document without creating an export renderer', async () => {
  const f = fixture();
  await f.api.exportDocument('html', payload, doc);
  assert.equal(f.windows.length, 0);
  assert.equal(f.createdSessions.length, 0);
  assert.match(f.writes[0].bytes, /complete content/);
  assert.match(f.writes[0].bytes, /data:image\/png/);
  assert.match(f.writes[0].bytes, /script-src 'none'/);
});

test('export rejects immediately on render-process-gone or timeout and leaves subsequent exports healthy', async () => {
  const crashed = fixture({ crash: true, realTimers: true, timeoutMs: 5000 });
  await assert.rejects(crashed.api.exportDocument('pdf', payload, doc), /意外终止/);
  assert.equal(crashed.api.exportPages.size, 0);
  assert.equal(crashed.windows[0].destroyed, true);
  delete crashed.mode.crash;
  await crashed.api.exportDocument('pdf', payload, doc);
  assert.equal(crashed.windows[1].destroyed, true);
  assert.equal(crashed.writes.length, 1);

  const timedOut = fixture({ hang: true, realTimers: true, timeoutMs: 25 });
  await assert.rejects(timedOut.api.exportDocument('pdf', payload, doc), /导出超时/);
  assert.equal(timedOut.api.exportPages.size, 0);
  assert.equal(timedOut.windows[0].destroyed, true);
  delete timedOut.mode.hang;
  await timedOut.api.exportDocument('pdf', payload, doc);
  assert.equal(timedOut.windows[1].destroyed, true);
  assert.equal(timedOut.writes.length, 1);

  const pngTimeout = fixture({ delayedCapture: true, realTimers: true, timeoutMs: 25 });
  await assert.rejects(pngTimeout.api.exportDocument('png', payload, doc), /导出超时/);
  await new Promise(resolve => setTimeout(resolve, 380));
  assert.equal(pngTimeout.writes.length, 0);
  assert.equal(pngTimeout.windows[0].destroyed, true);
});

test('export service uses atomicWriteAsync with shouldAbort and deduplicates DOCX image processing', async () => {
  const asyncWrites = [];
  const syncWrites = [];
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
  const reencodedBytes = Buffer.from('reencoded');
  let reads = 0;
  let reencodes = 0;
  let sawAbortFn = false;
  let dialogCount = 0;
  const service = createExportService({
    isRawText: require('../src/document-kind').isRawText,
    session: { fromPartition: () => ({ webRequest: { onBeforeRequest() {} }, protocol: { handle() {} } }) },
    secureSession() {},
    BrowserWindow: class {
      constructor() {
        this.destroyed = false;
        this.webContents = {
          id: 1,
          setWindowOpenHandler() {},
          on() {},
          executeJavaScript: async () => 400,
          printToPDF: async () => Buffer.from('PDF'),
        };
      }
      async loadURL() {}
      isDestroyed() { return this.destroyed; }
      destroy() { this.destroyed = true; }
    },
    dialog: { showSaveDialog: async () => ({ canceled: false, filePath: dialogCount++ === 0 ? 'out.docx' : 'out.pdf' }) },
    nativeImage: {
      createFromBuffer: () => ({
        isEmpty: () => false,
        getSize: () => ({ width: 2, height: 2 }),
        toPNG: () => { reencodes++; return reencodedBytes; },
      }),
    },
    fs: { promises: { readFile: async () => { reads++; return pngBytes; } } },
    getWin: () => ({}),
    path,
    crypto,
    atomicWrite: (file, bytes) => syncWrites.push({ file, bytes }),
    atomicWriteAsync: async (file, bytes, opts) => {
      if (file.endsWith('.pdf')) {
        sawAbortFn = typeof opts?.shouldAbort === 'function';
        return false;
      }
      asyncWrites.push({ file, bytes });
      return true;
    },
    imagePath: (dir, src) => path.join(dir, src),
    markdownToDocx: () => async (_text, opts) => {
      const a = await opts.resolveImage('a.png');
      const b = await opts.resolveImage('./a.png');
      assert.equal(a.data, reencodedBytes);
      assert.equal(b.data, reencodedBytes);
      return Buffer.from('DOCX');
    },
  });

  await service.exportDocument('docx', null, { path: 'docs/a.md', text: '![1](a.png) ![2](./a.png)' });
  assert.equal(reads, 1);
  assert.equal(reencodes, 1);
  assert.equal(syncWrites.length, 0);
  assert.equal(asyncWrites.length, 1);
  assert.equal(asyncWrites[0].file, 'out.docx');

  await assert.rejects(() => service.exportDocument('pdf', payload, doc), /导出已取消/);
  assert.equal(sawAbortFn, true);
});

test('HTML export escapes dynamic title and PDF export applies landscape/page-number options', async () => {
  const writes = [];
  const pdfCalls = [];
  let capturedHtml = '';
  const s = {
    webRequest: { onBeforeRequest() {} },
    protocol: { handle(_scheme, handler) { s.handler = handler; } },
    setPermissionRequestHandler() {},
    setPermissionCheckHandler() {},
  };
  class BrowserWindow {
    constructor() {
      this.webContents = {
        id: 1,
        setWindowOpenHandler() {},
        on() {},
        executeJavaScript: async () => undefined,
        printToPDF: async opts => { pdfCalls.push(opts); return Buffer.from('PDF'); },
      };
    }
    async loadURL(url) {
      const response = s.handler({ url, method: 'GET' });
      capturedHtml = await response.text();
    }
    isDestroyed() { return false; }
    destroy() {}
  }
  let pdfOpts = { landscape: false, pageNumbers: false };
  const service = createExportService({
    isRawText: require('../src/document-kind').isRawText,
    session: { fromPartition: () => s },
    secureSession: () => {},
    BrowserWindow,
    dialog: { showSaveDialog: async () => ({ canceled: false, filePath: 'out.html' }) },
    nativeImage: {},
    fs: { promises: { readFile: async () => Buffer.from('') } },
    getWin: () => ({}),
    getPdfOptions: () => pdfOpts,
    path,
    crypto,
    atomicWrite: (file, bytes) => writes.push({ file, bytes }),
    imagePath: (dir, src) => path.join(dir, src),
  });

  await service.exportDocument('html', { html: '<p>ok</p>', css: '', title: '架构 <设计> & "评审"' }, doc);
  assert.match(String(writes[0].bytes), /<title>架构 &lt;设计&gt; &amp; &quot;评审&quot;<\/title>/);

  await service.exportDocument('html', { html: '<p>ok</p>', css: '' }, { path: 'C:\\docs\\Spec_V1.md' });
  assert.match(String(writes[1].bytes), /<title>Spec_V1<\/title>/);

  await service.exportDocument('pdf', payload, doc);
  assert.equal(pdfCalls[0].landscape, false);
  assert.equal(pdfCalls[0].displayHeaderFooter, undefined);
  assert(!capturedHtml.includes('A4 landscape'));

  pdfOpts = { landscape: true, pageNumbers: true };
  await service.exportDocument('pdf', payload, doc);
  assert.equal(pdfCalls[1].landscape, true);
  assert.equal(pdfCalls[1].displayHeaderFooter, true);
  assert.match(pdfCalls[1].footerTemplate, /pageNumber.*totalPages/);
  assert(capturedHtml.includes('@page{size:A4 landscape;margin:15mm 15mm 19mm 15mm}'));
});
