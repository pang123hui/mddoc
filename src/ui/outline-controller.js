/* Document outline controller: rendering, incremental filtering, active sync, and jump-to-heading. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./editor-tools') : root.MdDocEditorTools);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MdDocOutline = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (editorTools) {
  'use strict';

  function filterIndices(items, query) {
    const words = String(query || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const matched = [];
    if (!words.length) {
      for (let i = 0; i < items.length; i++) matched.push(i);
      return matched;
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const haystack = ('h' + item.level + ' ' + (item.text || '')).toLocaleLowerCase();
      if (words.every(word => haystack.includes(word))) matched.push(i);
    }
    return matched;
  }

  function toJumpCommands(items, { sourceMode = false, onJump = () => {} } = {}) {
    return items.map((item, index) => {
      const level = Number(item.level) || 1;
      const indent = '\u00a0\u00a0'.repeat(Math.max(0, level - 1));
      const text = item.text || '(无标题)';
      return {
        id: 'heading-' + index,
        label: indent + 'H' + level + ' · ' + text,
        shortcut: sourceMode && Number.isInteger(item.line) ? ('第 ' + item.line + ' 行') : ('H' + level),
        keywords: 'h' + level + ' ' + text + (item.line ? ' ' + item.line : ''),
        run: () => onJump(index),
      };
    });
  }

  function create({
    nav,
    filterWrap = null,
    filterInput = null,
    filterClear = null,
    getEditor,
    isSource,
    isRaw,
    getRawLabel,
    getSourceEl,
    getDocumentId = () => '',
    getDocumentKind = () => 'markdown',
    revealSourceRange,
    focusEditor = () => {},
    onStateChange = () => {},
    doc = typeof document !== 'undefined' ? document : null,
  }) {
    let items = [], key = '', buttons = [], active = -1, topLevel = false, filterQuery = '';
    let emptyFilterEl = null, suppressScrollUntil = 0;

    function syncExternal() {
      onStateChange({ items, topLevel, active });
    }

    function applyFilter() {
      const raw = isRaw();
      const hasItems = !raw && items.length > 0;
      if (filterWrap) filterWrap.hidden = !hasItems;
      if (filterClear) filterClear.hidden = !filterQuery;
      if (!hasItems) {
        if (emptyFilterEl) emptyFilterEl.hidden = true;
        return;
      }
      const matched = new Set(filterIndices(items, filterQuery));
      for (let i = 0; i < buttons.length; i++) {
        buttons[i].hidden = !matched.has(i);
      }
      if (emptyFilterEl) emptyFilterEl.hidden = matched.size > 0;
    }

    function setFilter(value) {
      filterQuery = String(value || '');
      if (filterInput && filterInput.value !== filterQuery) filterInput.value = filterQuery;
      applyFilter();
    }

    function resetFilter() {
      setFilter('');
    }

    function setActive(index) {
      if (index === active) return;
      const old = buttons[active], next = buttons[index];
      if (old) { old.classList.remove('active'); old.removeAttribute('aria-current'); }
      if (next) { next.classList.add('active'); next.setAttribute('aria-current', 'location'); }
      active = index;
      syncExternal();
    }

    function updateActive(fromScroll = false) {
      if (fromScroll && Date.now() < suppressScrollUntil) return;
      let index = -1;
      if (isSource()) {
        const el = getSourceEl();
        if (el) index = editorTools.lastAtOrBefore(items.length, i => items[i].start, el.selectionStart);
      } else {
        const root = getEditor()?.vditor?.ir?.element;
        if (root) {
          const top = root.getBoundingClientRect().top + 36;
          if (topLevel) index = editorTools.lastAtOrBefore(items.length, i => items[i].element.getBoundingClientRect().top, top);
          else items.forEach((h, i) => { if (h.element?.getBoundingClientRect().top <= top) index = i; });
        }
      }
      setActive(index);
    }

    function jumpTo(index) {
      const item = items[index];
      if (!item) return false;
      if (isSource()) {
        revealSourceRange(item.start, item.end);
      } else if (item.element?.isConnected) {
        suppressScrollUntil = Date.now() + 500;
        item.element.scrollIntoView({ block: 'start' });
        // Refresh the window AFTER scrollIntoView, since forced layout on heavy pages
        // can exceed the initial window before the browser dispatches the async scroll event.
        suppressScrollUntil = Date.now() + 500;
      }
      setActive(index);
      return true;
    }

    function refresh() {
      const raw = isRaw();
      const sourceMode = isSource();
      if (raw) {
        items = [];
      } else if (sourceMode) {
        items = editorTools.headings(getSourceEl().value);
      } else {
        const root = getEditor().vditor.ir.element;
        items = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')]
          .filter(h => !h.closest('.vditor-ir__preview'))
          .map(h => ({ level: Number(h.tagName[1]), text: editorTools.richHeadingText(h), element: h }));
      }
      topLevel = !sourceMode && items.every(h => h.element.parentElement === getEditor().vditor.ir.element);
      let nextKey = String(getDocumentId() || '') + '\0' + (sourceMode ? '1' : '0') + '\0' + (getDocumentKind() || 'markdown') + '\0' + items.length;
      for (let i = 0; i < items.length; i++) {
        const h = items[i];
        nextKey += '\0' + h.level + ':' + h.text.length + ':' + h.text;
      }
      let rebuilt = false;
      if (nextKey !== key || !nav.childNodes.length) {
        rebuilt = true;
        key = nextKey;
        const fragment = doc.createDocumentFragment();
        emptyFilterEl = null;
        if (!items.length) {
          const empty = doc.createElement('div');
          empty.className = 'empty';
          empty.textContent = raw ? getRawLabel() + '不生成 Markdown 大纲。' : '写一个标题，大纲会在这里出现。';
          fragment.append(empty);
        } else {
          items.forEach((h, i) => {
            const b = doc.createElement('button');
            b.textContent = h.text;
            b.title = h.text;
            b.dataset.index = String(i);
            b.style.paddingLeft = (12 + (h.level - 1) * 11) + 'px';
            fragment.append(b);
          });
          emptyFilterEl = doc.createElement('div');
          emptyFilterEl.className = 'empty outline-filter-empty';
          emptyFilterEl.textContent = '没有匹配的标题。';
          emptyFilterEl.hidden = true;
          fragment.append(emptyFilterEl);
        }
        nav.replaceChildren(fragment);
        buttons = [...nav.querySelectorAll('button')];
        active = -1;
      }
      applyFilter();
      syncExternal();
      if (rebuilt || Date.now() >= suppressScrollUntil) updateActive(false);
    }

    function invalidateTopLevel() {
      topLevel = false;
      syncExternal();
    }

    function onNavClick(event) {
      const button = event.target.closest('button[data-index]');
      if (!button) return;
      jumpTo(Number(button.dataset.index));
    }

    function onFilterInput() {
      setFilter(filterInput.value);
    }

    function onFilterKeydown(event) {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (filterQuery) resetFilter();
        focusEditor({ preventScroll: true });
      } else if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        const firstVisible = buttons.find(b => !b.hidden);
        if (firstVisible) {
          jumpTo(Number(firstVisible.dataset.index));
          focusEditor({ preventScroll: true });
        }
      } else if (event.key === 'ArrowDown') {
        const firstVisible = buttons.find(b => !b.hidden);
        if (firstVisible) {
          event.preventDefault();
          firstVisible.focus();
        }
      }
    }

    function onFilterClearClick() {
      resetFilter();
      filterInput?.focus();
    }

    nav.addEventListener('click', onNavClick);
    filterInput?.addEventListener('input', onFilterInput);
    filterInput?.addEventListener('keydown', onFilterKeydown);
    filterClear?.addEventListener('click', onFilterClearClick);

    return {
      refresh,
      updateActive,
      setActive,
      jumpTo,
      setFilter,
      resetFilter,
      invalidateTopLevel,
      getItems: () => items,
      getTopLevel: () => topLevel,
      setTopLevel: value => { topLevel = !!value; syncExternal(); },
      getFilter: () => filterQuery,
      jumpCommands: () => toJumpCommands(items, { sourceMode: isSource(), onJump: jumpTo }),
      clearKey: () => { key = ''; suppressScrollUntil = 0; },
      dispose() {
        nav.removeEventListener('click', onNavClick);
        filterInput?.removeEventListener('input', onFilterInput);
        filterInput?.removeEventListener('keydown', onFilterKeydown);
        filterClear?.removeEventListener('click', onFilterClearClick);
        items = [];
        buttons = [];
        emptyFilterEl = null;
        active = -1;
        suppressScrollUntil = 0;
      },
    };
  }

  return { filterIndices, toJumpCommands, create };
});
