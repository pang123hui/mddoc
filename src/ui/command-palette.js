/* Offline command UI. Commands are application-owned callbacks, never document HTML. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MdDocCommandPalette = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  let serial = 0;
  function filterCommands(commands, query) {
    const words = String(query || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter(command => words.every(word =>
      [command.label, command.id, command.shortcut, command.keywords].filter(Boolean).join(' ').toLocaleLowerCase().includes(word)));
  }
  function create(options = {}) {
    const doc = options.document || document;
    const prefix = 'mddoc-command-' + (++serial);
    let commands = options.commands || [], visible = [], selected = 0, previous = null, selection = null, ranges = [], destroyed = false;
    let dialog = null, titleEl, closeButton, input, list, status;
    const defaultMeta = {
      title: options.title || '命令面板',
      placeholder: options.placeholder || '搜索命令…',
      ariaLabel: options.ariaLabel || '搜索命令',
      listLabel: options.listLabel || '可用命令',
      unitLabel: options.unitLabel || '个可用命令',
      emptyText: options.emptyText || '没有匹配的命令',
    };
    let meta = { ...defaultMeta };
    function applyMeta() {
      if (!dialog) return;
      titleEl.textContent = meta.title;
      closeButton.setAttribute('aria-label', '关闭' + meta.title);
      input.placeholder = meta.placeholder;
      input.setAttribute('aria-label', meta.ariaLabel);
      list.setAttribute('aria-label', meta.listLabel);
    }
    function ensureDialog() {
      if (dialog) return;
      dialog = doc.createElement('dialog');
      dialog.className = 'command-palette';
      dialog.setAttribute('aria-labelledby', prefix + '-title');
      dialog.setAttribute('aria-modal', 'true');
      const header = doc.createElement('div'); header.className = 'command-palette-header';
      titleEl = doc.createElement('h2'); titleEl.id = prefix + '-title'; titleEl.textContent = meta.title;
      closeButton = doc.createElement('button'); closeButton.type = 'button'; closeButton.textContent = '关闭'; closeButton.setAttribute('aria-label', '关闭' + meta.title);
      header.append(titleEl, closeButton);
      input = doc.createElement('input'); input.type = 'text'; input.className = 'command-palette-query'; input.placeholder = meta.placeholder;
      input.setAttribute('aria-label', meta.ariaLabel); input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-controls', prefix + '-list'); input.autocomplete = 'off'; input.spellcheck = false;
      list = doc.createElement('div'); list.id = prefix + '-list'; list.className = 'command-palette-list'; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', meta.listLabel);
      status = doc.createElement('p'); status.className = 'command-palette-status'; status.setAttribute('role', 'status');
      const help = doc.createElement('p'); help.className = 'command-palette-help'; help.textContent = '↑ ↓ 选择 · Enter 执行 · Esc 关闭';
      dialog.append(header, input, list, status, help); doc.body.append(dialog);
      input.addEventListener('input', render);
      dialog.addEventListener('keydown', event => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
        else if (event.target === input && ['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
          event.preventDefault(); event.stopPropagation();
          if (event.key === 'Enter') execute(selected);
          else if (visible.length) { selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length; highlight(); }
        }
      });
      closeButton.addEventListener('click', close);
      dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
      dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
      });
    }
    function enabled(command) { return typeof command.enabled === 'function' ? command.enabled() : command.enabled !== false; }
    function highlight() {
      Array.from(list.children).forEach((row, index) => row.setAttribute('aria-selected', String(index === selected)));
      const row = list.children[selected];
      if (row) { input.setAttribute('aria-activedescendant', row.id); row.scrollIntoView({block: 'nearest'}); }
      else input.removeAttribute('aria-activedescendant');
    }
    function render() {
      visible = filterCommands(commands.filter(enabled), input.value); selected = 0; list.replaceChildren();
      visible.forEach((command, index) => {
        const row = doc.createElement('div'); row.id = prefix + '-option-' + index; row.className = 'command-palette-option'; row.setAttribute('role', 'option');
        const label = doc.createElement('span'); label.textContent = command.label;
        const shortcut = doc.createElement('kbd'); shortcut.textContent = command.shortcut || '';
        row.append(label, shortcut);
        row.addEventListener('mousedown', event => event.preventDefault());
        row.addEventListener('click', () => execute(index));
        list.append(row);
      });
      status.textContent = visible.length ? visible.length + ' ' + meta.unitLabel : meta.emptyText; highlight();
    }
    function restoreFocus() {
      if (previous && previous.isConnected) {
        previous.focus({preventScroll: true});
        if (selection && typeof previous.setSelectionRange === 'function') previous.setSelectionRange(...selection);
        if (!selection && ranges.length) {
          const current = doc.getSelection(); current.removeAllRanges();
          ranges.forEach(range => { if (range.commonAncestorContainer.isConnected) current.addRange(range); });
        }
      }
      previous = null; selection = null; ranges = [];
    }
    function close() {
      if (!dialog?.open) return;
      dialog.close(); restoreFocus();
    }
    function reportError(error) {
      if (typeof options.onError === 'function') options.onError(error);
      else console.error('Command failed', error);
    }
    function execute(index) {
      const command = visible[index];
      if (!command || !enabled(command)) return;
      close();
      try { Promise.resolve(command.run()).catch(reportError); } catch (error) { reportError(error); }
    }
    function open(nextMeta) {
      if (destroyed) return;
      meta = nextMeta ? { ...defaultMeta, ...nextMeta } : { ...defaultMeta };
      ensureDialog();
      applyMeta();
      if (dialog.open) { input.value = ''; render(); input.focus(); return; }
      previous = doc.activeElement;
      selection = previous && typeof previous.selectionStart === 'number' ? [previous.selectionStart, previous.selectionEnd, previous.selectionDirection] : null;
      const current = doc.getSelection(); ranges = [];
      for (let i = 0; current && i < current.rangeCount; i++) ranges.push(current.getRangeAt(i).cloneRange());
      input.value = ''; render(); dialog.showModal(); input.focus();
    }
    return {
      open, close, isOpen: () => !!dialog?.open,
      setCommands(next) { commands = next; if (dialog?.open) render(); },
      destroy() { close(); dialog?.remove(); dialog = null; destroyed = true; }
    };
  }
  return {create, filterCommands};
});
