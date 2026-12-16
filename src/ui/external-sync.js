(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MdDocExternalSync = factory();
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function externalSessionDirty(owner) {
    return owner.state.readOnly
      ? !!owner.state.dirty
      : owner.cleanText === null || owner.history.text !== owner.cleanText;
  }

  function create({
    $,
    doc = typeof document !== 'undefined' ? document : null,
    getEditor,
    getSession,
    getSessions,
    getTabs,
    getDocumentState,
    setDocumentState,
    setTabs,
    getCleanText,
    getSourceMode,
    getLoading,
    setLoading,
    getOperation,
    setOperation,
    getComposition,
    setUncertain,
    clearPendingTimers,
    changeRequests,
    setEditLocked,
    captureEdit,
    syncCommitted,
    captureSelection,
    applyExternalDocument,
    restoreExternalSnapshot,
    restoreExternalView,
    renderTabs,
    toast,
    desktop,
    pending = new Map(),
    notices = new Map(),
    retained = new Map(),
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
  }) {
    let externalTimer = null;
    let externalRunning = false;
    let externalUncertain = false;
    let externalRetry = null;

    function renderExternalNotice() {
      const box = $('#external-notice');
      if (!box) return;
      const docState = getDocumentState();
      const event = notices.get(docState?.id);
      box.hidden = !event && !externalUncertain;
      const retryBtn = $('#external-retry');
      if (retryBtn) retryBtn.hidden = !externalUncertain;
      for (const id of ['external-keep', 'external-reload', 'external-save-as']) {
        const btn = $('#' + id);
        if (btn) btn.disabled = externalUncertain;
      }
      const msg = $('#external-message');
      if (externalUncertain) {
        if (msg) msg.textContent = '加载确认或显示恢复尚未完成，编辑和保存已暂停。请重试恢复，保留此窗口。';
        return;
      }
      if (!event) return;
      if (msg) {
        msg.textContent = event.status === 'missing'
          ? '原文件已删除或移动。当前内容仍保留，请另存或在保存时明确选择重新创建。'
          : event.status === 'error'
            ? (event.message || '无法安全读取外部文件，当前内容保持不变。')
            : '磁盘文件已改变。当前编辑和撤销记录仍保留。';
      }
      const reloadBtn = $('#external-reload');
      if (reloadBtn) reloadBtn.hidden = event.status !== 'changed';
    }

    function scheduleExternalChanges() {
      const sessions = getSessions();
      if (!externalTimer && !externalUncertain && [...pending.keys()].some(id => sessions.has(id))) {
        externalTimer = setTimeoutFn(() => {
          externalTimer = null;
          drainExternalChanges().catch(error => toast(error.message, true));
        }, 100);
      }
    }

    function queueExternalChange(event) {
      if (!event || typeof event.id !== 'string' || !Number.isInteger(event.version)) return;
      const prevRetained = retained.get(event.id);
      if (prevRetained) {
        if (prevRetained.generation === event.generation && prevRetained.version >= event.version) return;
        retained.delete(event.id);
      }
      const previous = pending.get(event.id) || notices.get(event.id);
      if (previous && previous.version > event.version) return;
      if (event.status === 'unchanged') {
        pending.delete(event.id);
        notices.delete(event.id);
        renderExternalNotice();
        return;
      }
      pending.set(event.id, event);
      scheduleExternalChanges();
    }

    function retainExternalVersion() {
      const docState = getDocumentState();
      const event = notices.get(docState.id);
      if (event) {
        retained.delete(event.id);
        if (retained.size >= 20) retained.delete(retained.keys().next().value);
        retained.set(event.id, { generation: event.generation, version: event.version });
        pending.delete(event.id);
      }
      notices.delete(docState.id);
      renderExternalNotice();
    }

    async function drainExternalChanges() {
      if (externalRunning || externalUncertain) return;
      if (!getEditor() || !getSession() || getLoading() || getOperation() || getComposition()) {
        if (pending.size) scheduleExternalChanges();
        return;
      }
      externalRunning = true;
      const sessions = getSessions();
      try {
        for (const [id, event] of pending) {
          if (getLoading() || getOperation() || getComposition()) break;
          const owner = sessions.get(id);
          if (!owner) {
            if (!getTabs().some(tab => tab.id === id)) pending.delete(id);
            continue;
          }
          if ((owner.state.generation || 0) !== event.generation) {
            pending.delete(id);
            continue;
          }
          pending.delete(id);
          if (event.status !== 'changed') {
            notices.set(id, event);
            renderExternalNotice();
            continue;
          }
          if (owner === getSession()) {
            captureEdit();
            owner.cleanText = getCleanText();
            owner.state = getDocumentState();
          }
          if (externalSessionDirty(owner)) {
            notices.set(id, event);
            renderExternalNotice();
            continue;
          }
          await reloadExternal(event, false);
        }
      } finally {
        externalRunning = false;
        if (pending.size) scheduleExternalChanges();
      }
    }

    // Unlike normal commands this path never settles composition, blurs, or activates a tab.
    async function reloadExternal(event, discard) {
      if (externalUncertain || getLoading() || getOperation() || getComposition()) {
        pending.set(event.id, event);
        scheduleExternalChanges();
        return;
      }
      const owner = getSessions().get(event.id);
      if (!owner) return;
      const active = owner === getSession();
      const focused = doc?.activeElement || null;
      const activeView = captureSelection(true);
      let token;
      let applied = false;
      let old;
      let uncertain = false;
      setOperation(true);
      try {
        // Even an inactive reload briefly locks the shared editor and cancels its
        // debounce. Preserve the active tab's latest committed input first.
        const activeSession = getSession();
        captureEdit();
        activeSession.cleanText = getCleanText();
        activeSession.state = getDocumentState();
        if (!discard && externalSessionDirty(owner)) {
          notices.set(event.id, event);
          renderExternalNotice();
          return;
        }
        clearPendingTimers();
        setEditLocked(true);
        await Promise.all([...changeRequests]);
        await syncCommitted();
        const result = await desktop.externalPrepare(event.id, event.generation, event.version, discard);
        if (result?.busy) {
          pending.set(event.id, event);
          return;
        }
        if (!result?.token || !result.document) return;
        token = result.token;
        old = {
          owner,
          state: owner.state,
          history: owner.history,
          cleanText: owner.cleanText,
          baseline: owner.baseline,
          renderedText: owner.renderedText,
          hydratedText: owner.hydratedText,
          view: active ? captureSelection(true) : owner.view,
          mode: active ? getSourceMode() : owner.mode,
        };
        try {
          applyExternalDocument(result.document, owner, old.view, focused);
          applied = true;
        } catch (error) {
          try {
            restoreExternalSnapshot(old, focused);
          } catch (restoreError) {
            uncertain = true;
            externalRetry = async () => {
              restoreExternalSnapshot(old, focused);
              await desktop.externalFinish(event.id, token, false);
            };
            throw restoreError;
          }
          await desktop.externalFinish(event.id, token, false);
          token = null;
          throw error;
        }
        let committed;
        try {
          committed = await desktop.externalFinish(event.id, token, true);
        } catch {
          try {
            committed = await desktop.externalFinish(event.id, token, true);
          } catch (error) {
            uncertain = true;
            externalRetry = async () => {
              const confirmed = await desktop.externalFinish(event.id, token, true);
              if (!confirmed || confirmed.canceled || confirmed.stale) throw Error('加载确认仍未完成。');
              owner.state = confirmed;
              if (active) setDocumentState(confirmed);
              setTabs(confirmed.tabs || getTabs());
              notices.delete(event.id);
              retained.delete(event.id);
              renderTabs();
            };
            throw error;
          }
        }
        if (!committed || committed.canceled || committed.stale) {
          uncertain = true;
          try {
            restoreExternalSnapshot(old, focused);
            uncertain = false;
            externalRetry = null;
          } catch (restoreError) {
            externalRetry = async () => {
              restoreExternalSnapshot(old, focused);
              renderTabs();
            };
            throw restoreError;
          }
          throw Error('外部文件加载未确认，已保留原内容。');
        }
        owner.state = committed;
        if (active) setDocumentState(committed);
        setTabs(committed.tabs || getTabs());
        notices.delete(event.id);
        retained.delete(event.id);
        renderTabs();
        renderExternalNotice();
      } catch (error) {
        if (uncertain) {
          externalUncertain = true;
          setUncertain?.(true);
          renderExternalNotice();
          toast('加载确认或显示恢复失败。为保护内容已暂停编辑和保存，请点击“重试恢复”。', true);
        } else {
          notices.set(event.id, { ...event, status: 'error', message: error.message });
          renderExternalNotice();
          toast(error.message, true);
        }
      } finally {
        if (token && !applied && !uncertain) await desktop.externalFinish(event.id, token, false).catch(() => {});
        setLoading(false);
        if (!externalUncertain) {
          setOperation(false);
          setEditLocked(false);
          if (doc?.activeElement === focused || doc?.activeElement === doc?.body) {
            restoreExternalView(activeView, focused);
          }
        }
      }
    }

    let retrying = false;
    async function retryUncertain() {
      if (!externalRetry || retrying) return;
      retrying = true;
      try {
        await externalRetry();
        externalRetry = null;
        externalUncertain = false;
        setUncertain?.(false);
        setOperation(false);
        setLoading(false);
        setEditLocked(false);
        renderExternalNotice();
        scheduleExternalChanges();
      } catch (error) {
        toast(error.message, true);
      } finally {
        retrying = false;
      }
    }

    function forgetDocument(id) {
      pending.delete(id);
      notices.delete(id);
      retained.delete(id);
    }

    function dispose() {
      if (externalTimer) {
        clearTimeoutFn(externalTimer);
        externalTimer = null;
      }
    }

    return {
      queueExternalChange,
      scheduleExternalChanges,
      retainExternalVersion,
      renderExternalNotice,
      externalSessionDirty,
      drainExternalChanges,
      reloadExternal,
      retryUncertain,
      forgetDocument,
      dispose,
      isUncertain: () => externalUncertain,
      getRetry: () => externalRetry,
      pending,
      notices,
      retained,
    };
  }

  return { externalSessionDirty, create };
});
