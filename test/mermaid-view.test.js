'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const mermaidView = require('../src/ui/mermaid-view');

function makeStyle(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get minWidth() { return map.get('min-width') || ''; },
    set minWidth(v) { map.set('min-width', String(v)); },
    get height() { return map.get('height') || ''; },
    set height(v) { map.set('height', String(v)); },
    get maxWidth() { return map.get('max-width') || ''; },
    set maxWidth(v) { map.set('max-width', String(v)); },
    removeProperty(name) { map.delete(name); },
  };
}

function makeSvg({ width, theme }) {
  const fill = theme === 'dark' ? '#303831' : theme === 'light' ? '#f6f7f5' : '';
  return {
    nodeType: 1,
    tagName: 'svg',
    viewBox: { baseVal: { width, height: 200 } },
    style: makeStyle(),
    querySelector: sel => (sel === 'style' && fill ? { textContent: `.node rect{fill:${fill};}` } : null),
    closest: sel => (sel.includes('language-mermaid') ? {} : null),
  };
}

test('fitDiagram keeps diagrams responsive without forcing horizontal overflow min-width', () => {
  const wideSvg = makeSvg({ width: 1800, theme: 'light' });
  wideSvg.style.minWidth = '1200px';
  assert.equal(mermaidView.fitDiagram(wideSvg), 1800);
  assert.equal(wideSvg.style.minWidth, '');
  assert.equal(wideSvg.style.height, 'auto');

  const attrSvg = { getAttribute: name => (name === 'viewBox' ? '0 0 1400 180' : null), style: makeStyle() };
  assert.equal(mermaidView.fitDiagram(attrSvg), 1400);
  assert.equal(attrSvg.style.height, 'auto');
});

test('refreshTheme skips plain documents without triggering lazy Mermaid load', () => {
  const calls = [];
  const scope = { querySelectorAll: () => [] };
  const vditor = { mermaidRender: (...args) => calls.push(args) };
  assert.equal(mermaidView.refreshTheme(scope, 'mddoc://cdn', true, vditor), false);
  assert.deepEqual(calls, []);
});

test('refreshTheme renders only non-callout preview containers and never touches source nodes', () => {
  const sourceCode = { textContent: '\u200bflowchart LR\n A --> B\n' };
  const block = {
    hasAttribute: () => false,
    querySelector: sel => (sel === 'pre.vditor-ir__marker--pre code' ? sourceCode : null),
  };
  const preview = { kind: 'preview-container' };
  const attrs = new Map([['data-processed', 'true']]);
  const previewEl = {
    textContent: '<svg>old</svg>',
    querySelector: () => makeSvg({ width: 600, theme: 'light' }),
    removeAttribute: name => attrs.delete(name),
    closest: sel => {
      if (sel === '.vditor-ir__marker--pre' || sel === '[data-mddoc-callout]') return null;
      if (sel === '.vditor-ir__preview') return preview;
      if (sel === '[data-type="code-block"]') return block;
      return null;
    },
  };
  const calloutEl = {
    textContent: '<svg>callout</svg>',
    querySelector: () => makeSvg({ width: 600, theme: 'light' }),
    removeAttribute: () => { throw Error('Must never reset callout mermaid'); },
    closest: sel => (sel === '[data-mddoc-callout]' ? { kind: 'callout' } : null),
  };
  const calls = [];
  const scope = {
    kind: 'editor-root',
    querySelectorAll: sel => (sel.includes('data-processed="true"') ? [previewEl, calloutEl] : []),
  };
  const vditor = { mermaidRender: (...args) => calls.push(args) };

  assert.equal(mermaidView.refreshTheme(scope, 'mddoc://cdn', true, vditor), true);
  assert.equal(attrs.has('data-processed'), false);
  assert.equal(previewEl.textContent, 'flowchart LR\n A --> B\n');
  assert.equal(sourceCode.textContent, '\u200bflowchart LR\n A --> B\n');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], preview);
  assert.notEqual(calls[0][0], scope);
  assert.equal(calls[0][1], 'mddoc://cdn');
  assert.equal(calls[0][2], 'dark');
});

test('observe fits newly inserted diagrams, reconciles stale theme renders with retry bound, and disposes cleanly', () => {
  let observerCallback = null;
  let disconnected = false;
  const timers = [];
  class FakeObserver {
    constructor(cb) { observerCallback = cb; }
    observe() {}
    disconnect() { disconnected = true; }
  }
  const sourceCode = { textContent: 'flowchart LR\n A --> B\n' };
  const block = {
    hasAttribute: () => false,
    querySelector: sel => (sel === 'pre.vditor-ir__marker--pre code' ? sourceCode : null),
  };
  const preview = { kind: 'preview' };
  let processed = true;
  let currentSvg = makeSvg({ width: 1500, theme: 'light' });
  const previewEl = {
    textContent: '',
    classList: { contains: c => c === 'language-mermaid' },
    querySelector: sel => (sel === 'svg' ? currentSvg : null),
    removeAttribute: name => { if (name === 'data-processed') processed = false; },
    closest: sel => {
      if (sel === '.vditor-ir__marker--pre' || sel === '[data-mddoc-callout]') return null;
      if (sel === '.vditor-ir__preview') return preview;
      if (sel === '[data-type="code-block"]') return block;
      return null;
    },
  };
  const scope = {
    ownerDocument: {
      defaultView: {
        MutationObserver: FakeObserver,
        setTimeout: fn => { timers.push(fn); return timers.length; },
        clearTimeout: id => { timers[id - 1] = null; },
      },
    },
    querySelector: () => previewEl,
    querySelectorAll: sel => {
      if (sel.includes('data-processed="true"')) return processed ? [previewEl] : [];
      if (sel.includes('svg')) return [currentSvg];
      return [];
    },
  };
  const calls = [];
  const vditor = { mermaidRender: (...args) => calls.push(args) };

  const controller = mermaidView.observe(scope);
  assert.equal(currentSvg.style.height, 'auto');

  // Rapid toggle: light -> dark (clears processed), then dark -> light before dark finishes.
  assert.equal(controller.refreshTheme('mddoc://cdn', true, vditor), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2], 'dark');
  assert.equal(controller.refreshTheme('mddoc://cdn', false, vditor), false);

  // Stale dark SVG arrives late from the first async render; observer fits it and reconciles back to light.
  processed = true;
  currentSvg = makeSvg({ width: 1600, theme: 'dark' });
  observerCallback([{ target: previewEl, addedNodes: [currentSvg] }]);
  assert.equal(currentSvg.style.height, 'auto');
  assert.equal(timers.filter(Boolean).length, 1);
  timers.shift()();
  assert.equal(calls.length, 2);
  assert.equal(calls[1][2], 'light');

  // Even if stale renders keep arriving, reconciliation stops at MAX_RECONCILE_RETRIES.
  for (let i = 0; i < 4; i++) {
    processed = true;
    currentSvg = makeSvg({ width: 1600, theme: 'dark' });
    observerCallback([{ target: previewEl, addedNodes: [currentSvg] }]);
    while (timers.length) { const fn = timers.shift(); if (fn) fn(); }
  }
  assert.equal(calls.length, 1 + mermaidView.MAX_RECONCILE_RETRIES);

  controller.dispose();
  assert.equal(disconnected, true);
});

test('observe reads live theme and busy state so source-mode toggles never revert fresh diagrams', () => {
  let observerCallback = null;
  const timers = [];
  class FakeObserver {
    constructor(cb) { observerCallback = cb; }
    observe() {}
    disconnect() {}
  }
  const sourceCode = { textContent: 'pie\n "A" : 60\n "B" : 40\n' };
  const block = {
    hasAttribute: () => false,
    querySelector: sel => (sel === 'pre.vditor-ir__marker--pre code' ? sourceCode : null),
  };
  const preview = { kind: 'preview' };
  let currentSvg = makeSvg({ width: 500, theme: 'light' });
  const previewEl = {
    textContent: '',
    classList: { contains: c => c === 'language-mermaid' },
    querySelector: sel => (sel === 'svg' ? currentSvg : null),
    removeAttribute() {},
    closest: sel => {
      if (sel === '.vditor-ir__marker--pre' || sel === '[data-mddoc-callout]') return null;
      if (sel === '.vditor-ir__preview') return preview;
      if (sel === '[data-type="code-block"]') return block;
      return null;
    },
  };
  const scope = {
    ownerDocument: {
      defaultView: {
        MutationObserver: FakeObserver,
        setTimeout: fn => { timers.push(fn); return timers.length; },
        clearTimeout: id => { timers[id - 1] = null; },
      },
    },
    querySelector: () => previewEl,
    querySelectorAll: sel => (sel.includes('data-processed="true"') ? [previewEl] : []),
  };
  let liveTheme = 'dark';
  let busy = false;
  const calls = [];
  const vditor = { mermaidRender: (...args) => calls.push(args) };
  const controller = mermaidView.observe(scope, { getTheme: () => liveTheme, isBusy: () => busy });

  // First refresh happens in dark mode.
  assert.equal(controller.refreshTheme('mddoc://cdn', true, vditor), true);
  assert.equal(calls.length, 1);

  // User switches to light while in source mode (refreshTheme not called), then re-hydrates rich DOM.
  liveTheme = 'light';
  currentSvg = makeSvg({ width: 500, theme: 'light' });
  observerCallback([{ target: previewEl, addedNodes: [currentSvg] }]);
  assert.equal(timers.filter(Boolean).length, 0);
  assert.equal(calls.length, 1);

  // While busy (e.g. export running), stale SVG arrival must not schedule reconcile.
  liveTheme = 'dark';
  busy = true;
  observerCallback([{ target: previewEl, addedNodes: [currentSvg] }]);
  assert.equal(timers.filter(Boolean).length, 0);

  // detectSvgTheme recognizes textColor-only themes such as pie charts.
  assert.equal(mermaidView.detectSvgTheme({ querySelector: () => ({ textContent: 'text{fill:#e4e8e0}' }) }), 'dark');
  assert.equal(mermaidView.detectSvgTheme({ querySelector: () => ({ textContent: 'text{fill:#242926}' }) }), 'light');
  controller.dispose();
});

test('sanitizeSvgDataUrl enforces SVG sanitization and clampZoom bounds zoom levels', () => {
  const safePurify = { sanitize: html => html.replace(/<script[\s\S]*?<\/script>/g, '') };
  const url = mermaidView.sanitizeSvgDataUrl({ outerHTML: '<svg viewBox="0 0 100 50"><script>alert(1)</script><rect/></svg>' }, safePurify);
  assert.ok(url && url.startsWith('data:image/svg+xml;charset=utf-8,'));
  assert.ok(!decodeURIComponent(url).includes('<script'));
  assert.equal(mermaidView.sanitizeSvgDataUrl({ outerHTML: '<div>not svg</div>' }, safePurify), null);
  assert.equal(mermaidView.sanitizeSvgDataUrl({ outerHTML: '<svg/>' }, null), null);

  assert.equal(mermaidView.clampZoom(0.1), mermaidView.ZOOM_MIN);
  assert.equal(mermaidView.clampZoom(10), mermaidView.ZOOM_MAX);
  assert.equal(mermaidView.clampZoom(1.25), 1.25);
  assert.equal(mermaidView.clampZoom(NaN), 1);
});
