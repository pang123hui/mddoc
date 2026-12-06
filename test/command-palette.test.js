'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {filterCommands} = require('../src/ui/command-palette');
const commands = [
  {id: 'save', label: '保存文档', shortcut: 'Ctrl+S', keywords: 'write file'},
  {id: 'source', label: '切换源码', shortcut: 'Ctrl+/', keywords: 'markdown source'},
  {id: 'export-pdf', label: '导出 PDF', shortcut: 'Ctrl+P'}
];
test('command search matches Chinese labels, IDs, shortcuts and keywords without reordering', () => {
  assert.deepEqual(filterCommands(commands, '   '), commands);
  assert.deepEqual(filterCommands(commands, '保存'), [commands[0]]);
  assert.deepEqual(filterCommands(commands, 'SOURCE'), [commands[1]]);
  assert.deepEqual(filterCommands(commands, 'ctrl+p PDF'), [commands[2]]);
  assert.deepEqual(filterCommands(commands, 'write file'), [commands[0]]);
  assert.deepEqual(filterCommands(commands, 'not found'), []);
  assert.equal(commands.length, 3);
});
