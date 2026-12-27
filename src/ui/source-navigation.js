/* Source/raw-text cursor position (line/column), Go-to-Line dialog, and error jump. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MdDocSourceNav = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function lineColumnAt(text, offset) {
    const str = typeof text === 'string' ? text : '';
    const clamped = Math.max(0, Math.min(str.length, Number.isInteger(offset) ? offset : 0));
    let line = 1, lineStart = 0;
    for (let i = 0; i < clamped; i++) {
      if (str.charCodeAt(i) === 10) {
        line++;
        lineStart = i + 1;
      }
    }
    return { line, column: clamped - lineStart + 1 };
  }

  function countLines(text) {
    const str = typeof text === 'string' ? text : '';
    let lines = 1;
    for (let i = 0; i < str.length; i++) {
      if (str.charCodeAt(i) === 10) lines++;
    }
    return lines;
  }

  function offsetForLineColumn(text, targetLine, targetColumn = 1) {
    const str = typeof text === 'string' ? text : '';
    const lineWanted = Math.max(1, Math.trunc(Number(targetLine) || 1));
    const colWanted = Math.max(1, Math.trunc(Number(targetColumn) || 1));
    let line = 1, lineStart = 0, totalLines = 1;
    let foundStart = -1, foundEnd = -1, foundLine = 1;
    for (let i = 0; i <= str.length; i++) {
      const atEnd = i === str.length;
      if (atEnd || str.charCodeAt(i) === 10) {
        const lineEnd = i > lineStart && str.charCodeAt(i - 1) === 13 ? i - 1 : i;
        if (foundStart < 0 && (line === lineWanted || atEnd)) {
          foundStart = lineStart;
          foundEnd = lineEnd;
          foundLine = line;
        }
        if (!atEnd) {
          totalLines++;
          line++;
          lineStart = i + 1;
        }
      }
    }
    if (foundStart < 0) {
      foundStart = lineStart;
      foundEnd = str.length;
      foundLine = totalLines;
    }
    const caret = Math.min(foundEnd, foundStart + colWanted - 1);
    return { start: foundStart, end: foundEnd, caret, line: foundLine, column: caret - foundStart + 1, totalLines };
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
    sourceEl,
    statusEl = null,
    isSource,
    getRevision = null,
    revealSourceRange,
    doc = typeof document !== 'undefined' ? document : null,
  }) {
    let timer = null, dialog = null, input = null, hintEl = null, errorEl = null, previous = null, destroyed = false;
    let lastRevision = null, lastLength = -1, lastStart = -1, lastEnd = -1, lastDir = '', lastVisible = false;

    function clearTimer() {
      if (timer !== null) { clearTimeout(timer); timer = null; }
    }

    function activeCaretOffset() {
      const start = sourceEl?.selectionStart || 0;
      const end = sourceEl?.selectionEnd || 0;
      return sourceEl?.selectionDirection === 'backward' ? start : end;
    }

    function renderCursorNow() {
      clearTimer();
      if (destroyed || !statusEl) return;
      const visible = !!isSource() && !!sourceEl;
      if (!visible) {
        if (lastVisible) { statusEl.hidden = true; statusEl.textContent = ''; lastVisible = false; }
        lastRevision = null; lastLength = -1; lastStart = -1; lastEnd = -1; lastDir = '';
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
      const pos = lineColumnAt(text, caret);
      const selected = Math.abs(end - start);
      statusEl.textContent = selected > 0
        ? `行 ${pos.line}, 列 ${pos.column} · 已选 ${selected.toLocaleString()}`
        : `行 ${pos.line}, 列 ${pos.column}`;
      statusEl.hidden = false;
    }

    function scheduleCursor() {
      clearTimer();
      if (destroyed || !statusEl) return;
      if (!isSource() || !sourceEl) {
        renderCursorNow();
        return;
      }
      if ((sourceEl.value?.length || 0) > 200000) {
        timer = setTimeout(renderCursorNow, 80);
      } else {
        renderCursorNow();
      }
    }

    function jumpTo(target) {
      if (destroyed || !isSource() || !sourceEl || !target) return false;
      const text = sourceEl.value || '';
      let start, end;
      if (Number.isInteger(target.offset) && target.offset >= 0) {
        const clamped = Math.max(0, Math.min(text.length, target.offset));
        start = clamped;
        end = Math.min(text.length, clamped + (Number.isInteger(target.length) && target.length > 0 ? target.length : 0));
      } else if (Number.isInteger(target.line) && target.line >= 1) {
        const pos = offsetForLineColumn(text, target.line, target.column || 1);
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
      if (destroyed || !isSource() || !sourceEl) return false;
      ensureDialog();
      if (!dialog) return false;
      const text = sourceEl.value || '';
      const total = countLines(text);
      const current = lineColumnAt(text, activeCaretOffset());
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
      dispose() {
        clearTimer();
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

  return { lineColumnAt, countLines, offsetForLineColumn, parseLineSpec, create };
});
