'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_WINDOW,
  SIDEBAR_BOUNDS,
  themeBackgroundColor,
  normalizeWindowState,
  captureWindowState,
  clampSidebarWidth,
} = require('../src/window-state');

test('themeBackgroundColor maps dark and light themes to matching CSS base colors', () => {
  assert.equal(themeBackgroundColor('light'), '#f5f3ee');
  assert.equal(themeBackgroundColor('dark'), '#202521');
  assert.equal(themeBackgroundColor(undefined), '#f5f3ee');
});

test('normalizeWindowState restores visible multi-display bounds and drops offscreen positions', () => {
  const displays = [
    { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    { workArea: { x: 1920, y: 0, width: 1920, height: 1040 } },
  ];
  assert.deepEqual(normalizeWindowState(undefined, displays), {
    width: DEFAULT_WINDOW.width,
    height: DEFAULT_WINDOW.height,
    maximized: false,
  });

  assert.deepEqual(
    normalizeWindowState({ width: 1440, height: 860, x: 2050, y: 80, maximized: true }, displays),
    { width: 1440, height: 860, x: 2050, y: 80, maximized: true }
  );

  // Simulate disconnected secondary monitor: position must be dropped while keeping clamped size.
  assert.deepEqual(
    normalizeWindowState({ width: 5000, height: 300, x: 2100, y: 80, maximized: false }, [displays[0]]),
    { width: 1920, height: DEFAULT_WINDOW.minHeight, maximized: false }
  );

  assert.deepEqual(
    normalizeWindowState({ width: 'bad', height: null, x: 100, y: 100 }, displays),
    { width: DEFAULT_WINDOW.width, height: DEFAULT_WINDOW.height, x: 100, y: 100, maximized: false }
  );
});

test('captureWindowState uses normal bounds when maximized and skips minimized or unchanged states', () => {
  const fakeWin = {
    destroyed: false,
    minimized: false,
    maximized: true,
    normal: { x: 100, y: 120, width: 1280, height: 760 },
    bounds: { x: 0, y: 0, width: 1920, height: 1040 },
    isDestroyed() { return this.destroyed; },
    isMinimized() { return this.minimized; },
    isMaximized() { return this.maximized; },
    getNormalBounds() { return this.normal; },
    getBounds() { return this.bounds; },
  };
  const first = captureWindowState(fakeWin, undefined);
  assert.equal(first.changed, true);
  assert.deepEqual(first.state, { width: 1280, height: 760, x: 100, y: 120, maximized: true });

  const same = captureWindowState(fakeWin, first.state);
  assert.equal(same.changed, false);

  fakeWin.minimized = true;
  assert.deepEqual(captureWindowState(fakeWin, first.state), { state: first.state, changed: false });

  fakeWin.minimized = false;
  fakeWin.isFullScreen = () => true;
  assert.deepEqual(captureWindowState(fakeWin, first.state), { state: first.state, changed: false });
});

test('normalizeWindowState rejects top-offscreen title bars, empty displays, and supports negative left monitor coordinates', () => {
  const main = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const left = { workArea: { x: -1920, y: 0, width: 1920, height: 1040 } };

  // Title bar far above the top edge must drop position even if bottom overlaps > 80px.
  assert.deepEqual(
    normalizeWindowState({ width: 1320, height: 900, x: 100, y: -800, maximized: false }, [main]),
    { width: 1320, height: 900, maximized: false }
  );

  // Empty display list drops position safely while keeping bounded size.
  assert.deepEqual(
    normalizeWindowState({ width: 1400, height: 850, x: 200, y: 200, maximized: true }, []),
    { width: 1400, height: 850, maximized: true }
  );

  // Negative left secondary display and 120x80 boundary overlap remain valid.
  assert.deepEqual(
    normalizeWindowState({ width: 1000, height: 700, x: -1800, y: 0, maximized: false }, [left, main]),
    { width: 1000, height: 700, x: -1800, y: 0, maximized: false }
  );
  assert.deepEqual(
    normalizeWindowState({ width: 1000, height: 700, x: 1800, y: 960, maximized: false }, [main]),
    { width: 1000, height: 700, x: 1800, y: 960, maximized: false }
  );
});

test('clampSidebarWidth enforces minimum, maximum and viewport main-pane floor', () => {
  assert.equal(SIDEBAR_BOUNDS.defaultWidth, 235);
  assert.equal(SIDEBAR_BOUNDS.minWidth, 180);
  assert.equal(clampSidebarWidth(undefined, 1320), 235);
  assert.equal(clampSidebarWidth(40, 1320), 180);
  assert.equal(clampSidebarWidth(900, 1320), 480);
  assert.equal(clampSidebarWidth(420, 840), 360);
  assert.equal(clampSidebarWidth(420, 500), 180);
});
