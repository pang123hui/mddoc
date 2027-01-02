'use strict';
// Owned single-row editor toolbar with crisp inline SVG icons and responsive overflow.
// Only chrome is measured. No document content or history is read during resizing.
window.MdDocToolbar = {
  create({ onFormat, onHistory, captureSelection, restoreSelection }) {
    const ICONS = {
      headings: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3v10M11 3v10M3 8h8M13.5 9.5l1.5 1.5-1.5 1.5"/></svg>',
      bold: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 3h4a2.5 2.5 0 0 1 0 5h-4zM4.5 8h4.5a2.5 2.5 0 0 1 0 5H4.5z"/></svg>',
      italic: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3H6.5M9.5 13H6M9 3 7 13"/></svg>',
      strike: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8h11M11 4.8C11 3.7 9.7 3 8 3S5 3.7 5 4.8c0 1.3 1.4 1.8 3 2.2M5 11.2c0 1.1 1.3 1.8 3 1.8s3-.7 3-1.8c0-.7-.4-1.2-1.1-1.6"/></svg>',
      quote: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4v8M6.5 6h6.5M6.5 10h5"/></svg>',
      list: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4h7M6 8h7M6 12h7"/><circle cx="3" cy="4" r=".9" fill="currentColor"/><circle cx="3" cy="8" r=".9" fill="currentColor"/><circle cx="3" cy="12" r=".9" fill="currentColor"/></svg>',
      'ordered-list': '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 4h6.5M6.5 8h6.5M6.5 12h6.5M2.5 3.5h1v3M2.5 8h1.8l-1.8 2h1.8"/></svg>',
      check: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3" width="4.5" height="4.5" rx="1"/><path d="M3.6 5.2l.9.9 1.6-1.7M9 5.2h4.5M9 11h4.5"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/></svg>',
      code: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5M9 3.5 7 12.5"/></svg>',
      'inline-code': '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 5 2.5 8l3 3M10.5 5l3 3-3 3"/></svg>',
      link: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.8 9.2 9.2 6.8M6 11.5l-1.3 1.3a2.4 2.4 0 1 1-3.4-3.4L2.6 8.1M10 4.5l1.3-1.3a2.4 2.4 0 1 1 3.4 3.4l-1.3 1.3"/></svg>',
      table: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2 6.5h12M6.5 6.5V13M10.5 6.5V13"/></svg>',
      undo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6H10a3.5 3.5 0 1 1 0 7H7M6.5 3.5 4 6l2.5 2.5"/></svg>',
      redo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 6H6a3.5 3.5 0 1 0 0 7h3M9.5 3.5 12 6 9.5 8.5"/></svg>',
    };

    const TOOLS = [
      ['headings', '标题'],
      ['bold', '粗体 Ctrl+B'],
      ['italic', '斜体 Ctrl+I'],
      ['strike', '删除线'],
      ['quote', '引用'],
      ['list', '无序列表'],
      ['ordered-list', '有序列表'],
      ['check', '任务列表'],
      ['code', '代码块'],
      ['inline-code', '行内代码'],
      ['link', '链接 Ctrl+K'],
      ['table', '表格'],
      ['undo', '撤销 Ctrl+Z'],
      ['redo', '重做 Ctrl+Shift+Z'],
    ];

    const toolbar = document.createElement('div');
    toolbar.id = 'editor-toolbar';
    toolbar.className = 'mddoc-toolbar';
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', '编辑工具栏');

    const format = document.createElement('div');
    format.className = 'toolbar-format toolbar-group';
    format.setAttribute('role', 'group');
    format.setAttribute('aria-label', '文字格式');

    const toolButtons = new Map();
    let headingMenu = null;

    for (const [type, label] of TOOLS) {
      const wrap = document.createElement('div');
      wrap.className = 'mddoc-tool-item';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mddoc-tool-btn';
      btn.dataset.type = type;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.innerHTML = ICONS[type] || '';
      toolButtons.set(type, btn);

      if (type === 'headings') {
        btn.setAttribute('aria-haspopup', 'menu');
        btn.setAttribute('aria-expanded', 'false');
        headingMenu = document.createElement('div');
        headingMenu.className = 'mddoc-heading-menu';
        headingMenu.setAttribute('role', 'menu');
        headingMenu.hidden = true;
        for (let lvl = 1; lvl <= 6; lvl++) {
          const opt = document.createElement('button');
          opt.type = 'button';
          opt.dataset.tag = 'h' + lvl;
          opt.setAttribute('role', 'menuitem');
          opt.textContent = `H${lvl} · ${lvl} 级标题`;
          opt.addEventListener('click', () => {
            headingMenu.hidden = true;
            btn.setAttribute('aria-expanded', 'false');
            onFormat?.('headings', lvl);
          });
          headingMenu.append(opt);
        }
        btn.addEventListener('click', event => {
          const next = headingMenu.hidden;
          headingMenu.hidden = !next;
          btn.setAttribute('aria-expanded', String(next));
          if (next && event.detail === 0) headingMenu.querySelector('button')?.focus();
        });
        wrap.append(btn, headingMenu);
      } else if (type === 'undo' || type === 'redo') {
        btn.addEventListener('click', () => onHistory?.(type));
        wrap.append(btn);
      } else {
        btn.addEventListener('click', () => onFormat?.(type));
        wrap.append(btn);
      }
      format.append(wrap);
    }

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

    const entries = groups.flatMap((group, index) =>
      [...group.children].map(node => ({ node, group, overflow: overflow[index] }))
    );
    toolbar.replaceChildren(format, insert, reading, more, panel);
    document.querySelector('#editor-area').prepend(toolbar);

    const priority = [
      'redo', 'undo', 'strike', 'inline-code', 'code', 'quote', 'check', 'italic',
      'insert-toc', 'insert-math', 'insert-diagram', 'insert-image', 'list', 'table', 'ordered-list',
      'link', 'page-width', 'font-smaller', 'font-size-value', 'font-larger', 'bold', 'headings',
    ];
    const key = entry => entry.node.id || entry.node.querySelector('button')?.dataset.type;
    const order = [...entries].sort((a, b) => priority.indexOf(key(a)) - priority.indexOf(key(b)));

    let source = false, plainText = false, frame = 0, savedSelection = null, restoring = false;

    function remember() {
      const active = document.activeElement;
      if (active?.closest('#editor')) savedSelection = captureSelection?.();
    }

    function hideMenus() {
      if (headingMenu) {
        headingMenu.hidden = true;
        toolButtons.get('headings')?.setAttribute('aria-expanded', 'false');
      }
    }

    function close(focus = false) {
      const wasOpen = !panel.hidden;
      panel.hidden = true;
      more.setAttribute('aria-expanded', 'false');
      hideMenus();
      if (wasOpen && focus && !more.hidden) more.focus({ preventScroll: true });
    }

    function visibility() {
      groups.forEach((group, index) => {
        group.hidden = !group.children.length || ((source && index === 0) || (plainText && index === 1));
      });
      overflow.forEach((group, index) => {
        group.hidden = !group.children.length || ((source && index === 0) || (plainText && index === 1));
      });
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
        return (
          visible.reduce((sum, node) => sum + node.getBoundingClientRect().width, 0) +
          Math.max(0, visible.length - 1) * parseFloat(style.columnGap || 0)
        );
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
      for (const entry of entries) if (entry.node.parentElement === entry.overflow) entry.overflow.append(entry.node);
      if (hadFocus && panel.contains(active)) more.focus({ preventScroll: true });
      else if (hadFocus && active?.isConnected) active.focus({ preventScroll: true });
    }

    function schedule() { if (!frame) frame = requestAnimationFrame(fit); }
    const observer = new ResizeObserver(schedule);
    observer.observe(toolbar);
    observer.observe(document.querySelector('#editor-area'));

    toolbar.addEventListener('focusin', event => {
      if (!toolbar.contains(event.relatedTarget)) savedSelection = captureSelection?.();
    });
    toolbar.addEventListener('mousedown', event => {
      if (!event.target.closest('button')) return;
      remember();
      event.preventDefault();
    }, true);
    toolbar.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button === more || button.dataset.type === 'headings') return;
      if (entries.some(entry => entry.group !== reading && entry.node.contains(button)) && savedSelection) {
        restoring = true;
        try { restoreSelection?.(savedSelection); } finally { restoring = false; }
      }
    }, true);
    toolbar.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button === more || button.dataset.type === 'headings') return;
      if (!entries.some(entry => entry.group === reading && entry.node.contains(button))) {
        if (!panel.hidden) close();
        savedSelection = captureSelection?.();
      }
    });

    more.addEventListener('click', event => {
      if (!panel.hidden) { close(); return; }
      hideMenus();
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
      const menuOpen = headingMenu && !headingMenu.hidden;
      if (event.key === 'Escape' && (!panel.hidden || menuOpen)) {
        const trigger = menuOpen ? toolButtons.get('headings') : more;
        event.preventDefault();
        event.stopPropagation();
        close();
        trigger?.focus({ preventScroll: true });
      }
    }, true);

    schedule();
    return {
      setPlainText(value) { plainText = value; savedSelection = null; close(); schedule(); },
      setSource(value) { source = value; savedSelection = null; close(); schedule(); },
      setLocked(value) { format.inert = value; insert.inert = value; overflow[0].inert = value; overflow[1].inert = value; },
      setHistoryState({ canUndo = false, canRedo = false } = {}) {
        const u = toolButtons.get('undo');
        const r = toolButtons.get('redo');
        if (u) u.setAttribute('aria-disabled', String(!canUndo));
        if (r) r.setAttribute('aria-disabled', String(!canRedo));
      },
      refresh: schedule,
    };
  },
};
