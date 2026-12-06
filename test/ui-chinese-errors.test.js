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
    render() {}, refresh() {}, options: () => ({}),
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
  const source = read('renderer.js');
  const start = source.indexOf('async function cssForExport()');
  const end = source.indexOf('async function prepareExport()', start);
  assert(start >= 0 && end > start);
  const context = { exportCSS: null, CDN: 'local-vendor', fetch: async url => ({
    ok: !url.endsWith('/callout.css'), text: async () => ''
  }) };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  await assert.rejects(context.cssForExport(), { message: '提示块导出样式无法读取，请检查应用文件是否完整。' });
});

for (const scenario of ['missing', 'order']) {
  test('callout export stops with a Chinese error for ' + scenario + ' boundaries', () => {
    const parent = {};
    const start = { textContent: 'MDDOCCALLOUTtestOPEN0', parentElement: parent, nextSibling: null };
    const end = { textContent: 'MDDOCCALLOUTtestCLOSE0', parentElement: parent };
    const context = {
      crypto: { randomUUID: () => 'test' },
      MdDocCalloutSyntax: { scan: () => [{ start: 0, end: 1, body: 'body', marker: '' }] },
      document: { createElement: () => ({
        querySelectorAll: () => scenario === 'missing' ? [] : [start, end], append() {}
      }) }
    };
    context.window = context;
    vm.createContext(context);
    vm.runInContext(read('callout-render.js'), context);
    const result = context.MdDocCalloutRender.prepare('x');
    assert.throws(() => result.transform('rendered'), { message: scenario === 'missing'
      ? '无法保留提示块的完整内容，已停止导出。'
      : '提示块内容顺序发生变化，已停止导出。' });
  });
}
