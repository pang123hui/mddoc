'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { filterIndices, toJumpCommands, create } = require('../src/ui/outline-controller');

test('filterIndices supports multi-word, case-insensitive and heading-level queries', () => {
  const items = [
    { level: 1, text: '系统架构 Overview' },
    { level: 2, text: '电源管理模块' },
    { level: 3, text: 'CAN 信号定义' },
    { level: 2, text: '测试验证 Plan' },
  ];
  assert.deepEqual(filterIndices(items, ''), [0, 1, 2, 3]);
  assert.deepEqual(filterIndices(items, '  '), [0, 1, 2, 3]);
  assert.deepEqual(filterIndices(items, 'overview'), [0]);
  assert.deepEqual(filterIndices(items, 'h2'), [1, 3]);
  assert.deepEqual(filterIndices(items, 'h2 plan'), [3]);
  assert.deepEqual(filterIndices(items, 'CAN 信号'), [2]);
  assert.deepEqual(filterIndices(items, '不存在的标题'), []);
});

test('toJumpCommands formats heading hierarchy, line numbers and invokes index callback', () => {
  const jumped = [];
  const items = [
    { level: 1, text: 'Intro', line: 1 },
    { level: 3, text: 'Details', line: 42 },
  ];
  const richCmds = toJumpCommands(items, { sourceMode: false, onJump: i => jumped.push(i) });
  assert.equal(richCmds[0].shortcut, 'H1');
  assert.match(richCmds[1].label, /H3 · Details/);
  assert.equal(richCmds[1].shortcut, 'H3');

  const sourceCmds = toJumpCommands(items, { sourceMode: true, onJump: i => jumped.push(i) });
  assert.equal(sourceCmds[1].shortcut, '第 42 行');
  sourceCmds[1].run();
  assert.deepEqual(jumped, [1]);
});

test('outline controller filters buttons in place without changing indices or breaking active state', () => {
  function makeEl(tag) {
    const el = {
      tag,
      className: '',
      textContent: '',
      title: '',
      value: '',
      hidden: false,
      style: {},
      dataset: {},
      children: [],
      listeners: {},
      attrs: new Map(),
      classList: {
        set: new Set(),
        add(c) { this.set.add(c); },
        remove(c) { this.set.delete(c); },
        contains(c) { return this.set.has(c); },
      },
      setAttribute(k, v) { this.attrs.set(k, v); },
      removeAttribute(k) { this.attrs.delete(k); },
      append(...nodes) {
        for (const n of nodes) {
          if (n.tag === 'fragment') this.children.push(...n.children);
          else this.children.push(n);
        }
      },
      replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
      querySelectorAll(sel) { return sel === 'button' ? this.children.filter(c => c.tag === 'button') : []; },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      removeEventListener(type) { delete this.listeners[type]; },
      focus() { el.focused = true; },
      get childNodes() { return this.children; },
    };
    return el;
  }

  const doc = {
    createElement: makeEl,
    createDocumentFragment: () => makeEl('fragment'),
  };
  const nav = makeEl('nav');
  const filterWrap = makeEl('div');
  const filterInput = makeEl('input');
  const filterClear = makeEl('button');
  const sourceEl = { value: '# Alpha\n\n## Beta\n\n## Gamma\n', selectionStart: 0 };
  const revealed = [];
  let raw = false;
  let focusedEditor = 0;

  const controller = create({
    nav,
    filterWrap,
    filterInput,
    filterClear,
    getEditor: () => ({ vditor: { ir: { element: null } } }),
    isSource: () => true,
    isRaw: () => raw,
    getRawLabel: () => 'TXT 纯文本',
    getSourceEl: () => sourceEl,
    revealSourceRange: (s, e) => revealed.push([s, e]),
    focusEditor: () => { focusedEditor++; },
    doc,
  });

  controller.refresh();
  const buttons = nav.querySelectorAll('button');
  assert.equal(buttons.length, 3);
  assert.equal(filterWrap.hidden, false);
  assert.equal(filterClear.hidden, true);

  // Filter for 'gamma' -> only index 2 visible, original data-index preserved
  filterInput.value = 'gamma';
  filterInput.listeners.input();
  assert.equal(buttons[0].hidden, true);
  assert.equal(buttons[1].hidden, true);
  assert.equal(buttons[2].hidden, false);
  assert.equal(buttons[2].dataset.index, '2');
  assert.equal(filterClear.hidden, false);

  // Enter jumps to first visible heading (Gamma) and focuses editor
  let prevented = false;
  filterInput.listeners.keydown({ key: 'Enter', preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.equal(prevented, true);
  assert.equal(revealed.length, 1);
  assert.equal(focusedEditor, 1);
  assert.equal(buttons[2].classList.contains('active'), true);

  // Escape resets filter and focuses editor
  filterInput.listeners.keydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(filterInput.value, '');
  assert.equal(buttons.every(b => !b.hidden), true);
  assert.equal(focusedEditor, 2);

  // Raw mode hides filter wrap
  raw = true;
  controller.refresh();
  assert.equal(filterWrap.hidden, true);
  controller.dispose();
});
