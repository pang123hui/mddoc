/* Source/raw-text cursor position (line/column), Go-to-Line dialog, and error jump. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MdDocSourceNav = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function buildLineStarts(text) {
    const str = typeof text === 'string' ? text : '';
    const starts = [0];
    let pos = str.indexOf('\n', 0);
    while (pos !== -1) {
      starts.push(pos + 1);
      pos = str.indexOf('\n', pos + 1);
    }
    return Uint32Array.from(starts);
  }

  function lineColumnFromStarts(starts, length, offset) {
    const clamped = Math.max(0, Math.min(length, Number.isInteger(offset) ? offset : 0));
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= clamped) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: clamped - starts[lo] + 1 };
  }

  function offsetFromStarts(text, starts, targetLine, targetColumn = 1) {
    const str = typeof text === 'string' ? text : '';
    const totalLines = starts.length;
    const lineWanted = Math.max(1, Math.trunc(Number(targetLine) || 1));
    const colWanted = Math.max(1, Math.trunc(Number(targetColumn) || 1));
    const idx = Math.min(totalLines - 1, lineWanted - 1);
    const foundStart = starts[idx];
    const nextStart = idx + 1 < totalLines ? starts[idx + 1] - 1 : str.length;
    const foundEnd = nextStart > foundStart && str.charCodeAt(nextStart - 1) === 13 ? nextStart - 1 : nextStart;
    const caret = Math.min(foundEnd, foundStart + colWanted - 1);
    return { start: foundStart, end: foundEnd, caret, line: idx + 1, column: caret - foundStart + 1, totalLines };
  }

  function lineColumnAt(text, offset) {
    const str = typeof text === 'string' ? text : '';
    const clamped = Math.max(0, Math.min(str.length, Number.isInteger(offset) ? offset : 0));
    let line = 1, lineStart = 0;
    let pos = str.indexOf('\n', 0);
    while (pos !== -1 && pos < clamped) {
      line++;
      lineStart = pos + 1;
      pos = str.indexOf('\n', lineStart);
    }
    return { line, column: clamped - lineStart + 1 };
  }

  function countLines(text) {
    const str = typeof text === 'string' ? text : '';
    let lines = 1;
    let pos = str.indexOf('\n', 0);
    while (pos !== -1) {
      lines++;
      pos = str.indexOf('\n', pos + 1);
    }
    return lines;
  }

  function offsetForLineColumn(text, targetLine, targetColumn = 1) {
    const str = typeof text === 'string' ? text : '';
    const starts = buildLineStarts(str);
    return offsetFromStarts(str, starts, targetLine, targetColumn);
  }

  function parseLineSpec(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;
    const match = /^:?(\d+)(?:[:,\s]+(\d+))?$/.exec(text);
    if (!match) return null;
    const line = Number(match[1]);
    const column = match[2] ? Number(match[2]) : 1;
    if (!Number.isSafeInteger(line) || line < 1 || !Number.isSafeInteger(column) || column < 1) return null;
    return { line, column };
  }

  function create({
    sourceEl = null,
    getEditor = null,
    statusEl = null,
    isSource,
    getRevision = null,
    revealSourceRange,
    doc = typeof document !== 'undefined' ? document : null,
  }) {
    let timer = null, dialog = null, input = null, hintEl = null, errorEl = null, previous = null, destroyed = false;
    let lastRevision = null, lastLength = -1, lastStart = -1, lastEnd = -1, lastDir = '', lastVisible = false;
    let indexStarts = null, indexRevision = null, indexLength = -1, indexTextRef = null;

    function clearLineIndex() {
      indexStarts = null;
      indexRevision = null;
      indexLength = -1;
      indexTextRef = null;
    }

    function ensureLineStarts(text, rev) {
      if (indexStarts && text.length === indexLength) {
        if ((rev !== null && rev === indexRevision) || (rev === null && text === indexTextRef)) {
          return indexStarts;
        }
      }
      indexStarts = buildLineStarts(text);
      indexRevision = rev;
      indexLength = text.length;
      indexTextRef = rev === null ? text : null;
      return indexStarts;
    }

    function clearTimer() {
      if (timer !== null) { clearTimeout(timer); timer = null; }
    }

    function cmEditor() {
      const ed = typeof getEditor === 'function' ? getEditor() : null;
      return ed && typeof ed.getLineColumn === 'function' ? ed : null;
    }

    function activeCaretOffset() {
      const ed = cmEditor();
      if (ed) {
        const sel = ed.getSelection();
        return sel.head ?? sel.end ?? 0;
      }
      const start = sourceEl?.selectionStart || 0;
      const end = sourceEl?.selectionEnd || 0;
      return sourceEl?.selectionDirection === 'backward' ? start : end;
    }

    function renderCursorNow() {
      clearTimer();
      if (destroyed) return;
      const ed = cmEditor();
      const visible = !!isSource() && !!(ed || sourceEl);
      if (!visible) {
        if (statusEl && lastVisible) { statusEl.hidden = true; statusEl.textContent = ''; lastVisible = false; }
        lastRevision = null; lastLength = -1; lastStart = -1; lastEnd = -1; lastDir = '';
        clearLineIndex();
        return;
      }
      if (!statusEl) return;
      if (ed) {
        const sel = ed.getSelection();
        const rev = typeof getRevision === 'function' ? getRevision() : null;
        if (lastVisible && rev !== null && rev === lastRevision && sel.start === lastStart && sel.end === lastEnd && sel.direction === lastDir) return;
        lastRevision = rev; lastStart = sel.start; lastEnd = sel.end; lastDir = sel.direction || ''; lastVisible = true;
        const pos = ed.getLineColumn(sel.head ?? sel.end ?? 0);
        const selected = Math.abs((sel.end || 0) - (sel.start || 0));
        statusEl.textContent = selected > 0
          ? `行 ${pos.line}, 列 ${pos.column} · 已选 ${selected.toLocaleString()}`
          : `行 ${pos.line}, 列 ${pos.column}`;
        statusEl.hidden = false;
        return;
      }
      const text = sourceEl.value || '';
      const rev = typeof getRevision === 'function' ? getRevision() : null;
      const start = sourceEl.selectionStart || 0;
      const end = sourceEl.selectionEnd || 0;
      const dir = sourceEl.selectionDirection || '';
      if (lastVisible && rev !== null && rev === lastRevision && text.length === lastLength && start === lastStart && end === lastEnd && dir === lastDir) return;
      lastRevision = rev; lastLength = text.length; lastStart = start; lastEnd = end; lastDir = dir; lastVisible = true;
      const caret = activeCaretOffset();
      let pos;
      if (text.length >= 16384) {
        pos = lineColumnFromStarts(ensureLineStarts(text, rev), text.length, caret);
      } else {
        clearLineIndex();
        pos = lineColumnAt(text, caret);
      }
      const selected = Math.abs(end - start);
      statusEl.textContent = selected > 0
        ? `行 ${pos.line}, 列 ${pos.column} · 已选 ${selected.toLocaleString()}`
        : `行 ${pos.line}, 列 ${pos.column}`;
      statusEl.hidden = false;
    }

    function scheduleCursor() {
      clearTimer();
      if (destroyed) return;
      const ed = cmEditor();
      if (!isSource() || !(ed || sourceEl)) {
        renderCursorNow();
        return;
      }
      if (!statusEl) return;
      if (!ed && (sourceEl.value?.length || 0) > 200000) {
        timer = setTimeout(renderCursorNow, 80);
      } else {
        renderCursorNow();
      }
    }

    function jumpTo(target) {
      const ed = cmEditor();
      if (destroyed || !isSource() || !(ed || sourceEl) || !target) return false;
      let start, end;
      if (ed) {
        const len = ed.getValue().length;
        if (Number.isInteger(target.offset) && target.offset >= 0) {
          const clamped = Math.max(0, Math.min(len, target.offset));
          start = clamped;
          end = Math.min(len, clamped + (Number.isInteger(target.length) && target.length > 0 ? target.length : 0));
        } else if (Number.isInteger(target.line) && target.line >= 1) {
          const pos = ed.getOffsetForLineColumn(target.line, target.column || 1);
          start = pos.caret;
          end = pos.caret;
        } else {
          return false;
        }
        revealSourceRange(start, end);
        renderCursorNow();
        return true;
      }
      const text = sourceEl.value || '';
      const rev = typeof getRevision === 'function' ? getRevision() : null;
      if (Number.isInteger(target.offset) && target.offset >= 0) {
        const clamped = Math.max(0, Math.min(text.length, target.offset));
        start = clamped;
        end = Math.min(text.length, clamped + (Number.isInteger(target.length) && target.length > 0 ? target.length : 0));
      } else if (Number.isInteger(target.line) && target.line >= 1) {
        let pos;
        if (text.length >= 16384) {
          pos = offsetFromStarts(text, ensureLineStarts(text, rev), target.line, target.column || 1);
        } else {
          clearLineIndex();
          pos = offsetForLineColumn(text, target.line, target.column || 1);
        }
        start = pos.caret;
        end = pos.caret;
      } else {
        return false;
      }
      revealSourceRange(start, end);
      renderCursorNow();
      return true;
    }

    function closeDialog(restore = true) {
      if (!dialog?.open) return;
      dialog.close();
      const target = previous;
      previous = null;
      if (restore && target?.isConnected) target.focus({ preventScroll: true });
    }

    function ensureDialog() {
      if (dialog || !doc) return;
      dialog = doc.createElement('dialog');
      dialog.className = 'goto-line-dialog';
      dialog.setAttribute('aria-label', '跳转到行');
      dialog.setAttribute('aria-modal', 'true');
      const head = doc.createElement('div');
      head.className = 'goto-line-head';
      const title = doc.createElement('h2');
      title.textContent = '跳转到行';
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = '关闭';
      closeBtn.setAttribute('aria-label', '关闭跳转对话框');
      head.append(title, closeBtn);
      hintEl = doc.createElement('p');
      hintEl.className = 'goto-line-hint';
      const form = doc.createElement('form');
      form.className = 'goto-line-form';
      input = doc.createElement('input');
      input.type = 'text';
      input.className = 'goto-line-input';
      input.placeholder = '输入行号或 行:列（如 42 或 42:10）';
      input.setAttribute('aria-label', '行号或行列');
      input.autocomplete = 'off';
      input.spellcheck = false;
      const submit = doc.createElement('button');
      submit.type = 'submit';
      submit.className = 'goto-line-submit';
      submit.textContent = '跳转';
      form.append(input, submit);
      errorEl = doc.createElement('p');
      errorEl.className = 'goto-line-error';
      errorEl.setAttribute('role', 'status');
      errorEl.hidden = true;
      dialog.append(head, hintEl, form, errorEl);
      doc.body.append(dialog);

      closeBtn.addEventListener('click', () => closeDialog(true));
      dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(true); });
      dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeDialog(true);
      });
      input.addEventListener('input', () => { errorEl.hidden = true; errorEl.textContent = ''; });
      form.addEventListener('submit', event => {
        event.preventDefault();
        const spec = parseLineSpec(input.value);
        if (!spec) {
          errorEl.textContent = '请输入有效正整数行号（或 行:列）。';
          errorEl.hidden = false;
          input.focus();
          return;
        }
        closeDialog(false);
        jumpTo(spec);
      });
    }

    function openGotoLine() {
      const ed = cmEditor();
      if (destroyed || !isSource() || !(ed || sourceEl)) return false;
      ensureDialog();
      if (!dialog) return false;
      let total, current;
      if (ed) {
        const pos = ed.getLineColumn(activeCaretOffset());
        total = pos.totalLines;
        current = pos;
      } else {
        const text = sourceEl.value || '';
        const rev = typeof getRevision === 'function' ? getRevision() : null;
        if (text.length >= 16384) {
          const starts = ensureLineStarts(text, rev);
          total = starts.length;
          current = lineColumnFromStarts(starts, text.length, activeCaretOffset());
        } else {
          clearLineIndex();
          total = countLines(text);
          current = lineColumnAt(text, activeCaretOffset());
        }
      }
      hintEl.textContent = `当前第 ${current.line} 行，第 ${current.column} 列 · 共 ${total.toLocaleString()} 行`;
      errorEl.hidden = true;
      errorEl.textContent = '';
      if (!dialog.open) {
        previous = doc.activeElement;
        dialog.showModal();
      }
      input.value = String(current.line);
      input.focus();
      input.select();
      return true;
    }

    const onSourceSelect = () => scheduleCursor();
    if (sourceEl) {
      sourceEl.addEventListener('click', onSourceSelect);
      sourceEl.addEventListener('keyup', onSourceSelect);
      sourceEl.addEventListener('select', onSourceSelect);
      sourceEl.addEventListener('focus', onSourceSelect);
    }

    return {
      updateCursor: scheduleCursor,
      updateCursorNow: renderCursorNow,
      jumpTo,
      openGotoLine,
      closeDialog: (restore = true) => closeDialog(restore),
      get hasLineIndex() { return indexStarts !== null; },
      dispose() {
        clearTimer();
        clearLineIndex();
        destroyed = true;
        if (sourceEl) {
          sourceEl.removeEventListener('click', onSourceSelect);
          sourceEl.removeEventListener('keyup', onSourceSelect);
          sourceEl.removeEventListener('select', onSourceSelect);
          sourceEl.removeEventListener('focus', onSourceSelect);
        }
        dialog?.close?.();
        dialog?.remove?.();
        dialog = null;
        input = null;
        hintEl = null;
        errorEl = null;
        previous = null;
        lastRevision = null;
      },
    };
  }

  return { buildLineStarts, lineColumnFromStarts, offsetFromStarts, lineColumnAt, countLines, offsetForLineColumn, parseLineSpec, create };
});
