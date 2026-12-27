'use strict';

import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';

// Viewport-bounded search match highlighting backed by MdDocSearch's paged Uint32Array index.
// Zero full-document DOM allocation even for 100,000+ matches.
export const setSearchStateEffect = StateEffect.define();

export const searchStateField = StateField.define({
  create() {
    return { matches: null, activeIndex: -1 };
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setSearchStateEffect)) {
        return effect.value || { matches: null, activeIndex: -1 };
      }
    }
    if (tr.docChanged && value.matches) {
      // Clear stale offsets immediately; MdDocSearch refreshes synchronously/next frame.
      return { matches: null, activeIndex: -1 };
    }
    return value;
  },
});

const hitMark = Decoration.mark({ class: 'cm-mddoc-search-hit' });
const currentMark = Decoration.mark({ class: 'cm-mddoc-search-current' });

function buildVisibleSearchDecorations(view) {
  const { matches, activeIndex } = view.state.field(searchStateField);
  if (!matches || !matches.length) return Decoration.none;
  const docLen = view.state.doc.length;
  const decos = [];
  const seen = new Set();

  for (const { from, to } of view.visibleRanges) {
    const count = matches.length;
    let idx = typeof matches.firstAtOrAfter === 'function' ? matches.firstAtOrAfter(from) : 0;
    if (idx < 0) idx = count - 1;
    // Include one match before `from` in case it spans across `from`.
    else if (idx > 0) idx--;
    for (let i = idx; i < count; i++) {
      const m = typeof matches.get === 'function' ? matches.get(i) : matches[i];
      if (!m) break;
      if (m.start >= to) break;
      if (m.end <= from) continue;
      if (seen.has(i)) continue;
      seen.add(i);
      const a = Math.max(0, Math.min(m.start, docLen));
      const b = Math.max(a, Math.min(m.end, docLen));
      if (b > a) {
        decos.push((i === activeIndex ? currentMark : hitMark).range(a, b));
      }
    }
  }

  decos.sort((a, b) => a.from - b.from || a.to - b.to);
  return Decoration.set(decos, true);
}

export const searchHighlightPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = buildVisibleSearchDecorations(view);
    }
    update(update) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.transactions.some(tr => tr.effects.some(e => e.is(setSearchStateEffect)))
      ) {
        this.decorations = buildVisibleSearchDecorations(update.view);
      }
    }
  },
  { decorations: v => v.decorations }
);

export const searchHighlightExtension = [searchStateField, searchHighlightPlugin];
