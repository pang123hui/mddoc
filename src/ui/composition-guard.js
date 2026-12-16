(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MdDocCompositionGuard = factory();
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function create({
    doc = typeof document !== 'undefined' ? document : null,
    getComposition,
    setComposition,
    getSession,
    getLoading,
    getSourceMode,
    getDocumentState,
    captureEdit,
    captureSelection,
    syncCommitted,
    onInput,
    clearChangedTimer,
    toast,
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
  }) {
    function finish(pending) {
      if (getComposition() !== pending) return;
      clearTimeoutFn(pending.timer);
      setComposition(null);
      try {
        if (getSession() === pending.owner && !getLoading()) {
          onInput();
          getSession().history.boundary();
        }
      } catch (error) {
        pending.error = error;
        if (!pending.waiting) toast(error.message || String(error), true);
      } finally {
        pending.resolve();
      }
    }

    function start(e) {
      const session = getSession();
      if (getLoading() || !session || getDocumentState()?.readOnly || !e.target.closest('#editor-area')) return;
      const currentComp = getComposition();
      if (currentComp?.ended) {
        finish(currentComp);
        if (currentComp.error) return;
      }
      if (getComposition()) return;
      captureEdit();
      session.history.boundary();
      session.history.select(captureSelection());
      clearChangedTimer();
      // Flush the already committed snapshot, never the subsequently changing DOM.
      syncCommitted().catch(error => toast(error.message || String(error), true));
      const pending = { owner: session, target: e.target, ended: false, timer: null };
      pending.done = new Promise(resolve => { pending.resolve = resolve; });
      setComposition(pending);
    }

    function end(e) {
      const pending = getComposition();
      if (!pending || pending.target !== e.target) return;
      pending.ended = true;
      // Allow target/bubble handlers and their next-task final input to settle.
      // A new composition explicitly closes this one before changing the DOM.
      pending.timer = setTimeoutFn(() => {
        pending.timer = setTimeoutFn(() => finish(pending), 0);
      }, 0);
    }

    async function settle() {
      const pending = getComposition();
      if (!pending) return;
      // Chromium can silently commit contenteditable composition on blur without an
      // end event. Leave its native candidate state untouched and ask for completion.
      if (!pending.ended && !getSourceMode()) throw Error('请先完成或取消输入法候选，再重试。');
      pending.waiting = true;
      const refocus = !pending.ended && doc?.activeElement === pending.target;
      if (!pending.ended) {
        pending.target.blur();
        await new Promise(resolve => setTimeoutFn(resolve, 0));
      }
      if (pending.ended) await pending.done;
      if (refocus && getSession() === pending.owner && doc?.activeElement === doc?.body) {
        pending.target.focus({ preventScroll: true });
      }
      if (pending.error) throw pending.error;
      if (getComposition()) {
        pending.waiting = false;
        throw Error('请先完成或取消输入法候选，再重试。');
      }
    }

    function guardControl(e) {
      const pending = getComposition();
      if (!pending || pending.ended || getSourceMode()) return;
      const control = e.target.closest('button,a,input,select,textarea,[role="button"],[role="tab"],.document-tab');
      if (!control || pending.target.contains(control)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!pending.controlBlocked) {
        pending.controlBlocked = true;
        toast('请先完成或取消输入法候选，再重试。', true);
      }
    }

    return {
      finish,
      start,
      end,
      settle,
      guardControl,
    };
  }

  return { create };
});
