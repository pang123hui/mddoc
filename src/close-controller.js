'use strict';

/**
 * Coordinates the main window close/quit state machine across healthy renderer
 * handoffs and crashed/destroyed/unready renderer fallbacks.
 */
function createCloseController(deps) {
  const {
    exclusive,
    getWin,
    getCloseRequested,
    setCloseRequested,
    getClosing,
    setClosing,
    getRendererReady,
    setRendererReady,
    isBusy,
    hasReservations,
    clearReservations,
    getOrderedDocuments,
    mayLeave,
    tabList,
    allSafeDocs,
    recoveryFile,
    fs,
    clearRecoveryTimer,
    abortPendingRecovery = null,
    waitRecoveryIdle = null,
    recordRecovery,
    showErrorBox,
    quitApp,
    onError = (...args) => console.error('Close controller:', ...args),
  } = deps;

  function canceledResult(fromRenderer, extra) {
    if (!fromRenderer) return { canceled: true, ...(extra || {}) };
    return { canceled: true, ...(extra || {}), tabs: tabList(), documents: allSafeDocs() };
  }

  function completeClose({ fromRenderer = false } = {}) {
    return exclusive(async () => {
      if (!getCloseRequested()) return false;
      setCloseRequested(false);

      const win = getWin();
      if (!fromRenderer && (!win || win.isDestroyed?.())) {
        setClosing(true);
        clearRecoveryTimer();
        quitApp();
        return true;
      }

      try {
        for (const doc of getOrderedDocuments()) {
          if (!(await mayLeave(doc))) {
            return canceledResult(fromRenderer);
          }
        }
      } catch (error) {
        if (!fromRenderer) showErrorBox('无法完成退出', error.message);
        return canceledResult(fromRenderer, { error: error.message });
      }

      try {
        abortPendingRecovery?.();
        if (waitRecoveryIdle) {
          const pending = waitRecoveryIdle();
          if (pending && typeof pending.then === 'function') await pending;
        }
        if (fs.existsSync(recoveryFile)) fs.unlinkSync(recoveryFile);
      } catch (error) {
        onError('Close recovery cleanup:', error);
        const message = '无法清理恢复草稿，已取消退出。窗口和未保存编辑仍保留，请稍后重试。';
        if (!fromRenderer) showErrorBox('无法清理恢复草稿', message);
        return canceledResult(fromRenderer, { error: fromRenderer ? message : error.message });
      }

      setClosing(true);
      clearRecoveryTimer();
      const target = getWin();
      if (!target || target.isDestroyed?.()) quitApp();
      else target.close();
      return true;
    });
  }

  function handleWindowClose(event) {
    if (getClosing()) return;
    event.preventDefault();
    if (isBusy() || hasReservations()) return;

    const win = getWin();
    const unavailable = !win || win.isDestroyed?.() || win.webContents?.isDestroyed?.() || win.webContents?.isCrashed?.() || !getRendererReady();
    setCloseRequested(true);
    if (unavailable) {
      void completeClose({ fromRenderer: false }).catch(onError);
      return;
    }
    win.webContents.send('mddoc:command', 'close-flush');
  }

  function cancelClose() {
    if (!getClosing()) setCloseRequested(false);
    return true;
  }

  function onRenderProcessGone() {
    setRendererReady(false);
    clearReservations();
    if (!getClosing()) recordRecovery();
    if (getCloseRequested() && !getClosing() && !isBusy()) {
      void completeClose({ fromRenderer: false }).catch(onError);
    }
  }

  function onMainFrameReset(isInPlace, isMainFrame) {
    if (isMainFrame && !isInPlace) {
      setRendererReady(false);
      clearReservations();
      if (!getClosing()) recordRecovery();
    }
  }

  return {
    handleWindowClose,
    completeClose,
    cancelClose,
    onRenderProcessGone,
    onMainFrameReset,
  };
}

module.exports = { createCloseController };
