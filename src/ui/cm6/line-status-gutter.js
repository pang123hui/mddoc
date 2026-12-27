'use strict';

import { StateEffect, StateField } from '@codemirror/state';
import { EditorView, gutter, GutterMarker, ViewPlugin } from '@codemirror/view';

// Native CM6 viewport-only line status gutter backed by MdDocLineDiff.compare.
// Zero DOM cloning, zero hidden mirror, zero offscreen layout work.
// Large documents (> 64 KiB, <= 400 KiB) compute Myers diff asynchronously after
// an idle debounce so keystrokes stay sub-millisecond.
export const MAX_LINE_STATUS_CHARS = 400000;
const ASYNC_DIFF_THRESHOLD = 65536;

export const setLineStatusSavedEffect = StateEffect.define();
const setLineStatusResultEffect = StateEffect.define();

class StatusMarker extends GutterMarker {
  constructor(kind, deletionBefore, deletionAfter) {
    super();
    this.kind = kind; // 'clean' | 'unknown' | 'changed'
    this.deletionBefore = !!deletionBefore;
    this.deletionAfter = !!deletionAfter;
  }
  eq(other) {
    return (
      other instanceof StatusMarker &&
      this.kind === other.kind &&
      this.deletionBefore === other.deletionBefore &&
      this.deletionAfter === other.deletionAfter
    );
  }
  toDOM() {
    const el = document.createElement('div');
    el.className = 'cm-mddoc-status-marker cm-mddoc-status-' + this.kind;
    if (this.deletionBefore) el.classList.add('cm-mddoc-del-before');
    if (this.deletionAfter) el.classList.add('cm-mddoc-del-after');
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
}

const cleanMarker = new StatusMarker('clean', false, false);
const unknownMarker = new StatusMarker('unknown', false, false);
const changedMarker = new StatusMarker('changed', false, false);

function computeLineStatus(doc, savedText, cachedSavedLines) {
  if (savedText === null || savedText === undefined) {
    return { status: 'unknown', savedText: null, savedLines: null, changed: 0, deleted: 0, lineMarks: null, pending: false };
  }
  if (savedText.length > MAX_LINE_STATUS_CHARS || doc.length > MAX_LINE_STATUS_CHARS) {
    return { status: 'unknown', savedText, savedLines: null, changed: 0, deleted: 0, lineMarks: null, pending: false };
  }
  const currentText = doc.toString();
  if (savedText === currentText) {
    return { status: 'clean', savedText, savedLines: cachedSavedLines, changed: 0, deleted: 0, lineMarks: null, pending: false };
  }
  const diffApi = typeof window !== 'undefined' ? window.MdDocLineDiff : null;
  if (!diffApi || typeof diffApi.compare !== 'function') {
    return { status: 'unknown', savedText, savedLines: null, changed: 0, deleted: 0, lineMarks: null, pending: false };
  }
  const savedLines = cachedSavedLines || savedText.split('\n');
  const currentLines = currentText.split('\n');
  const result = diffApi.compare(savedLines, currentLines);
  if (!result || result.limited) {
    return { status: 'unknown', savedText, savedLines, changed: 0, deleted: 0, lineMarks: null, pending: false };
  }
  const lineMarks = new Map();
  let changed = 0;
  let deleted = 0;
  const totalLines = doc.lines;
  const states = result.states || [];
  for (let i = 0; i < states.length; i++) {
    if (states[i] === 'changed') {
      const lineNo = i + 1;
      if (lineNo >= 1 && lineNo <= totalLines) {
        const entry = lineMarks.get(lineNo) || { changed: false, delBefore: false, delAfter: false };
        entry.changed = true;
        lineMarks.set(lineNo, entry);
        changed++;
      }
    }
  }
  for (const del of result.deletions || []) {
    const idx = typeof del === 'number' ? del : del.index;
    deleted++;
    if (idx < totalLines) {
      const lineNo = idx + 1;
      const entry = lineMarks.get(lineNo) || { changed: false, delBefore: false, delAfter: false };
      entry.delBefore = true;
      lineMarks.set(lineNo, entry);
    } else if (totalLines > 0) {
      const entry = lineMarks.get(totalLines) || { changed: false, delBefore: false, delAfter: false };
      entry.delAfter = true;
      lineMarks.set(totalLines, entry);
    }
  }
  return { status: 'dirty', savedText, savedLines, changed, deleted, lineMarks, pending: false };
}

export const lineStatusField = StateField.define({
  create() {
    return { status: 'unknown', savedText: null, savedLines: null, changed: 0, deleted: 0, lineMarks: null, pending: false };
  },
  update(value, tr) {
    let savedText = value.savedText;
    let savedLines = value.savedLines;
    let forceRecompute = false;
    for (const effect of tr.effects) {
      if (effect.is(setLineStatusResultEffect)) {
        return effect.value;
      }
      if (effect.is(setLineStatusSavedEffect)) {
        if (effect.value !== savedText) {
          savedText = effect.value;
          savedLines = null;
        }
        forceRecompute = true;
      }
    }
    if (!tr.docChanged && !forceRecompute) return value;
    if (savedText === null || savedText === undefined || savedText.length > MAX_LINE_STATUS_CHARS || tr.state.doc.length > MAX_LINE_STATUS_CHARS) {
      return { status: 'unknown', savedText, savedLines: null, changed: 0, deleted: 0, lineMarks: null, pending: false };
    }
    // For large in-budget edits (> 64 KiB), defer Myers diff to an idle timer so typing never stalls.
    if (!forceRecompute && tr.docChanged && tr.state.doc.length > ASYNC_DIFF_THRESHOLD) {
      return { ...value, savedText, savedLines, pending: true };
    }
    return computeLineStatus(tr.state.doc, savedText, savedLines);
  },
});

export function createLineStatusExtension(onSummary) {
  let lastSummaryKey = '';

  const summaryListener = EditorView.updateListener.of(update => {
    const data = update.state.field(lineStatusField);
    if (data.pending) return;
    const key = `${data.status}:${data.changed}:${data.deleted}`;
    if (key !== lastSummaryKey) {
      lastSummaryKey = key;
      if (typeof onSummary === 'function') {
        onSummary({ status: data.status, changed: data.changed, deleted: data.deleted });
      }
    }
  });

  const asyncDiffPlugin = ViewPlugin.fromClass(
    class {
      constructor() {
        this.timer = null;
      }
      update(update) {
        const data = update.state.field(lineStatusField);
        if (!data.pending) {
          if (this.timer) { clearTimeout(this.timer); this.timer = null; }
          return;
        }
        if (this.timer && !update.docChanged) return;
        if (this.timer) clearTimeout(this.timer);
        const view = update.view;
        this.timer = setTimeout(() => {
          this.timer = null;
          if (!view.dom?.isConnected) return;
          const latest = view.state.field(lineStatusField);
          if (!latest.pending) return;
          const computed = computeLineStatus(view.state.doc, latest.savedText, latest.savedLines);
          view.dispatch({ effects: setLineStatusResultEffect.of(computed) });
        }, 160);
      }
      destroy() {
        if (this.timer) { clearTimeout(this.timer); this.timer = null; }
      }
    }
  );

  return [
    lineStatusField,
    asyncDiffPlugin,
    summaryListener,
    gutter({
      class: 'cm-mddoc-status-gutter',
      lineMarker(view, line) {
        const data = view.state.field(lineStatusField);
        if (data.status === 'unknown') return unknownMarker;
        if (data.status === 'clean' || !data.lineMarks) return cleanMarker;
        const lineNo = view.state.doc.lineAt(line.from).number;
        const mark = data.lineMarks.get(lineNo);
        if (!mark) return cleanMarker;
        if (mark.changed && !mark.delBefore && !mark.delAfter) return changedMarker;
        return new StatusMarker(mark.changed ? 'changed' : 'clean', mark.delBefore, mark.delAfter);
      },
      widgetMarker(view, _widget, block) {
        const data = view.state.field(lineStatusField);
        if (data.status === 'unknown') return unknownMarker;
        if (data.status === 'clean' || !data.lineMarks) return cleanMarker;
        const startLine = view.state.doc.lineAt(block.from).number;
        const endLine = view.state.doc.lineAt(Math.max(block.from, block.to)).number;
        let hasChanged = false;
        const delBefore = !!data.lineMarks.get(startLine)?.delBefore;
        const delAfter = !!data.lineMarks.get(endLine)?.delAfter;
        for (let ln = startLine; ln <= endLine; ln++) {
          if (data.lineMarks.get(ln)?.changed) { hasChanged = true; break; }
        }
        if (!delBefore && !delAfter) return hasChanged ? changedMarker : cleanMarker;
        return new StatusMarker(hasChanged ? 'changed' : 'clean', delBefore, delAfter);
      },
      lineMarkerChange(update) {
        return (
          update.docChanged ||
          update.transactions.some(tr =>
            tr.effects.some(e => e.is(setLineStatusSavedEffect) || e.is(setLineStatusResultEffect))
          )
        );
      },
    }),
  ];
}
