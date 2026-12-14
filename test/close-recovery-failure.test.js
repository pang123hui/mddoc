'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCloseController } = require('../src/close-controller');

function harness() {
  const doc = { id: 'a', dirty: true, generation: 0 };
  const events = [];
  const state = {
    closeRequested: true,
    closing: false,
    rendererReady: true,
    mayLeave: async () => true,
    existsSync: () => true,
    unlinkSync: () => {
      events.push('unlink');
      throw Error('denied');
    },
  };
  const controller = createCloseController({
    exclusive: fn => fn(),
    getWin: () => ({
      close: () => events.push('close'),
      isDestroyed: () => false,
    }),
    getCloseRequested: () => state.closeRequested,
    setCloseRequested: v => { state.closeRequested = v; },
    getClosing: () => state.closing,
    setClosing: v => { state.closing = v; },
    getRendererReady: () => state.rendererReady,
    setRendererReady: v => { state.rendererReady = v; },
    isBusy: () => false,
    hasReservations: () => false,
    clearReservations: () => {},
    getOrderedDocuments: () => [doc],
    mayLeave: d => state.mayLeave(d),
    tabList: () => ['a'],
    allSafeDocs: () => [{ ...doc }],
    recoveryFile: 'recovery',
    fs: {
      existsSync: file => state.existsSync(file),
      unlinkSync: file => state.unlinkSync(file),
    },
    clearRecoveryTimer: () => events.push('clear'),
    recordRecovery: () => {},
    showErrorBox: () => {},
    quitApp: () => events.push('quit'),
    onError: () => {},
  });
  return { state, events, complete: () => controller.completeClose({ fromRenderer: true }) };
}

test('failed recovery cleanup cancels close with current documents and leaves future confirmation enabled', async () => {
  const { state, events, complete } = harness();
  const result = await complete();
  assert.equal(result.canceled, true);
  assert.match(result.error, /已取消退出/);
  assert.equal(result.documents[0].id, 'a');
  assert.equal(state.closing, false);
  assert.equal(state.closeRequested, false);
  assert.deepEqual(events, ['unlink']);

  state.closeRequested = true;
  state.mayLeave = async () => false;
  const next = await complete();
  assert.equal(next.canceled, true);
  assert.equal(state.closing, false);
  assert.deepEqual(events, ['unlink']);
});

test('successful cleanup sets closing only after deletion then clears timer and closes', async () => {
  const { state, events, complete } = harness();
  state.unlinkSync = () => {
    assert.equal(state.closing, false);
    events.push('unlink');
  };
  assert.equal(await complete(), true);
  assert.equal(state.closing, true);
  assert.deepEqual(events, ['unlink', 'clear', 'close']);
});

test('missing recovery file and canceled save retain original close semantics', async () => {
  const { events, complete, state } = harness();
  state.existsSync = () => false;
  assert.equal(await complete(), true);
  assert.deepEqual(events, ['clear', 'close']);

  const h = harness();
  h.state.mayLeave = async () => { throw Error('save failed'); };
  const result = await h.complete();
  assert.equal(result.canceled, true);
  assert.equal(result.error, 'save failed');
  assert.equal(h.state.closing, false);
  assert.deepEqual(h.events, []);
});

test('completeClose aborts pending recovery and awaits in-flight recovery write before unlink', async () => {
  const events = [];
  let releaseWrite;
  const inFlight = new Promise(resolve => { releaseWrite = resolve; });
  const state = { closeRequested: true, closing: false };
  const controller = createCloseController({
    exclusive: fn => fn(),
    getWin: () => ({ close: () => events.push('close'), isDestroyed: () => false }),
    getCloseRequested: () => state.closeRequested,
    setCloseRequested: v => { state.closeRequested = v; },
    getClosing: () => state.closing,
    setClosing: v => { state.closing = v; },
    getRendererReady: () => true,
    setRendererReady: () => {},
    isBusy: () => false,
    hasReservations: () => false,
    clearReservations: () => {},
    getOrderedDocuments: () => [{ id: 'a', dirty: false }],
    mayLeave: async () => true,
    tabList: () => ['a'],
    allSafeDocs: () => [{ id: 'a', dirty: false }],
    recoveryFile: 'recovery',
    fs: {
      existsSync: () => true,
      unlinkSync: () => events.push('unlink'),
    },
    clearRecoveryTimer: () => events.push('clear'),
    abortPendingRecovery: () => events.push('abort'),
    waitRecoveryIdle: () => inFlight.then(() => events.push('idle')),
    recordRecovery: () => {},
    showErrorBox: () => {},
    quitApp: () => events.push('quit'),
    onError: () => {},
  });

  const closingPromise = controller.completeClose({ fromRenderer: false });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['abort']);
  releaseWrite();
  assert.equal(await closingPromise, true);
  assert.deepEqual(events, ['abort', 'idle', 'unlink', 'clear', 'close']);
});
