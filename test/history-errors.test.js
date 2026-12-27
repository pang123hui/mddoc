'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { extractFunction } = require('./helpers/extract-fn');
const renderer = fs.readFileSync(path.join(__dirname, '../src/ui/renderer.js'), 'utf8');

function harness(historyStep) {
  const events = {}, errors = [];
  const context = {
    documentState: { kind: 'markdown', readOnly: false },
    composition: null,
    guardCompositionControl: () => {},
    startComposition: () => {},
    endComposition: () => {},
    finishComposition: () => {},
    captureSelection: () => ({ start: 0, end: 0 }),
    historyStep,
    toast: (message, error) => errors.push({ message, error }),
    document: { addEventListener: (name, fn) => { events[name] = fn; } },
    session: null,
  };
  vm.createContext(context);
  vm.runInContext(extractFunction(renderer, 'historyAction') + '\n' + extractFunction(renderer, 'installHistory') + '\ninstallHistory();', context);
  return { context, events, errors };
}

test('all history UI adapters report rejected flushes without unhandled promises', async () => {
  const h = harness(async () => { throw Error('The draft exceeds the session limit'); });
  await h.context.historyAction('undo');
  await h.context.historyAction('redo');
  const target = { closest: () => true };
  h.events.beforeinput({ target, inputType: 'historyUndo', preventDefault() {} });
  h.events.beforeinput({ target, inputType: 'historyRedo', preventDefault() {} });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(h.errors.length, 4);
  for (const error of h.errors) assert.deepEqual(error, { message: 'The draft exceeds the session limit', error: true });
});

test('history UI adapters preserve successful async results', async () => {
  const h = harness(async direction => direction);
  assert.equal(await h.context.historyAction('undo'), 'undo');
  assert.equal(await h.context.historyAction('redo'), 'redo');
  assert.deepEqual(h.errors, []);
});
