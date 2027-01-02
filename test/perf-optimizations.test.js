'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

test('vendor build prepares CM6 bundle, highlight.js, Mermaid, and WOFF2-only KaTeX fonts', () => {
  const vendor = path.join(root, 'src', 'ui', 'vendor');
  assert(fs.existsSync(vendor), 'Run npm run build before vendor checks');
  assert.equal(fs.existsSync(path.join(vendor, 'vditor')), false, 'vditor directory must be removed');
  for (const kept of [
    'cm6-editor.bundle.js',
    'purify.min.js',
    'markdown-it.min.js',
    'hljs/highlight.min.js',
    'hljs/github.min.css',
    'hljs/github-dark.min.css',
    'katex/katex.min.js',
    'katex/katex.min.css',
    'mermaid/mermaid.min.js',
  ]) {
    assert.equal(fs.existsSync(path.join(vendor, kept)), true, kept + ' should be present');
  }
  const fontFiles = fs.readdirSync(path.join(vendor, 'katex', 'fonts'));
  assert.equal(fontFiles.length, 20);
  assert(fontFiles.every(name => name.endsWith('.woff2')));
  const katexCss = fs.readFileSync(path.join(vendor, 'katex', 'katex.min.css'), 'utf8');
  const refs = [...katexCss.matchAll(/url\(([^)]+)\)/g)].map(m => m[1]);
  assert.equal(refs.length, 20);
  for (const ref of refs) {
    assert(ref.endsWith('.woff2'), 'Unexpected non-woff2 font ref: ' + ref);
    assert(fs.existsSync(path.join(vendor, 'katex', ref)), 'Missing font file: ' + ref);
  }
});

test('cssForExport recovers after failure, omits KaTeX when not requested, and caches math CSS separately', async () => {
  const { create } = require('../src/ui/export-pipeline');
  let failCallout = true, failKatex = true;
  const fetched = [];
  const pipeline = create({
    URL,
    cdn: 'mddoc://app/vendor/vditor',
    fetch: async url => {
      fetched.push(url);
      if (url.endsWith('/callout.css') && failCallout) return { ok: false };
      if (url.includes('katex.min.css')) {
        if (failKatex) return { ok: false };
        return { ok: true, text: async () => '.katex{src:url(fonts/KaTeX_Main-Regular.woff2)}' };
      }
      return { ok: true, text: async () => `/* ${url} */\n` };
    },
    dataUrl: async url => 'data:font/woff2;base64,TEST_' + path.basename(url),
  });

  await assert.rejects(pipeline.cssForExport(), /提示块导出样式无法读取/);
  failCallout = false;
  const plainCss = await pipeline.cssForExport(false);
  assert(!plainCss.includes('.katex'));
  assert(!plainCss.includes('KaTeX_Main-Regular'));

  const fetchedBeforeCache = fetched.length;
  const cachedPlain = await pipeline.cssForExport(false);
  assert.equal(cachedPlain, plainCss);
  assert.equal(fetched.length, fetchedBeforeCache);

  await assert.rejects(pipeline.cssForExport(true), /数学公式导出样式无法读取/);
  failKatex = false;
  const mathCss = await pipeline.cssForExport(true);
  assert(mathCss.includes('.katex'));
  assert(mathCss.includes('data:font/woff2;base64,TEST_KaTeX_Main-Regular.woff2'));
});

test('cssForExport deduplicates repeated urls, fetches concurrently, and avoids $-pattern substitution hazards', async () => {
  const { create } = require('../src/ui/export-pipeline');
  const calls = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const pipeline = create({
    URL,
    cdn: 'mddoc://app/vendor',
    fetch: async url => {
      if (url.endsWith('/katex/katex.min.css')) {
        return {
          ok: true,
          text: async () => '.a{src:url(fonts/a.woff2)} .b{src:url(fonts/a.woff2)} .c{src:url(fonts/b.woff2)}',
        };
      }
      return { ok: true, text: async () => '' };
    },
    dataUrl: async url => {
      calls.push(path.basename(url));
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise(resolve => setTimeout(resolve, 15));
      inFlight--;
      return 'data:font/woff2;base64,OK$&_' + path.basename(url);
    },
  });

  const css = await pipeline.cssForExport(true);
  assert.deepEqual(calls.sort(), ['a.woff2', 'b.woff2']);
  assert.equal(maxInFlight, 2);
  assert.equal(css.split('data:font/woff2;base64,OK$&_' + 'a.woff2').length - 1, 2);
  assert(css.includes('data:font/woff2;base64,OK$&_' + 'b.woff2'));
});

test('prepareExport deduplicates image urls, caps concurrency at 6, and handles DATA: case-insensitively', async () => {
  const { create } = require('../src/ui/export-pipeline');
  const imageCalls = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const imgs = [
    ...Array.from({ length: 8 }, (_, i) => ({
      alt: 'img' + i,
      src: i < 2 ? 'a.png' : `img-${i}.png`,
      getAttribute(name) { return name === 'src' ? this.src : null; },
      replaceWith(node) { this.replacedWith = node; },
    })),
    {
      alt: 'upperData',
      src: 'DATA:image/png;base64,AA==',
      getAttribute(name) { return name === 'src' ? this.src : null; },
      replaceWith(node) { this.replacedWith = node; },
    },
    {
      alt: 'missingImg',
      src: 'fail.png',
      getAttribute(name) { return name === 'src' ? this.src : null; },
      replaceWith(node) { this.replacedWith = node; },
    },
  ];
  const stage = {
    innerHTML: '',
    replaceChildren() { this.innerHTML = ''; },
    querySelectorAll(selector) { return selector === 'img' ? imgs : []; },
  };
  const pipeline = create({
    URL,
    querySelector: s => { assert.equal(s, '#export-stage'); return stage; },
    document: { createElement: () => ({ textContent: '' }), createTextNode: text => ({ textContent: text }) },
    cdn: 'mddoc://app/vendor',
    getCurrentText: () => '# doc',
    getDocumentState: () => ({ kind: 'markdown', imageBase: 'mddoc://doc/00000000-0000-0000-0000-000000000001/' }),
    isRaw: () => false,
    markdownit: () => () => ({ render: () => '<h1>doc</h1>' }),
    MdDocCalloutMarkdown: () => ({ install: md => md }),
    MdDocCM6: () => ({}),
    MdDocTables: () => ({ apply() {} }),
    DOMPurify: () => ({ sanitize: html => html }),
    cssForExport: async () => 'css',
    dataUrl: async href => {
      const name = path.basename(href);
      imageCalls.push(name);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise(resolve => setTimeout(resolve, 15));
      inFlight--;
      if (name === 'fail.png') throw new Error('missing');
      return 'data:image/png;base64,' + name;
    },
  });

  await pipeline.prepareExport();
  assert.equal(imageCalls.length, 8); // 7 unique img-i/a + 1 fail.png; DATA: skipped and duplicate a.png deduplicated
  assert(maxInFlight <= 6 && maxInFlight >= 2, `unexpected concurrency ${maxInFlight}`);
  assert.equal(imgs[0].src, 'data:image/png;base64,a.png');
  assert.equal(imgs[1].src, 'data:image/png;base64,a.png');
  assert.equal(imgs[8].src, 'DATA:image/png;base64,AA==');
  assert.equal(imgs[9].replacedWith.textContent, '[图片不可用：missingImg]');

  const { mapConcurrent } = require('../src/ui/export-pipeline');
  assert.deepEqual(await mapConcurrent([1, 2, 3], 0, async x => x * 2), [2, 4, 6]);
  assert.deepEqual(await mapConcurrent([1, 2], NaN, async x => x + 1), [2, 3]);
});

test('help destroy invalidates pending async open even if native dialog was already closed', async () => {
  const { create } = require('../src/ui/help');
  let resolveHelp;
  const fakeDialog = {
    open: false,
    dataset: {},
    setAttribute() {},
    append() {},
    addEventListener() {},
    showModal() { this.open = true; },
    close() { this.open = false; },
    remove() {},
  };
  const makeNode = tag => ({
    tag, style: {}, dataset: {}, className: '', textContent: '', hidden: false,
    setAttribute() {}, append() {}, replaceChildren() {}, addEventListener() {}, focus() {},
  });
  const doc = {
    body: { append() {} },
    activeElement: null,
    getSelection: () => null,
    createElement: tag => tag === 'dialog' ? fakeDialog : makeNode(tag),
    createDocumentFragment: () => makeNode('fragment'),
  };
  const help = create({
    document: doc,
    desktop: { help: () => new Promise(r => { resolveHelp = r; }) },
  });
  const opening = help.open('about');
  fakeDialog.open = false;
  help.destroy();
  resolveHelp({ title: 'About', text: 'Late response' });
  await opening;
  assert.equal(help.isOpen(), false);
});

test('writeRecovery matches active tab by id even when two unnamed drafts have identical text', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8');
  const start = main.indexOf('function writeRecovery(');
  const end = main.indexOf('function recordRecovery(', start);
  assert(start >= 0 && end > start);
  let saved = null;
  const a = { id: 'doc-1', path: null, text: 'same draft', dirty: true, bom: false, eol: '\n', kind: 'markdown' };
  const b = { id: 'doc-2', path: null, text: 'same draft', dirty: true, bom: false, eol: '\n', kind: 'markdown' };
  const context = {
    ...require('../src/document-kind'),
    documents: new Map([[a.id, a], [b.id, b]]),
    doc: b,
    recoveryFile: 'recovery.json',
    atomicWrite(_file, data) { saved = JSON.parse(data); },
    fs: { existsSync: () => false, unlinkSync() {} },
  };
  vm.createContext(context);
  vm.runInContext(main.slice(start, end), context);
  context.writeRecovery();
  assert.equal(saved.active, 1);
  assert.equal(saved.documents.length, 2);
  assert.equal('id' in saved.documents[0], false);
});

test('openWebLink rejects invalid or credential-bearing URLs and prompts only for clean http/https URLs', async () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8');
  const start = main.indexOf('async function openWebLink(');
  const end = main.indexOf('function registerIPC(', start);
  assert(start >= 0 && end > start);
  const opened = [], dialogs = [];
  const context = {
    URL,
    win: {},
    dialog: { showMessageBox: async (_w, opts) => { dialogs.push(opts); return { response: 1 }; } },
    shell: { openExternal: async url => opened.push(url) },
  };
  vm.createContext(context);
  vm.runInContext(main.slice(start, end), context);
  assert.equal(await context.openWebLink('https://user:pass@example.com/a'), false);
  assert.equal(await context.openWebLink('http://['), false);
  assert.equal(await context.openWebLink('file:///C:/a.html'), false);
  assert.equal(await context.openWebLink('http://tauri.localhost/guide.md'), false);
  assert.equal(await context.openWebLink('http://mddoc-doc.localhost/1/a.png'), false);
  assert.equal(await context.openWebLink('http://mddoc-export.localhost/x.html'), false);
  assert.equal(dialogs.length, 0);
  assert.equal(await context.openWebLink('https://example.com/doc'), true);
  assert.deepEqual(opened, ['https://example.com/doc']);
});

test('same-path save hashes the disk file once via precheckedDisk', async () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8');
  const start = main.indexOf('async function authorizeWrite(');
  const end = main.indexOf('function checkCapacity(', start);
  const saveStart = main.indexOf('async function save(');
  const saveEnd = main.indexOf('async function mayLeave(', saveStart);
  assert(start >= 0 && end > start && saveStart >= 0 && saveEnd > saveStart);
  let diskReads = 0, writes = 0;
  const target = path.resolve('sample.md');
  const d = { id: '1', path: target, text: 'new text', original: 'old', dirty: true, bom: false, eol: '\n', kind: 'markdown', diskHash: 'hash-old', generation: 0 };
  const context = {
    ...require('../src/document-kind'),
    ...require('../src/file-utils'),
    documents: new Map([[d.id, d]]),
    doc: d,
    win: {},
    Buffer,
    MAX_DOCUMENT: 12 * 1024 * 1024,
    MAX_SESSION: 48 * 1024 * 1024,
    fs: { existsSync: () => true, realpathSync: p => p },
    path,
    diskState() { diskReads++; return 'hash-old'; },
    atomicWrite() { writes++; },
    monitor: { reconcile() {}, accepted() {} },
    remember() {},
    recordRecovery() {},
    title() {},
    safeDoc: x => x,
  };
  vm.createContext(context);
  vm.runInContext(main.slice(start, end) + '\n' + main.slice(saveStart, saveEnd), context);
  await context.save(false, d);
  assert.equal(writes, 1);
  assert.equal(diskReads, 1);

  // Markdown CRLF + BOM expansion beyond MAX_DOCUMENT is blocked before atomicWrite
  const nearCapDoc = {
    id: '2',
    path: path.resolve('near-cap.md'),
    text: 'a\n'.repeat((12 * 1024 * 1024) / 2),
    original: '',
    dirty: true,
    bom: true,
    eol: '\r\n',
    kind: 'markdown',
    diskHash: 'hash-old',
    generation: 0,
  };
  context.documents.set(nearCapDoc.id, nearCapDoc);
  await assert.rejects(() => context.save(false, nearCapDoc), /编码后的文档超过 12 MB/);
  assert.equal(writes, 1);
});

test('MdDocHistory.record accepts verified single-change delta and falls back safely on mismatch', () => {
  const MdDocHistory = require('../src/ui/document-history');
  const h = MdDocHistory.create('hello world');
  assert.equal(
    h.record('hello brave world', { start: 12, end: 12 }, false, { start: 6, removed: '', inserted: 'brave ' }),
    true
  );
  assert.equal(h.text, 'hello brave world');
  // Mismatched delta hint falls back to exact change() without corruption
  assert.equal(
    h.record('hi brave world', { start: 2, end: 2 }, false, { start: 99, removed: 'bad', inserted: 'wrong' }),
    true
  );
  assert.equal(h.text, 'hi brave world');
  assert.equal(h.undo().text, 'hello brave world');
  assert.equal(h.undo().text, 'hello world');

  // Same-length, matching-first-char prefix drift MUST fall back to exact change() without corrupting undo!
  const h2 = MdDocHistory.create('A111Z');
  assert.equal(
    h2.record('A222X', { start: 5, end: 5 }, false, { start: 4, removed: 'Z', inserted: 'X' }),
    true
  );
  assert.equal(h2.text, 'A222X');
  assert.equal(h2.undo().text, 'A111Z');
});
