'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLineStarts, lineColumnFromStarts, offsetFromStarts, lineColumnAt, countLines, offsetForLineColumn, parseLineSpec, create } = require('../src/ui/source-navigation');

test('lineColumnAt and countLines compute exact 1-based line and column offsets', () => {
  const text = 'first\nsecond\n中文行\n';
  assert.equal(countLines(text), 4);
  assert.deepEqual(lineColumnAt(text, 0), { line: 1, column: 1 });
  assert.deepEqual(lineColumnAt(text, 5), { line: 1, column: 6 });
  assert.deepEqual(lineColumnAt(text, 6), { line: 2, column: 1 });
  assert.deepEqual(lineColumnAt(text, 13), { line: 3, column: 1 });
  assert.deepEqual(lineColumnAt(text, 15), { line: 3, column: 3 });
  assert.deepEqual(lineColumnAt(text, 999), { line: 4, column: 1 });
  assert.deepEqual(lineColumnAt(text, -5), { line: 1, column: 1 });
});

test('offsetForLineColumn resolves exact line/column and clamps out-of-range targets', () => {
  const text = 'abc\r\ndefgh\nxyz';
  assert.deepEqual(offsetForLineColumn(text, 1, 2), { start: 0, end: 3, caret: 1, line: 1, column: 2, totalLines: 3 });
  assert.deepEqual(offsetForLineColumn(text, 2, 3), { start: 5, end: 10, caret: 7, line: 2, column: 3, totalLines: 3 });
  // Column beyond line length clamps to line end
  assert.deepEqual(offsetForLineColumn(text, 2, 99), { start: 5, end: 10, caret: 10, line: 2, column: 6, totalLines: 3 });
  // Line beyond document clamps to last line
  assert.deepEqual(offsetForLineColumn(text, 99, 2), { start: 11, end: 14, caret: 12, line: 3, column: 2, totalLines: 3 });
});

test('parseLineSpec accepts line and line:column formats and rejects invalid input', () => {
  assert.deepEqual(parseLineSpec('42'), { line: 42, column: 1 });
  assert.deepEqual(parseLineSpec(':7'), { line: 7, column: 1 });
  assert.deepEqual(parseLineSpec('12:5'), { line: 12, column: 5 });
  assert.deepEqual(parseLineSpec('12, 5'), { line: 12, column: 5 });
  assert.deepEqual(parseLineSpec('12 5'), { line: 12, column: 5 });
  for (const bad of ['', '0', '1:0', '-3', 'abc', '1:2:3']) {
    assert.equal(parseLineSpec(bad), null, bad);
  }
});

test('indexed line lookup matches linear scan on CRLF, lone CR and empty text', () => {
  for (const sample of ['', 'single', 'alpha\r\nbeta\ngamma\rdelta\n\nlast']) {
    const starts = buildLineStarts(sample);
    assert.equal(starts.length, countLines(sample));
    for (let offset = 0; offset <= sample.length; offset++) {
      assert.deepEqual(lineColumnFromStarts(starts, sample.length, offset), lineColumnAt(sample, offset));
    }
    for (let line = 1; line <= starts.length + 2; line++) {
      assert.deepEqual(offsetFromStarts(sample, starts, line, 4), offsetForLineColumn(sample, line, 4));
    }
  }
});

test('source-navigation builds, invalidates on equal-length/IME changes, and releases line index', () => {
  const largeA = 'a'.repeat(17000) + '\n' + 'b'.repeat(100);
  const largeB = 'a'.repeat(100) + '\n' + 'b'.repeat(17000); // exact same length, newline moved
  assert.equal(largeA.length, largeB.length);

  let inSource = true;
  let rev = 1;
  const sourceEl = {
    value: largeA,
    selectionStart: largeA.length,
    selectionEnd: largeA.length,
    selectionDirection: 'forward',
    addEventListener() {},
    removeEventListener() {},
  };
  const statusEl = { hidden: true, textContent: '' };
  const jumps = [];
  const nav = create({
    sourceEl,
    statusEl,
    isSource: () => inSource,
    getRevision: () => rev,
    revealSourceRange: (s, e) => jumps.push([s, e]),
  });

  nav.updateCursorNow();
  assert.equal(nav.hasLineIndex, true);
  assert.equal(statusEl.textContent, '行 2, 列 101');

  // Equal-length replacement with incremented revision (e.g. restoreExternalSnapshot / applyTextEdit).
  sourceEl.value = largeB;
  rev = 2;
  nav.updateCursorNow();
  assert.equal(statusEl.textContent, '行 2, 列 17001');

  // IME composition (getRevision returns null) with equal-length newline change must not reuse stale index.
  sourceEl.value = largeA;
  rev = null;
  nav.updateCursorNow();
  assert.equal(statusEl.textContent, '行 2, 列 101');

  // Shrinking below threshold releases large Uint32Array index.
  sourceEl.value = 'short\ntext';
  sourceEl.selectionStart = sourceEl.selectionEnd = 10;
  rev = 3;
  nav.updateCursorNow();
  assert.equal(nav.hasLineIndex, false);
  assert.equal(statusEl.textContent, '行 2, 列 5');

  // Re-build then leave source mode releases index even without statusEl.
  const navNoStatus = create({
    sourceEl: { ...sourceEl, value: largeA },
    statusEl: null,
    isSource: () => inSource,
    getRevision: () => 1,
    revealSourceRange: (s, e) => jumps.push([s, e]),
  });
  navNoStatus.jumpTo({ line: 2, column: 1 });
  assert.equal(navNoStatus.hasLineIndex, true);
  inSource = false;
  navNoStatus.updateCursorNow();
  assert.equal(navNoStatus.hasLineIndex, false);

  nav.dispose();
  navNoStatus.dispose();
});
