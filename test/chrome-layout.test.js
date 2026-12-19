'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const chrome = require('../src/ui/chrome-layout');

function fakeElement(initialRect = { width: 235 }) {
  const attrs = new Map();
  const listeners = new Map();
  const classSet = new Set();
  return {
    textContent: '',
    title: '',
    hidden: false,
    disabled: false,
    attrs,
    classList: {
      toggle(name, force) {
        const next = force === undefined ? !classSet.has(name) : !!force;
        if (next) classSet.add(name);
        else classSet.delete(name);
        return next;
      },
      add(name) { classSet.add(name); },
      remove(name) { classSet.delete(name); },
      contains(name) { return classSet.has(name); },
    },
    style: new Map(),
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners.has(type)) return;
      listeners.set(type, listeners.get(type).filter(f => f !== fn));
    },
    dispatch(type, event) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    getBoundingClientRect() { return initialRect; },
    setPointerCapture() {},
    hasPointerCapture() { return false; },
    releasePointerCapture() {},
  };
}

function harness({ prefs = { fontSize: 18, pageWidth: 'wide' }, saveFn = async () => {}, innerWidth = 1280 } = {}) {
  const nodes = new Map([
    ['#sidebar', fakeElement({ width: 235 })],
    ['#sidebar-resizer', fakeElement()],
    ['#toggle-sidebar', fakeElement()],
    ['#toggle-sidebar-compact', fakeElement()],
    ['#toggle-header', fakeElement()],
    ['#export-menu', fakeElement()],
    ['#font-size-value', fakeElement()],
    ['#font-smaller', fakeElement()],
    ['#font-larger', fakeElement()],
    ['#page-width', fakeElement()],
  ]);
  const styleProps = new Map();
  const docBody = fakeElement();
  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    body: docBody,
    documentElement: {
      style: {
        setProperty(k, v) { styleProps.set(k, v); },
        removeProperty(k) { styleProps.delete(k); },
      },
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!docListeners.has(type)) return;
      docListeners.set(type, docListeners.get(type).filter(f => f !== fn));
    },
    dispatch(type, event) {
      for (const fn of docListeners.get(type) || []) fn(event);
    },
  };
  const win = {
    innerWidth,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners.has(type)) return;
      winListeners.set(type, winListeners.get(type).filter(f => f !== fn));
    },
    dispatch(type, event) {
      for (const fn of winListeners.get(type) || []) fn(event);
    },
  };
  const frames = [];
  const canceledFrames = [];
  const errors = [];
  let layoutRefreshes = 0;
  let sidebarRectReads = 0;
  nodes.get('#sidebar').getBoundingClientRect = () => {
    sidebarRectReads++;
    return { width: 235 };
  };
  const controller = chrome.create({
    $: s => nodes.get(s) || null,
    doc,
    win,
    getPreferences: () => prefs,
    savePreferences: saveFn,
    scheduleLineStatus() {},
    onLayoutChange() { layoutRefreshes++; },
    onError(e) { errors.push(e.message || String(e)); },
    hideLinkHint() {},
    raf(fn) { frames.push(fn); return frames.length; },
    caf(id) { canceledFrames.push(id); },
  });
  return {
    controller,
    nodes,
    doc,
    win,
    prefs,
    styleProps,
    frames,
    canceledFrames,
    errors,
    docListeners,
    winListeners,
    get layoutRefreshes() { return layoutRefreshes; },
    get sidebarRectReads() { return sidebarRectReads; },
  };
}

test('resize listener coalesces via rAF, avoids sync sidebar measure, and refreshes toolbar when clamped width changes', () => {
  const h = harness({ prefs: { sidebarWidth: 420, fontSize: 18, pageWidth: 'wide' }, innerWidth: 1200 });
  h.controller.applyChromePreferences();
  h.controller.installSidebarResizer();
  const initialReads = h.sidebarRectReads;

  h.win.innerWidth = 760;
  h.win.dispatch('resize');
  h.win.dispatch('resize');
  h.win.dispatch('resize');
  assert.equal(h.frames.length, 1);

  h.frames[0]();
  assert.equal(h.sidebarRectReads, initialReads);
  assert.equal(h.styleProps.get('--sidebar-width'), '280px');
  assert.equal(h.layoutRefreshes, 1);
  h.controller.dispose();
});

test('Escape cancels an in-progress sidebar drag without persisting preferences', () => {
  let saved = 0;
  const h = harness({
    prefs: { fontSize: 18, pageWidth: 'wide' },
    saveFn: async () => { saved++; },
    innerWidth: 1280,
  });
  h.controller.applyChromePreferences();
  h.controller.installSidebarResizer();

  const resizer = h.nodes.get('#sidebar-resizer');
  resizer.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 235, preventDefault() {} });
  resizer.dispatch('pointermove', { pointerId: 1, clientX: 340 });
  assert.equal(h.doc.body.classList.contains('sidebar-resizing'), true);
  assert.equal(h.frames.length, 1);
  h.frames.shift()();
  assert.equal(h.styleProps.get('--sidebar-width'), '340px');

  let prevented = false;
  h.doc.dispatch('keydown', { key: 'Escape', preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.equal(prevented, true);
  assert.equal(h.doc.body.classList.contains('sidebar-resizing'), false);
  assert.equal(h.styleProps.has('--sidebar-width'), false);
  assert.equal(saved, 0);
  h.controller.dispose();
});

test('preference persistence failures roll back local chrome and reading state before reporting errors', async () => {
  const h = harness({
    prefs: { fontSize: 18, pageWidth: 'wide', sidebarHidden: false, headerCollapsed: false },
    saveFn: async () => { throw new Error('disk write blocked'); },
  });
  h.controller.applyReadingPreferences();
  h.controller.applyChromePreferences();

  await h.controller.toggleSidebar(true);
  assert.equal(h.prefs.sidebarHidden, false);
  assert.equal(h.doc.body.classList.contains('sidebar-hidden'), false);
  assert.equal(h.errors.length, 1);

  await h.controller.changeReading({ fontSize: 22, pageWidth: 'reading' });
  assert.equal(h.prefs.fontSize, 18);
  assert.equal(h.prefs.pageWidth, 'wide');
  assert.equal(h.styleProps.get('--editor-font-size'), '18px');
  assert.equal(h.errors.length, 2);
});

test('concurrent persistPatch rolls back only to the latest confirmed value without clobbering newer requests', async () => {
  const gates = [];
  const h = harness({
    prefs: { fontSize: 18, pageWidth: 'wide' },
    saveFn: () => new Promise((resolve, reject) => gates.push({ resolve, reject })),
  });
  h.controller.applyReadingPreferences();

  const p1 = h.controller.changeReading({ fontSize: 20 });
  const p2 = h.controller.changeReading({ fontSize: 22 });
  assert.equal(h.prefs.fontSize, 22);

  // First succeeds (confirmed -> 20), second fails -> must roll back to 20, not 18
  gates[0].resolve({ fontSize: 20, pageWidth: 'wide' });
  await p1;
  assert.equal(h.prefs.fontSize, 22);

  gates[1].reject(new Error('second failed'));
  await p2;
  assert.equal(h.prefs.fontSize, 20);
  assert.equal(h.styleProps.get('--editor-font-size'), '20px');
  assert.equal(h.errors.length, 1);

  // Older request failing must not revert a newer successful write
  const p3 = h.controller.changeReading({ fontSize: 24 });
  const p4 = h.controller.changeReading({ fontSize: 26 });
  gates[3].resolve({ fontSize: 26, pageWidth: 'wide' });
  await p4;
  gates[2].reject(new Error('stale first failed'));
  await p3;
  assert.equal(h.prefs.fontSize, 26);
  assert.equal(h.styleProps.get('--editor-font-size'), '26px');
});

test('sidebar resizer keyboard shortcuts persist clamped width, roll back on error, and dispose cleans listeners & rAF', async () => {
  let failSave = true;
  let persistCalls = 0;
  const h = harness({
    prefs: { fontSize: 18, pageWidth: 'wide' },
    saveFn: async patch => {
      persistCalls++;
      if (failSave) throw new Error('disk locked');
      return patch;
    },
    innerWidth: 1280,
  });
  h.controller.applyChromePreferences();
  h.controller.installSidebarResizer();

  const resizer = h.nodes.get('#sidebar-resizer');
  resizer.dispatch('keydown', { key: 'ArrowRight', preventDefault() {} });
  await new Promise(r => setImmediate(r));
  assert.equal(persistCalls, 1);
  assert.equal(h.prefs.sidebarWidth, undefined);
  assert.equal(h.styleProps.has('--sidebar-width'), false);
  assert.equal(h.errors.length, 1);

  failSave = false;
  resizer.dispatch('keydown', { key: 'ArrowLeft', preventDefault() {} });
  await new Promise(r => setImmediate(r));
  assert.equal(h.prefs.sidebarWidth, 219);
  assert.equal(h.styleProps.get('--sidebar-width'), '219px');

  // Schedule pending rAF and call dispose() -> must cancel rAF and detach all resizer/doc/win listeners
  h.win.innerWidth = 800;
  h.win.dispatch('resize');
  assert.equal(h.frames.length, 1);

  h.controller.dispose();
  assert.deepEqual(h.canceledFrames, [1]);
  assert.equal(h.docListeners.get('keydown')?.length || 0, 0);
  assert.equal(h.winListeners.get('resize')?.length || 0, 0);

  const beforeClicks = persistCalls;
  resizer.dispatch('keydown', { key: 'ArrowRight', preventDefault() {} });
  resizer.dispatch('dblclick');
  await new Promise(r => setImmediate(r));
  assert.equal(persistCalls, beforeClicks);
});

test('clicking sidebar resizer without moving does not persist default width, and pointermove coalesces via rAF', async () => {
  const saved = [];
  const h = harness({
    prefs: { fontSize: 18, pageWidth: 'wide' },
    saveFn: async patch => { saved.push(patch); return patch; },
    innerWidth: 1280,
  });
  h.controller.applyChromePreferences();
  h.controller.installSidebarResizer();

  const resizer = h.nodes.get('#sidebar-resizer');
  resizer.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 235, preventDefault() {} });
  resizer.dispatch('pointerup', { pointerId: 1 });
  await new Promise(r => setImmediate(r));
  assert.equal(saved.length, 0);
  assert.equal(h.prefs.sidebarWidth, undefined);

  resizer.dispatch('pointerdown', { button: 0, pointerId: 2, clientX: 235, preventDefault() {} });
  resizer.dispatch('pointermove', { pointerId: 2, clientX: 260 });
  resizer.dispatch('pointermove', { pointerId: 2, clientX: 295 });
  assert.equal(h.frames.length, 1);
  resizer.dispatch('pointerup', { pointerId: 2 });
  assert.deepEqual(h.canceledFrames, [1]);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(saved, [{ sidebarWidth: 295 }]);
});
