'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '../src/ui', name), 'utf8');

test('rejected replacement reports Chinese text and does not claim success', async () => {
  const source = read('document-search.js');
  const start = source.indexOf('async function replaceCurrent(all)');
  const end = source.indexOf("query.addEventListener('input'", start);
  assert(start >= 0 && end > start);
  const errors = [], count = { textContent: '1 / 1' };
  let attempts = 0;
  const context = {
    canEdit: () => true, busy: false, panel: { hidden: false }, destroyed: false,
    generation: 0, doc: { activeElement: null }, query: { value: 'a' }, replacement: { value: 'b' },
    pendingReveal: Promise.resolve(), snapshot: 'a', index: 0, matches: [{ start: 0, end: 1 }],
    render() {}, refresh() {}, clearInputTimer() {}, options: () => ({}),
    replaceAll: () => ({ text: 'b', count: 1, selectionStart: 0, selectionEnd: 1 }),
    applyTextEdit: async () => { attempts++; return false; },
    onError: error => errors.push(error.message), $: () => count
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  await context.replaceCurrent(true);
  assert.deepEqual(errors, ['文档状态已变化，无法完成替换。请重试。']);
  assert.equal(attempts, 1);
  assert.equal(context.busy, false);
  assert.equal(count.textContent, '1 / 1');
});

test('missing callout export stylesheet reports a Chinese error', async () => {
  const { create } = require('../src/ui/export-pipeline');
  const pipeline = create({
    cdn: 'local-vendor',
    fetch: async url => ({
      ok: !url.endsWith('/callout.css'),
      text: async () => '',
    }),
  });
  await assert.rejects(pipeline.cssForExport(), { message: '提示块导出样式无法读取，请检查应用文件是否完整。' });
});

test('missing math export stylesheet reports a Chinese error', async () => {
  const { create } = require('../src/ui/export-pipeline');
  const pipeline = create({
    cdn: 'local-vendor',
    fetch: async url => ({
      ok: !url.includes('katex.min.css'),
      text: async () => '',
    }),
  });
  await assert.rejects(pipeline.cssForExport(true), { message: '数学公式导出样式无法读取，请检查应用文件是否完整。' });
});
