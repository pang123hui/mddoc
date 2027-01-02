'use strict';

import { Compartment, EditorState } from '@codemirror/state';
import { drawSelection, dropCursor, EditorView, keymap, placeholder as placeholderExt } from '@codemirror/view';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { GFM } from '@lezer/markdown';
import { liveConfigEffect, livePreviewExtension, resolveSafeLocalImageUrl, setTocHeadingsEffect } from './live-preview';
import { createLineStatusExtension, setLineStatusSavedEffect } from './line-status-gutter';
import { searchHighlightExtension, setSearchStateEffect } from './search-highlight';
import { execFormatCommand } from './commands';
import { clearMermaidCache, ensureMermaidLoaded, renderMermaidSvg, strictMermaidConfig } from './mermaid-policy';
import { ensureKatexLoaded, renderKatexHtml } from './katex-loader';
import { ensureHljsLoaded, syncHljsTheme } from './hljs-loader';
import { mapKindToHljsLang, rawHighlightExtension, setRawHighlightConfigEffect } from './raw-highlight';

// Single-engine CodeMirror 6 wrapper powering Live Preview, Markdown Source, and Raw TXT/C/H/JSON.
function create(container, options = {}) {
  if (!container) throw new Error('MdDocCM6.create requires a mount container');

  const {
    initialText = '',
    dark = false,
    sourceMode = false,
    readOnly = false,
    imageBase = '',
    placeholderText = '写下你的想法…',
    onInput = () => {},
    onSelectionChange = () => {},
    onScroll = () => {},
    onLineStatusSummary = () => {},
    onUndo = null,
    onRedo = null,
  } = options;

  const modeCompartment = new Compartment();
  const readOnlyCompartment = new Compartment();
  const editableCompartment = new Compartment();
  const languageCompartment = new Compartment();

  let currentDark = !!dark;
  let currentSourceMode = !!sourceMode;
  let currentRawMode = false;
  let currentRawKind = 'markdown';
  let currentReadOnly = !!readOnly;
  let currentImageBase = String(imageBase || '');
  let suppressInput = false;

  const markdownExt = markdown({ base: markdownLanguage, extensions: [GFM] });

  // Reserve app-level shortcuts (Ctrl+O, Ctrl+S, Ctrl+F, Ctrl+G, Ctrl+/, Ctrl+Z/Y handled by MdDocHistory).
  const customKeymap = keymap.of([
    {
      key: 'Mod-z',
      run: () => {
        if (typeof onUndo === 'function') { onUndo(); return true; }
        return false;
      },
    },
    {
      key: 'Mod-y',
      run: () => {
        if (typeof onRedo === 'function') { onRedo(); return true; }
        return false;
      },
    },
    {
      key: 'Mod-Shift-z',
      run: () => {
        if (typeof onRedo === 'function') { onRedo(); return true; }
        return false;
      },
    },
    {
      key: 'Mod-b',
      run: view => {
        if (currentRawMode || currentReadOnly || view.composing) return false;
        return execFormatCommand(view, 'bold');
      },
    },
    {
      key: 'Mod-i',
      run: view => {
        if (currentRawMode || currentReadOnly || view.composing) return false;
        return execFormatCommand(view, 'italic');
      },
    },
    {
      key: 'Mod-k',
      run: view => {
        if (currentRawMode || currentReadOnly || view.composing) return false;
        return execFormatCommand(view, 'link');
      },
    },
  ]);

  // Filter Mod-/ from defaultKeymap so app-level source toggle never triggers toggleComment.
  // Guard Tab / Shift-Tab in read-only mode so keyboard focus is never trapped (WCAG 2.1.2).
  const filteredDefaultKeymap = defaultKeymap.filter(binding => binding.key !== 'Mod-/');
  const guardedIndentWithTab = {
    key: 'Tab',
    run: view => (currentReadOnly ? false : indentWithTab.run(view)),
    shift: view => (currentReadOnly ? false : indentWithTab.shift(view)),
  };

  const updateListener = EditorView.updateListener.of(update => {
    if (update.docChanged && !suppressInput) {
      let count = 0;
      let singleDelta = null;
      update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        count++;
        if (count === 1) {
          singleDelta = {
            start: fromA,
            removed: toA > fromA ? update.startState.doc.sliceString(fromA, toA) : '',
            inserted: inserted.length ? inserted.toString() : '',
          };
        } else {
          singleDelta = null;
        }
      });
      onInput(update.state.doc.toString(), count === 1 ? singleDelta : null);
    }
    if (update.selectionSet || update.docChanged) {
      const sel = update.state.selection.main;
      onSelectionChange({
        anchor: sel.anchor,
        head: sel.head,
        from: sel.from,
        to: sel.to,
        direction: sel.anchor > sel.head ? 'backward' : 'forward',
      });
    }
  });

  const modeClassExt = isSource =>
    EditorView.editorAttributes.of({
      class: isSource ? 'cm-mddoc-source' : 'cm-mddoc-live',
    });

  const state = EditorState.create({
    doc: initialText,
    extensions: [
      EditorView.lineWrapping,
      drawSelection(),
      dropCursor(),
      placeholderExt(placeholderText),
      customKeymap,
      keymap.of([...filteredDefaultKeymap, guardedIndentWithTab]),
      languageCompartment.of(markdownExt),
      modeCompartment.of(modeClassExt(currentSourceMode)),
      readOnlyCompartment.of(EditorState.readOnly.of(currentReadOnly)),
      editableCompartment.of(EditorView.editable.of(!currentReadOnly)),
      livePreviewExtension,
      rawHighlightExtension,
      searchHighlightExtension,
      createLineStatusExtension(onLineStatusSummary),
      updateListener,
    ],
  });

  const view = new EditorView({ state, parent: container });
  syncHljsTheme(currentDark);

  // Apply initial live-preview config.
  view.dispatch({
    effects: liveConfigEffect.of({
      dark: currentDark,
      imageBase: currentImageBase,
      enabled: !currentSourceMode && !currentRawMode,
    }),
  });

  let scrollRaf = 0;
  const scrollHandler = () => {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (view.dom?.isConnected) onScroll(view.scrollDOM.scrollTop);
    });
  };
  view.scrollDOM.addEventListener('scroll', scrollHandler, { passive: true });

  const api = {
    view,
    get element() {
      return view.dom;
    },
    get scrollDOM() {
      return view.scrollDOM;
    },
    get contentDOM() {
      return view.contentDOM;
    },
    getValue() {
      return view.state.doc.toString();
    },
    setValue(text) {
      const next = String(text ?? '');
      suppressInput = true;
      try {
        if (next === view.state.doc.toString()) {
          // Reset cursor cleanly when loading another tab that happens to have identical text.
          if (view.state.selection.main.from !== 0 || view.state.selection.main.to !== 0) {
            view.dispatch({ selection: { anchor: 0 } });
          }
          return;
        }
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: next },
          selection: { anchor: 0 },
        });
      } finally {
        suppressInput = false;
      }
    },
    insertValue(markdownText, { internal = false } = {}) {
      if (currentReadOnly && !internal) return;
      const insert = String(markdownText ?? '');
      const sel = view.state.selection.main;
      const spec = {
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + insert.length },
        scrollIntoView: true,
      };
      if (!internal) spec.userEvent = 'input';
      view.dispatch(spec);
    },
    setSourceMode(isSource) {
      const next = !!isSource || currentRawMode;
      if (next === currentSourceMode) return;
      currentSourceMode = next;
      view.dispatch({
        effects: [
          modeCompartment.reconfigure(modeClassExt(currentSourceMode)),
          liveConfigEffect.of({ enabled: !currentSourceMode && !currentRawMode }),
        ],
      });
    },
    setRawMode(isRaw, kind = 'markdown') {
      const nextRaw = !!isRaw;
      const nextKind = String(kind || 'markdown');
      const rawLang = nextRaw ? mapKindToHljsLang(nextKind) : '';
      const nextSource = nextRaw ? true : currentSourceMode;
      currentRawMode = nextRaw;
      currentRawKind = nextKind;
      currentSourceMode = nextSource;
      view.dispatch({
        effects: [
          languageCompartment.reconfigure(nextRaw ? [] : markdownExt),
          modeCompartment.reconfigure(modeClassExt(currentSourceMode)),
          liveConfigEffect.of({ enabled: !currentSourceMode && !currentRawMode }),
          setRawHighlightConfigEffect.of({
            enabled: nextRaw && !!rawLang,
            lang: rawLang,
            dark: currentDark,
          }),
        ],
      });
      view.dom.dataset.docKind = nextKind;
    },
    setReadOnly(locked) {
      const next = !!locked;
      if (next === currentReadOnly) return;
      currentReadOnly = next;
      view.dispatch({
        effects: [
          readOnlyCompartment.reconfigure(EditorState.readOnly.of(currentReadOnly)),
          editableCompartment.reconfigure(EditorView.editable.of(!currentReadOnly)),
        ],
      });
    },
    setDark(isDark) {
      const next = !!isDark;
      if (next === currentDark) return;
      currentDark = next;
      syncHljsTheme(currentDark);
      const rawLang = currentRawMode ? mapKindToHljsLang(currentRawKind) : '';
      view.dispatch({
        effects: [
          liveConfigEffect.of({ dark: currentDark }),
          setRawHighlightConfigEffect.of({
            enabled: currentRawMode && !!rawLang,
            lang: rawLang,
            dark: currentDark,
          }),
        ],
      });
    },
    setImageBase(url) {
      const next = String(url || '');
      if (next === currentImageBase) return;
      currentImageBase = next;
      view.dispatch({
        effects: liveConfigEffect.of({ imageBase: currentImageBase }),
      });
    },
    getSelection() {
      const sel = view.state.selection.main;
      return {
        start: sel.from,
        end: sel.to,
        anchor: sel.anchor,
        head: sel.head,
        direction: sel.anchor > sel.head ? 'backward' : 'forward',
        scroll: view.scrollDOM.scrollTop,
      };
    },
    setSelection(anchor, head = anchor, scrollTop = null) {
      const len = view.state.doc.length;
      const a = Math.max(0, Math.min(len, Number(anchor) || 0));
      const h = Math.max(0, Math.min(len, Number(head) || 0));
      view.dispatch({
        selection: { anchor: a, head: h },
        scrollIntoView: scrollTop === null,
      });
      if (typeof scrollTop === 'number' && Number.isFinite(scrollTop)) {
        view.scrollDOM.scrollTop = Math.max(0, scrollTop);
      }
    },
    revealRange(from, to = from, { select = true, align = 'center' } = {}) {
      const len = view.state.doc.length;
      const a = Math.max(0, Math.min(len, Number(from) || 0));
      const b = Math.max(a, Math.min(len, Number(to) || a));
      const spec = {
        effects: EditorView.scrollIntoView(a, { y: align }),
      };
      if (select) spec.selection = { anchor: a, head: b };
      view.dispatch(spec);
    },
    getTopVisibleOffset(marginPx = 36) {
      try {
        const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop + marginPx);
        return block ? block.from : 0;
      } catch {
        return 0;
      }
    },
    getLineColumn(offset) {
      const len = view.state.doc.length;
      const clamped = Math.max(0, Math.min(len, Number(offset) || 0));
      const line = view.state.doc.lineAt(clamped);
      return {
        line: line.number,
        column: clamped - line.from + 1,
        totalLines: view.state.doc.lines,
      };
    },
    getOffsetForLineColumn(targetLine, targetColumn = 1) {
      const totalLines = view.state.doc.lines;
      const ln = Math.max(1, Math.min(totalLines, Math.trunc(Number(targetLine) || 1)));
      const col = Math.max(1, Math.trunc(Number(targetColumn) || 1));
      const line = view.state.doc.line(ln);
      const caret = Math.min(line.to, line.from + col - 1);
      return { start: line.from, end: line.to, caret, line: ln, column: caret - line.from + 1, totalLines };
    },
    setSearchHighlights(matches, activeIndex) {
      view.dispatch({
        effects: setSearchStateEffect.of({ matches: matches || null, activeIndex: Number.isInteger(activeIndex) ? activeIndex : -1 }),
      });
    },
    setLineStatusSaved(savedText) {
      view.dispatch({
        effects: setLineStatusSavedEffect.of(savedText === undefined ? null : savedText),
      });
    },
    setTocHeadings(items) {
      view.dispatch({
        effects: setTocHeadingsEffect.of(Array.isArray(items) ? items : []),
      });
    },
    execFormat(name, arg) {
      if (currentRawMode || currentReadOnly) return false;
      return execFormatCommand(view, name, arg);
    },
    focus(preventScroll = false) {
      if (preventScroll) {
        const top = view.scrollDOM.scrollTop;
        const left = view.scrollDOM.scrollLeft;
        view.contentDOM.focus({ preventScroll: true });
        view.scrollDOM.scrollTop = top;
        view.scrollDOM.scrollLeft = left;
      } else {
        view.focus();
      }
    },
    isSelectionVisible() {
      try {
        const pos = view.state.selection.main.head;
        const inRange = view.visibleRanges.some(r => pos >= r.from && pos <= r.to);
        if (!inRange) return false;
        const coords = view.coordsAtPos(pos);
        if (!coords) return false;
        const rect = view.scrollDOM.getBoundingClientRect();
        return coords.bottom > rect.top + 4 && coords.top < rect.bottom - 4;
      } catch {
        return false;
      }
    },
    hasFocus() {
      return view.hasFocus;
    },
    getStats() {
      return {
        domNodes: container.querySelectorAll('*').length,
        lines: view.state.doc.lines,
        length: view.state.doc.length,
        visibleRanges: view.visibleRanges.map(r => [r.from, r.to]),
        sourceMode: currentSourceMode,
        rawMode: currentRawMode,
      };
    },
    destroy() {
      if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
      view.scrollDOM.removeEventListener('scroll', scrollHandler);
      view.destroy();
    },
  };

  return api;
}

window.MdDocCM6 = {
  create,
  strictMermaidConfig,
  ensureMermaidLoaded,
  renderMermaidSvg,
  clearMermaidCache,
  ensureKatexLoaded,
  renderKatexHtml,
  ensureHljsLoaded,
  syncHljsTheme,
  resolveSafeLocalImageUrl,
};
