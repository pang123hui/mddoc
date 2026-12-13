'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCloseController } = require('../src/close-controller');

test('window close during reload reservation cannot strand closeRequested; retry after acknowledgement works', () => {
  const reservations = new Map([['document', { token: 'pending' }]]);
  const state = {
    closing: false,
    busy: false,
    closeRequested: false,
    rendererReady: true,
  };
  let prevented = 0;
  let sends = 0;
  const controller = createCloseController({
    exclusive: fn => fn(),
    getWin: () => ({
      webContents: {
        send(channel, command) {
          assert.equal(channel, 'mddoc:command');
          assert.equal(command, 'close-flush');
          sends++;
        },
      },
    }),
    getCloseRequested: () => state.closeRequested,
    setCloseRequested: v => { state.closeRequested = v; },
    getClosing: () => state.closing,
    setClosing: v => { state.closing = v; },
    getRendererReady: () => state.rendererReady,
    setRendererReady: v => { state.rendererReady = v; },
    isBusy: () => state.busy,
    hasReservations: () => reservations.size > 0,
    clearReservations: () => reservations.clear(),
    getOrderedDocuments: () => [],
    mayLeave: async () => true,
    tabList: () => [],
    allSafeDocs: () => [],
    recoveryFile: 'recovery',
    fs: { existsSync: () => false, unlinkSync() {} },
    clearRecoveryTimer() {},
    recordRecovery() {},
    showErrorBox() {},
    quitApp() {},
  });

  const event = { preventDefault() { prevented++; } };
  controller.handleWindowClose(event);
  assert.equal(prevented, 1);
  assert.equal(state.closeRequested, false);
  assert.equal(sends, 0);

  reservations.clear();
  controller.handleWindowClose(event);
  assert.equal(state.closeRequested, true);
  assert.equal(sends, 1);

  state.closeRequested = false;
  state.busy = true;
  controller.handleWindowClose(event);
  assert.equal(state.closeRequested, false);
  assert.equal(sends, 1);

  state.busy = false;
  state.closing = true;
  controller.handleWindowClose(event);
  assert.equal(prevented, 3);
  assert.equal(sends, 1);
});
