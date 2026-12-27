'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { lineColumnAt, countLines, offsetForLineColumn, parseLineSpec } = require('../src/ui/source-navigation');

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
