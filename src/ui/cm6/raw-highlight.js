'use strict';

import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import { ensureHljsLoaded, highlightSpans } from './hljs-loader';

// Lightweight viewport-only syntax highlighting for raw .c / .h / .json files.
// Reuses offline highlight.js without modifying document text, clipboard, or hidden mirrors.
export const setRawHighlightConfigEffect = StateEffect.define();
const rawHljsReadyEffect = StateEffect.define();

const MAX_SLICE_CHARS = 16384;
const MAX_LINE_CHARS = 4096;
const MAX_VISIBLE_LINES = 260;

function mapKindToHljsLang(kind) {
  const k = String(kind || '').toLowerCase();
  if (k === 'c' || k === 'h') return 'c';
  if (k === 'json') return 'json';
  return '';
}

const rawHighlightConfigField = StateField.define({
  create() {
    return { enabled: false, lang: '', dark: false };
  },
  update(value, tr) {
    let next = value;
    for (const e of tr.effects) {
      if (e.is(setRawHighlightConfigEffect)) {
        next = { ...next, ...e.value };
      }
    }
    return next;
  },
});

function appendLineBoundedSpan(decos, docText, baseOffset, from, to, cls) {
  if (!cls || to <= from) return;
  const mark = Decoration.mark({ class: cls });
  let segStart = from;
  for (let i = from; i < to; i++) {
    if (docText.charCodeAt(i) === 10) {
      if (i > segStart) decos.push(mark.range(baseOffset + segStart, baseOffset + i));
      segStart = i + 1;
    }
  }
  if (to > segStart) {
    decos.push(mark.range(baseOffset + segStart, baseOffset + to));
  }
}

function buildVisibleRawDecorations(view) {
  const cfg = view.state.field(rawHighlightConfigField);
  if (!cfg.enabled || !cfg.lang) return { decos: Decoration.none, needsHljs: false };
  if (typeof window === 'undefined' || !window.hljs) {
    return { decos: Decoration.none, needsHljs: true };
  }

  const doc = view.state.doc;
  const decos = [];
  let linesProcessed = 0;

  for (const range of view.visibleRanges) {
    if (linesProcessed >= MAX_VISIBLE_LINES) break;
    let curLine = doc.lineAt(range.from);
    const endLineNo = doc.lineAt(range.to).number;

    let chunkStart = -1;
    let chunkEnd = -1;

    const flushChunk = () => {
      if (chunkStart < 0 || chunkEnd <= chunkStart) return;
      const snippet = doc.sliceString(chunkStart, chunkEnd);
      const spans = highlightSpans(snippet, cfg.lang);
      if (Array.isArray(spans)) {
        for (const s of spans) {
          appendLineBoundedSpan(decos, snippet, chunkStart, s.from, s.to, s.cls);
        }
      }
      chunkStart = -1;
      chunkEnd = -1;
    };

    while (curLine.number <= endLineNo && linesProcessed < MAX_VISIBLE_LINES) {
      linesProcessed++;
      const lineLen = curLine.to - curLine.from;
      if (lineLen === 0 || lineLen > MAX_LINE_CHARS) {
        if (lineLen > MAX_LINE_CHARS) flushChunk();
        else if (chunkStart >= 0) chunkEnd = curLine.to;
      } else {
        if (chunkStart < 0) {
          chunkStart = curLine.from;
          chunkEnd = curLine.to;
        } else if (curLine.to - chunkStart > MAX_SLICE_CHARS) {
          flushChunk();
          chunkStart = curLine.from;
          chunkEnd = curLine.to;
        } else {
          chunkEnd = curLine.to;
        }
      }
      if (curLine.number >= doc.lines) break;
      curLine = doc.line(curLine.number + 1);
    }
    flushChunk();
  }

  return {
    decos: decos.length ? Decoration.set(decos, true) : Decoration.none,
    needsHljs: false,
  };
}

const rawHighlightPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      const built = buildVisibleRawDecorations(view);
      this.decorations = built.decos;
      this.loadingHljs = false;
      if (built.needsHljs) this.requestHljs(view);
    }
    requestHljs(view) {
      if (this.loadingHljs) return;
      this.loadingHljs = true;
      const cfg = view.state.field(rawHighlightConfigField);
      ensureHljsLoaded(cfg.dark)
        .then(() => {
          this.loadingHljs = false;
          if (view.dom?.isConnected) {
            view.dispatch({ effects: rawHljsReadyEffect.of(true) });
          }
        })
        .catch(() => {
          this.loadingHljs = false;
        });
    }
    update(update) {
      const relevantEffect = update.transactions.some(tr =>
        tr.effects.some(e => e.is(setRawHighlightConfigEffect) || e.is(rawHljsReadyEffect))
      );
      if (update.docChanged || update.viewportChanged || relevantEffect) {
        const built = buildVisibleRawDecorations(update.view);
        this.decorations = built.decos;
        if (built.needsHljs) this.requestHljs(update.view);
      }
    }
  },
  {
    decorations: v => v.decorations,
  }
);

export { mapKindToHljsLang };
export const rawHighlightExtension = [rawHighlightConfigField, rawHighlightPlugin];
