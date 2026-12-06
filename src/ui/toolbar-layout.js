'use strict';
// Reparent the original controls, never clone editor actions or their event handlers.
// Only chrome is measured. No document content or history is read during resizing.
window.MdDocToolbar = {
  create({ editor, captureSelection, restoreSelection }) {
    const toolbar = editor.vditor.toolbar.element;
    toolbar.id = 'editor-toolbar';
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', '编辑工具栏');
    const format = document.createElement('div');
    format.className = 'toolbar-format toolbar-group';
    format.setAttribute('role', 'group');
    format.setAttribute('aria-label', '文字格式');
    // Separators belong to groups now; keep every original action and submenu.
    const items = [...toolbar.children].filter(node => node.querySelector('button'));
    format.append(...items);
    const insert = document.querySelector('.insert-actions');
    const reading = document.querySelector('.reading-controls');
    for (const group of [insert, reading]) group.classList.add('toolbar-group');
    insert.setAttribute('role', 'group');
    insert.setAttribute('aria-label', '插入内容');
    reading.setAttribute('role', 'group');
    const more = document.createElement('button');
    more.id = 'toolbar-more';
    more.type = 'button';
    more.textContent = '更多 ⋯';
    more.setAttribute('aria-label', '更多编辑工具');
    more.setAttribute('aria-haspopup', 'dialog');
    more.setAttribute('aria-expanded', 'false');
    more.setAttribute('aria-controls', 'toolbar-more-panel');
    const panel = document.createElement('div');
    panel.id = 'toolbar-more-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '更多编辑工具');
    const groups = [format, insert, reading];
    const overflow = groups.map(group => {
      const section = document.createElement('div');
      section.className = 'toolbar-overflow-group';
      section.setAttribute('role', 'group');
      section.setAttribute('aria-label', group.getAttribute('aria-label'));
      section.dataset.label = group.getAttribute('aria-label');
      panel.append(section);
      return section;
    });
    const entries = groups.flatMap((group, index) => [...group.children].map(node => ({ node, group, overflow: overflow[index] })));
    toolbar.replaceChildren(format, insert, reading, more, panel);
    document.querySelector('#editor-area').prepend(toolbar);
    // Collapse secondary actions first, then insertion and display controls only
    // when required. At ordinary narrow sizes the common formatting stays visible.
    const priority = ['redo', 'undo', 'strike', 'inline-code', 'code', 'quote', 'check', 'italic',
      'insert-toc', 'insert-math', 'insert-diagram', 'insert-image', 'list', 'table', 'ordered-list',
      'link', 'page-width', 'font-smaller', 'font-size-value', 'font-larger', 'bold', 'headings'];
    const key = entry => entry.node.id || entry.node.querySelector('button')?.dataset.type;
    const order = [...entries].sort((a, b) => priority.indexOf(key(a)) - priority.indexOf(key(b)));
    let source = false, plainText = false, frame = 0, savedSelection = null, restoring = false;
    function remember() {
      const active = document.activeElement;
      if (active?.closest('#editor,#source')) savedSelection = captureSelection();
    }
    function hideHints() {
      toolbar.querySelectorAll('.vditor-hint').forEach(node => { node.style.display = 'none'; });
    }
    function close(focus = false) {
      const wasOpen = !panel.hidden;
      panel.hidden = true;
      more.setAttribute('aria-expanded', 'false');
      hideHints();
      if (wasOpen && focus && !more.hidden) more.focus({ preventScroll: true });
    }
    function visibility() {
      groups.forEach((group, index) => { group.hidden = !group.children.length || ((source && index === 0) || (plainText && index === 1)); });
      overflow.forEach((group, index) => { group.hidden = !group.children.length || ((source && index === 0) || (plainText && index === 1)); });
    }
    function fit() {
      frame = 0;
      if (!toolbar.clientWidth) return;
      const active = document.activeElement;
      const hadFocus = toolbar.contains(active);
      close();
      for (const entry of entries) entry.group.append(entry.node);
      more.hidden = true;
      visibility();
      const style = getComputedStyle(toolbar);
      const available = toolbar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const required = () => {
        const visible = [...groups, more].filter(node => !node.hidden);
        return visible.reduce((sum, node) => sum + node.getBoundingClientRect().width, 0) + Math.max(0, visible.length - 1) * parseFloat(style.columnGap || 0);
      };
      if (required() > available) {
        more.hidden = false;
        for (const entry of order) {
          if (required() <= available) break;
          if ((source && entry.group === format) || (plainText && entry.group === insert)) continue;
          if (entry.group === reading) {
            entries.filter(item => item.group === reading).forEach(item => item.overflow.append(item.node));
          } else entry.overflow.append(entry.node);
          visibility();
        }
      }
      // Preserve the familiar original order inside each overflow section too.
      for (const entry of entries) if (entry.node.parentElement === entry.overflow) entry.overflow.append(entry.node);
      // Keep keyboard focus usable when a focused item moves into the closed panel.
      if (hadFocus && panel.contains(active)) more.focus({ preventScroll: true });
      else if (hadFocus && active?.isConnected) active.focus({ preventScroll: true });
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(fit); }
    const observer = new ResizeObserver(schedule);
    observer.observe(toolbar);
    // Height-only changes also invalidate the popup's available scroll area.
    observer.observe(document.querySelector('#editor-area'));
    toolbar.addEventListener('focusin', event => {
      if (!toolbar.contains(event.relatedTarget)) {
        savedSelection = captureSelection();
      }
    });
    toolbar.addEventListener('mousedown', event => {
      if (!event.target.closest('button')) return;
      remember();
      // Prevent pointer use from replacing the rich-text selection or textarea caret.
      event.preventDefault();
    }, true);
    toolbar.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button === more) return;
      if (entries.some(entry => entry.group !== reading && entry.node.contains(button)) && savedSelection) {
        restoring = true;
        try { restoreSelection(savedSelection); } finally { restoring = false; }
      }
    }, true);
    toolbar.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button === more) return;
      // Preserve native submenus, including their keyboard focus, rather than
      // closing their containing overflow panel before a choice can be made.
      const hint = button.parentElement.querySelector('.vditor-hint');
      if (hint?.style.display === 'block') {
        if (event.detail === 0) hint.querySelector('button')?.focus();
        return;
      }
      if (!entries.some(entry => entry.group === reading && entry.node.contains(button))) {
        if (!panel.hidden) close();
        savedSelection = captureSelection();
      }
    });
    more.addEventListener('click', event => {
      if (!panel.hidden) { close(); return; }
      hideHints();
      const room = document.querySelector('#editor-area').getBoundingClientRect().bottom - toolbar.getBoundingClientRect().bottom - 12;
      panel.style.maxHeight = Math.max(1, Math.min(420, room)) + 'px';
      panel.hidden = false;
      more.setAttribute('aria-expanded', 'true');
      if (event.detail === 0) [...panel.querySelectorAll('button:not(:disabled)')].find(button => button.getClientRects().length)?.focus();
    });
    more.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (panel.hidden) more.click();
        else [...panel.querySelectorAll('button:not(:disabled)')].find(button => button.getClientRects().length)?.focus();
      }
    });
    document.addEventListener('pointerdown', event => {
      if (!restoring && !toolbar.contains(event.target)) close();
    }, true);
    document.addEventListener('focusin', event => {
      if (!restoring && !toolbar.contains(event.target)) close();
    });
    document.addEventListener('keydown', event => {
      const hint = event.key === 'Escape' && [...toolbar.querySelectorAll('.vditor-hint')].find(node => node.style.display === 'block');
      if (event.key === 'Escape' && (!panel.hidden || hint)) {
        const trigger = panel.hidden ? hint?.parentElement.querySelector('button') : more;
        event.preventDefault(); event.stopPropagation(); close();
        trigger?.focus({ preventScroll: true });
      }
    }, true);
    schedule();
    return {
      setPlainText(value) { plainText = value; savedSelection = null; close(); schedule(); },
      setSource(value) { source = value; savedSelection = null; close(); schedule(); },
      setLocked(value) { format.inert = value; insert.inert = value; overflow[0].inert = value; overflow[1].inert = value; },
      refresh: schedule
    };
  }
};
