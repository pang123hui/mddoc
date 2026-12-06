'use strict';
// EXPERIMENT ONLY. No listeners, IPC, clipboard, fallback/replay or rollback.
// Runtime bindings are supplied only by the owned hidden test runner.
(function(scope) {
  const copy = value => JSON.parse(JSON.stringify(value));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function path(root, node) {
    const result = [];
    while (node && node !== root) {
      if (!node.parentNode) return null;
      result.unshift(Array.prototype.indexOf.call(node.parentNode.childNodes, node));
      node = node.parentNode;
    }
    return node === root ? result : null;
  }
  function create(runtime, candidateAPI, Lute, document) {
    let prepared, before, identities, payload, attempted = false, applied = false, phase = 'idle', reason;
    function read() {
      const live = runtime.read(), root = live.editor.vditor.ir.element, selection = document.getSelection();
      return {live, root, anchorNode: selection.anchorNode, focusNode: selection.focusNode, view: {
        epoch: live.epoch, editorId: live.editorId, documentId: live.documentId,
        documentGeneration: live.documentGeneration, revision: live.revision,
        mode: live.mode, focused: document.activeElement === root, ime: live.ime,
        selection: {anchorPath: path(root, selection.anchorNode), anchor: selection.anchorOffset,
          focusPath: path(root, selection.focusNode), focus: selection.focusOffset},
        markdown: live.editor.getValue(), ir: root.innerHTML,
        historyText: live.session.history.text, historyStats: live.session.history.stats,
        blocked: live.blocked, tabs: live.tabs
      }};
    }
    function current() {
      try {
        const now = read();
        return now.live.editor === identities.editor && now.root === identities.root &&
          now.live.session === identities.session && now.live.session.history === identities.history &&
          now.anchorNode === identities.anchorNode && now.focusNode === identities.focusNode && same(now.view, before);
      } catch { return false; }
    }
    function prepare(text, formats = ['text/plain'], fileCount = 0) {
      if (phase !== 'idle') throw Error('single-application-instance');
      const finish = (status, why) => { phase = status; reason = why; return {status: phase, reason}; };
      const pass = why => finish('passThrough', why);
      const now = read(), v = now.view, s = v.selection;
      if (v.mode !== 'rich' || !v.focused || v.ime || v.blocked) return pass('ineligible-view');
      if (v.historyText !== v.markdown) return finish('rejected','unflushed-history');
      if (!s.anchorPath || s.anchorPath.length !== 2 || s.anchorPath[1] !== 0 ||
          !same(s.anchorPath, s.focusPath)) return pass('selection-not-plain-paragraph');
      // Current production captureSelection/restoreSelection lose anchor/focus direction.
      if (s.anchor > s.focus) return pass('reverse-history-selection-unproven');
      const snapshot = {formats, fileCount, markdown: v.markdown, ir: v.ir,
        paragraph: s.anchorPath[0], selection: {anchor: s.anchor, focus: s.focus},
        activeId: v.documentId, expectedTabIds: v.tabs.map(tab => tab.id), tabs: v.tabs};
      const result = candidateAPI.prepare(snapshot, text, Lute, document);
      if (result.status !== 'prepared') {
        const unsupported = new Set(['unsupported-clipboard-formats','document-not-plain-paragraphs',
          'selection-not-plain-paragraph','target-autolink-unproven','raw-html-unproven',
          'selected-link-scheme-unproven','autolink-unproven','not-single-paragraph-input',
          'unsupported-inline-markup','post-spin-unsupported-markup','conversion-input-budget',
          'conversion-output-budget','node-budget']);
        return finish(unsupported.has(result.reason) ? 'passThrough' : 'rejected', result.reason);
      }
      // MdDocHistory.record intentionally does not create an entry for unchanged text.
      // Pass through BEFORE ownership; do not invent a no-op undo entry.
      if (result.markdown === v.markdown) return pass('no-text-change-history');
      // The current history trims old entries after record. Until trimmed-selection
      // lifecycle is proved, decline BEFORE ownership instead of failing after a write.
      const delta = runtime.historyChange(v.markdown, result.markdown);
      const entryBytes = 2 * (delta.removed.length + delta.inserted.length) + 128;
      if (v.historyStats.undo >= v.historyStats.maxEntries || v.historyStats.bytes + entryBytes > v.historyStats.maxBytes)
        return pass('history-limit-unproven');
      prepared = copy(result); before = copy(v);
      identities = {editor: now.live.editor, root: now.root, session: now.live.session,
        history: now.live.session.history, anchorNode: now.anchorNode, focusNode: now.focusNode};
      payload = {Markdown: prepared.markdown, Ir: prepared.ir, Selection: JSON.stringify(prepared.caret)};
      phase = 'prepared';
      return {status: phase, candidate: copy(payload), view: copy(before), result: copy(prepared)};
    }
    function apply(wireCandidate, capturedView) {
      if (attempted || phase !== 'prepared') return false;
      attempted = true;
      try {
        if (!same(wireCandidate, payload)) throw Error('candidate-binding-mismatch');
        // The coordinator captures only its documented view keys, not adapter-only guards.
        for (const key of ['epoch','editorId','documentId','documentGeneration','revision','mode','focused','ime','selection','markdown','ir'])
          if (!same(capturedView[key], before[key])) throw Error('coordinator-view-mismatch');
        if (!current()) throw Error('stale-application-view');
        phase = 'staging';
        const stagingDocument = document.implementation.createHTMLDocument('');
        const staging = stagingDocument.createElement('div'); staging.innerHTML = prepared.ir;
        let target = staging.children[prepared.caret.paragraph];
        for (const index of prepared.caret.nodePath) target = target?.childNodes[index];
        if (!target || prepared.caret.offset > (target.nodeType === 3 ? target.length : target.childNodes.length)) throw Error('invalid-candidate-caret');
        if (identities.editor.vditor.lute.VditorIRDOM2Md(staging.innerHTML) !== prepared.markdown) throw Error('candidate-markdown-mismatch');
        // Last live check immediately before the synchronous mutation section.
        if (!current()) throw Error('stale-application-view');
        const history = identities.history;
        runtime.beforeWrite();
        if (!current()) throw Error('stale-before-write');
        history.boundary(); history.select(runtime.captureHistorySelection());
        phase = 'dom-write';
        identities.root.replaceChildren(...Array.from(staging.childNodes));
        phase = 'selection';
        const range = document.createRange(); range.setStart(target, prepared.caret.offset); range.collapse(true);
        const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range);
        phase = 'history';
        runtime.recordApplied(prepared.markdown);
        history.boundary();
        if (history.text !== prepared.markdown || history.stats.undo !== before.historyStats.undo + 1 || history.stats.redo !== 0)
          throw Error('history-not-single-entry');
        if (identities.editor.getValue() !== prepared.markdown) throw Error('applied-markdown-mismatch');
        phase = 'applied'; applied = true; return true;
      } catch (error) {
        reason = String(error.message || error);
        // A throwing DOM/history operation may already have mutated state. Never restore
        // the old snapshot, retry, flush or replay. The owner must reconcile explicitly.
        return false;
      }
    }
    return Object.freeze({prepare, apply, capture: () => copy(read().view),
      inspect: () => ({attempted, applied, phase, reason: reason || null})});
  }
  scope.MdDocIRPasteApplication = Object.freeze({create});
})(typeof globalThis === 'object' ? globalThis : this);
