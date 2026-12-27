'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { extractMathPlaceholders, resolveExportImageUrl } = require('../src/ui/export-pipeline');

const root = path.resolve(__dirname, '..');

function loadCm6BundleHelpers() {
  const code = fs.readFileSync(path.join(root, 'src', 'ui', 'vendor', 'cm6-editor.bundle.js'), 'utf8');
  const nav = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0', platform: 'Win32', vendor: 'Google Inc.' };
  const doc = {
    createElement: () => ({ style: {}, setAttribute() {}, append() {} }),
    getElementById: () => null,
    head: { appendChild() {}, insertBefore() {} },
    documentElement: { style: {} },
  };
  const win = { navigator: nav, document: doc, URL, console, getComputedStyle: () => ({}) };
  const ctx = {
    window: win,
    document: doc,
    navigator: nav,
    URL,
    console,
    setTimeout,
    clearTimeout,
    getComputedStyle: () => ({}),
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  win.window = win;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx.window.MdDocCM6;
}

test('strictMermaidConfig enforces securityLevel strict, htmlLabels/imageLabels false, 16px base font and locked secure keys', () => {
  const cm6 = loadCm6BundleHelpers();
  const light = cm6.strictMermaidConfig(false);
  const dark = cm6.strictMermaidConfig(true);
  for (const cfg of [light, dark]) {
    assert.equal(cfg.theme, 'base');
    assert.equal(cfg.securityLevel, 'strict');
    assert.equal(cfg.htmlLabels, false);
    assert.equal(cfg.imageLabels, false);
    assert.equal(cfg.flowchart.htmlLabels, false);
    assert.equal(cfg.fontSize, 16);
    assert.equal(cfg.flowchart.wrappingWidth, 210);
    assert.equal(cfg.startOnLoad, false);
    assert.equal(cfg.suppressErrorRendering, false);
    assert.equal(cfg.maxTextSize, 50000);
    assert.equal(cfg.maxEdges, 1000);
    for (const key of ['securityLevel', 'htmlLabels', 'imageLabels', 'linkSchemes', 'themeCSS', 'themeVariables', 'suppressErrorRendering']) {
      assert(cfg.secure.includes(key), 'Missing secure lock: ' + key);
    }
  }
  assert.equal(light.themeVariables.darkMode, false);
  assert.equal(dark.themeVariables.darkMode, true);
  assert.notEqual(light.themeVariables.primaryColor, dark.themeVariables.primaryColor);
});

test('resolveSafeLocalImageUrl and export resolveExportImageUrl block mddoc://app/*, cross-tab UUIDs, SVG data URIs, traversal and remote URLs', () => {
  const cm6 = loadCm6BundleHelpers();
  const base = 'mddoc://doc/01234567-89ab-cdef-0123-456789abcdef/';
  for (const fn of [cm6.resolveSafeLocalImageUrl, (src, b) => resolveExportImageUrl(src, b, URL)]) {
    assert.equal(fn('note.assets/pic.png', base).ok, true);
    assert.equal(fn('Engineering%231.assets/img.webp', base).ok, true);
    assert.equal(fn('data:image/png;base64,AA==', base).ok, true);
    assert.equal(fn('DATA:image/jpeg;base64,AA==', base).ok, true);

    for (const bad of [
      'https://example.com/tracker.png',
      'http://localhost/x.png',
      'file:///C:/secret.png',
      'javascript:alert(1)',
      'data:image/svg+xml,<svg onload=alert(1)>',
      'data:text/html,<script>alert(1)</script>',
      '../other.png',
      'a/../../escape.png',
      'a\\b.png',
      '/abs.png',
      'mddoc://doc/ffffffff-ffff-ffff-ffff-ffffffffffff/steal.png',
      'mddoc://app/index.html',
      'mddoc://app/renderer.js',
      'mddoc://app/icon.png',
      'note.assets/script.svg',
      'note.assets/readme.txt',
      '',
    ]) {
      assert.equal(fn(bad, base).ok, false, 'Must reject: ' + bad);
    }
    assert.equal(fn('pic.png', 'mddoc://doc/not-a-uuid/').ok, false);
  }
});

test('extractMathPlaceholders isolates block and inline math while protecting fenced, blockquote-fenced, indented and inline code', () => {
  const input = [
    'Inline $E = mc^2$ and `$not_math$` and escaped \\$5.',
    '',
    '    const indented = "$not_indented$";',
    '',
    '> ```js',
    '> const quoted = "$not_quoted$";',
    '> ```',
    '',
    '```js',
    'const x = "$not_math$";',
    '$$',
    'not block math',
    '$$',
    '```',
    '',
    '$$',
    'x_{k+1} = A x_k + B u_k',
    '$$',
    '',
    '$$a^2 + b^2 = c^2$$',
  ].join('\n');

  const res = extractMathPlaceholders(input, 'TOK_');
  assert.equal(res.items.length, 3);
  assert.deepEqual(res.items[0], { display: false, tex: 'E = mc^2' });
  assert.deepEqual(res.items[1], { display: true, tex: 'x_{k+1} = A x_k + B u_k' });
  assert.deepEqual(res.items[2], { display: true, tex: 'a^2 + b^2 = c^2' });
  assert(res.text.includes('`$not_math$`'));
  assert(res.text.includes('const indented = "$not_indented$";'));
  assert(res.text.includes('const quoted = "$not_quoted$";'));
  assert(res.text.includes('const x = "$not_math$";'));
  assert(res.text.includes('TOK_INLINE0END'));
  assert(res.text.includes('TOK_BLOCK1END'));
  assert(res.text.includes('TOK_BLOCK2END'));
});

test('package.json excludes @mermaid-js and @types dead bloat from app.asar', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const files = pkg.build.files;
  assert(files.includes('!node_modules/@mermaid-js/**'));
  assert(files.includes('!node_modules/@types/**'));
  assert(files.includes('!node_modules/undici-types/**'));
});

test('export image URL validator rejects raw mddoc authority spoofing (userinfo/port/host) even if URL strips them', () => {
  const { resolveExportImageUrl } = require('../src/ui/export-pipeline');
  const id = '12345678-1234-4123-8123-123456789abc';
  const base = `mddoc://doc/${id}/`;
  assert.equal(resolveExportImageUrl(base + 'ok.png', base).ok, true);
  assert.equal(resolveExportImageUrl(`mddoc://user@doc/${id}/ok.png`, base).ok, false);
  assert.equal(resolveExportImageUrl(`mddoc://doc:123/${id}/ok.png`, base).ok, false);
  assert.equal(resolveExportImageUrl(`//user@doc/${id}/ok.png`, base).ok, false);
  assert.equal(resolveExportImageUrl(`//doc:123/${id}/ok.png`, base).ok, false);
  assert.equal(resolveExportImageUrl(`/abs/ok.png`, base).ok, false);
  assert.equal(resolveExportImageUrl(`\\\\server\\share\\ok.png`, base).ok, false);
  assert.equal(resolveExportImageUrl(`mddoc://doc.evil/${id}/ok.png`, base).ok, false);
  assert.equal(resolveExportImageUrl('mddoc://app/index.html', base).ok, false);
  assert.equal(resolveExportImageUrl(base + '%GG.png', base).ok, false);
  assert.equal(resolveExportImageUrl('custom:foo.png', base).ok, false);
});
