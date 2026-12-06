'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {installCodeCopy: install, owns} = require('../src/ui/code-copy');
const installCodeCopy = (control, code) => install(control, code, code.ownerRoot);
function fixture(result = true) {
  const listeners = {}, attributes = new Map([['aria-label', '复制'], ['onclick', 'unsafe'], ['onmouseover', 'unsafe']]);
  const calls = [];
  const node = {isConnected: true};
  const selection = {rangeCount: 1, anchorNode: node, anchorOffset: 4, focusNode: node, focusOffset: 1,
    setBaseAndExtent: (...args) => calls.push(['selection', ...args])};
  const active = {isConnected: true, selectionStart: 1, selectionEnd: 4, selectionDirection: 'backward',
    focus: options => calls.push(['focus', options]), setSelectionRange: (...args) => calls.push(['input', ...args])};
  const document = {body: {append: () => {}}, createElement: () => ({style: {}, focus: () => {}, select: () => {}, remove: () => calls.push(['remove'])}), activeElement: active, defaultView: {getSelection: () => selection}, execCommand: command => {
    calls.push(['write', command]); if (result instanceof Error) throw result; return result;
  }};
  const root = {contains: () => true}, block = {getAttribute: () => 'code-block', closest: () => root};
  const preview = {tagName: 'PRE', classList: {contains: () => true}, parentElement: block};
  const button = {tagName: 'SPAN', getAttribute: k => attributes.get(k), setAttribute: (k,v) => attributes.set(k,v),
    removeAttribute: k => attributes.delete(k), addEventListener: (k,v) => {listeners[k] = v;}};
  const field = {tagName: 'TEXTAREA', focus: () => {}, select: () => calls.push(['select'])};
  const control = {classList: {add: () => {}}, isConnected: true, ownerDocument: document, parentElement: preview, firstElementChild: field, lastElementChild: button};
  button.parentElement = field.parentElement = control;
  const code = {classList: {contains: () => false}, textContent: 'sample\n', tagName: 'CODE', parentElement: preview, previousElementSibling: control, ownerRoot: root};
  const event = {isTrusted: true, preventDefault: () => calls.push(['prevent']), stopImmediatePropagation: () => calls.push(['stop'])};
  return {control, code, button, field, event, listeners, attributes, calls, selection, active, root};
}
test('owned generated control has CSP-safe accessible handlers and restores directional selection', () => {
  const f = fixture(); installCodeCopy(f.control, f.code);
  assert(!f.attributes.has('onclick')); assert(!f.attributes.has('onmouseover'));
  assert.equal(f.attributes.get('role'), 'button'); assert.equal(f.attributes.get('tabindex'), '0');
  assert.equal(f.field.readOnly, true); assert.equal(f.field.tabIndex, -1);
  f.listeners.pointerdown(f.event); f.listeners.mousedown(f.event); f.listeners.click(f.event);
  assert.equal(f.calls.filter(x => x[0] === 'write').length, 1);
  assert.deepEqual(f.calls.find(x => x[0] === 'input'), ['input', 1, 4, 'backward']);
  assert.deepEqual(f.calls.find(x => x[0] === 'selection'), ['selection', f.selection.anchorNode, 4, f.selection.focusNode, 1]);
  assert.equal(f.attributes.get('aria-label'), '已复制');
});
test('false and throwing writes report failure and restore focus', () => {
  for (const result of [false, new Error('denied')]) {
    const f = fixture(result); installCodeCopy(f.control, f.code); f.listeners.click(f.event);
    assert.equal(f.attributes.get('aria-label'), '复制失败，请重试'); assert(f.calls.some(x => x[0] === 'focus'));
    f.listeners.mouseenter(); assert.equal(f.attributes.get('aria-label'), '复制');
  }
});
test('synthetic, disconnected, moved and unrelated controls cannot write', () => {
  for (const mutate of [f => f.event.isTrusted = false, f => f.control.isConnected = false,
    f => f.control.parentElement = {}, f => f.code.parentElement = {}, f => f.button.parentElement = {},
    f => f.field.parentElement = {}, f => f.code.previousElementSibling = {}, f => f.root.contains = () => false]) {
    const f = fixture(); installCodeCopy(f.control, f.code); mutate(f); f.listeners.click(f.event);
    assert.equal(f.calls.filter(x => x[0] === 'write').length, 0);
  }
  const f = fixture(); f.code.parentElement.tagName = 'DIV'; installCodeCopy(f.control, f.code);
  assert.deepEqual(f.listeners, {});
});
test('Enter and Space activate once per press; repeats, composition, modifiers and other keys do not copy', () => {
  for (const key of ['Enter', ' ']) {
    const f = fixture(); installCodeCopy(f.control, f.code);
    f.listeners.keydown({...f.event, key}); f.listeners.keydown({...f.event, key, repeat: true});
    f.listeners.keyup({...f.event, key});
    assert.equal(f.calls.filter(x => x[0] === 'write').length, 1);
  }
  for (const extra of [{key: 'x'}, {key: 'Enter', isComposing: true}, {key: 'Enter', ctrlKey: true},
    {key: ' ', metaKey: true}, {key: ' ', altKey: true}, {key: 'Enter', isTrusted: false}]) {
    const f = fixture(); installCodeCopy(f.control, f.code); f.listeners.keydown({...f.event, ...extra});
    assert.equal(f.calls.filter(x => x[0] === 'write').length, 0);
  }
});
test('detached or concurrently changed selection never turns feedback into an uncaught error', () => {
  const f = fixture(); installCodeCopy(f.control, f.code);
  f.selection.setBaseAndExtent = () => {throw Error('changed offsets');};
  assert.doesNotThrow(() => f.listeners.click(f.event)); assert.equal(f.attributes.get('aria-label'), '已复制');
});
test('owned identities cannot be spoofed; duplicate install and double-click do not duplicate handlers', () => {
  const f = fixture(); installCodeCopy(f.control, f.code);
  const click = f.listeners.click;
  installCodeCopy(f.control, f.code); assert.equal(f.listeners.click, click);
  assert(owns(f.button)); assert(!owns({className: 'mddoc-code-copy', parentElement: null}));
  f.listeners.dblclick(f.event); assert.equal(f.calls.filter(x => x[0] === 'write').length, 0);
});
test('offscreen text uses upstream one-LF trim and NBSP normalization, including empty code', () => {
  for (const [text, expected] of [['\n', ''], ['\n\n', '\n'], ['\u00a0汉🙂\n\n', ' 汉🙂\n']]) {
    const f = fixture(); f.code.textContent = text; installCodeCopy(f.control, f.code); assert.equal(f.field.value, expected);
  }
});
