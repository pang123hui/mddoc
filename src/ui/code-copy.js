'use strict';
const ownedCodeCopyControls = new WeakSet();
function ownsCodeCopy(target) {
  for (let node = target; node; node = node.parentElement) if (ownedCodeCopyControls.has(node)) return true;
  return false;
}

// Called only by Vditor's supported hljs.renderMenu creation hook, with an owned
// editor/preview root. No observer, global selector, permissions or IPC needed.
function installCodeCopy(control, code, root) {
  const preview = code.parentElement;
  if (code.tagName !== 'CODE' || preview?.tagName !== 'PRE' || !root?.contains(code)) return;
  const button = control.lastElementChild;
  const field = control.firstElementChild;
  if (button?.tagName !== 'SPAN' || field?.tagName !== 'TEXTAREA') return;
  const document = control.ownerDocument;
  if (ownedCodeCopyControls.has(control)) return;
  ownedCodeCopyControls.add(control);
  const block = preview.parentElement;
  const label = button.getAttribute('aria-label') || '复制';
  button.removeAttribute('onclick');
  button.removeAttribute('onmouseover');
  button.setAttribute('role', 'button');
  button.setAttribute('tabindex', '0');
  control.classList.add('mddoc-code-copy');
  control.contentEditable = 'false';
  field.readOnly = true;
  field.tabIndex = -1;
  // Both owned render paths disable line numbers. Avoid layout-dependent
  // innerText for offscreen callouts, preserving upstream LF/NBSP conventions.
  if (!code.classList.contains('highlight-chroma')) field.value = code.textContent.replace(/\n$/, '').replace(/\u00a0/g, ' ');
  const stop = event => { event.preventDefault(); event.stopImmediatePropagation(); };
  const reset = () => button.setAttribute('aria-label', label);
  const copy = event => {
    stop(event);
    if (!event.isTrusted || !control.isConnected || control.parentElement !== preview ||
        code.parentElement !== preview || button.parentElement !== control ||
        field.parentElement !== control || preview.parentElement !== block ||
        !root?.contains(block) || code.previousElementSibling !== control) return;
    const active = document.activeElement;
    const selection = document.defaultView.getSelection();
    const saved = selection?.rangeCount ? {
      anchor: selection.anchorNode, anchorOffset: selection.anchorOffset,
      focus: selection.focusNode, focusOffset: selection.focusOffset
    } : null;
    const input = active && typeof active.selectionStart === 'number'
      ? [active.selectionStart, active.selectionEnd, active.selectionDirection] : null;
    let copied = false;
    let temporary;
    try {
      // Outside the editor: its copy formatters must not substitute selected
      // Markdown/callout text for the explicit code payload.
      temporary = document.createElement('textarea');
      temporary.value = field.value;
      temporary.readOnly = true;
      temporary.tabIndex = -1;
      temporary.style.cssText = 'position:fixed;left:-10000px;top:0;opacity:0';
      document.body.append(temporary);
      temporary.focus({preventScroll: true});
      temporary.select();
      copied = document.execCommand('copy') === true;
    } catch { /* A denied/failed write must never claim success. */ }
    finally {
      temporary?.remove();
      try {
        if (saved?.anchor.isConnected && saved.focus.isConnected) {
          selection.setBaseAndExtent(saved.anchor, saved.anchorOffset, saved.focus, saved.focusOffset);
        } else if (!saved) selection?.removeAllRanges();
      } catch { /* A synchronous copy listener may rebuild the saved selection. */ }
      finally {
        try {
          // Selection restoration can focus the editing host. Restore actual
          // focus last, even if saved DOM offsets became invalid.
          if (active?.isConnected) active.focus({preventScroll: true});
          if (input && active?.isConnected) active.setSelectionRange(...input);
        } finally { button.setAttribute('aria-label', copied ? '已复制' : '复制失败，请重试'); }
      }
    }
  };
  // Keep pointer activation from entering/editing the disposable IR preview.
  button.addEventListener('pointerdown', stop);
  button.addEventListener('mousedown', stop);
  button.addEventListener('click', copy);
  button.addEventListener('dblclick', stop);
  button.addEventListener('mouseenter', reset);
  button.addEventListener('focus', reset);
  button.addEventListener('keydown', event => {
    if (!event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey &&
        (event.key === 'Enter' || event.key === ' ')) {
      if (event.repeat) stop(event); else copy(event);
    }
  });
  button.addEventListener('keyup', event => {
    if (event.key === 'Enter' || event.key === ' ') stop(event);
  });
}

if (typeof module === 'object' && module.exports) module.exports = {installCodeCopy, owns: ownsCodeCopy};
else window.MdDocCodeCopy = {install: installCodeCopy, owns: ownsCodeCopy};
