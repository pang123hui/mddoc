'use strict';
// Tauri 2 desktop API bridge (zero-dependency, activates only when Electron preload is absent).
(function () {
  if (typeof window === 'undefined' || typeof window.desktop !== 'undefined') return;
  const internals = window.__TAURI_INTERNALS__;
  if (!internals || typeof internals.invoke !== 'function') return;

  function call(cmd, args) {
    return internals.invoke(cmd, args || {}).catch(err => {
      if (err instanceof Error) throw err;
      throw new Error(typeof err === 'string' ? err : (err && err.message) || String(err));
    });
  }

  function bytesToBase64(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const chunks = [];
    const CHUNK = 0x8000;
    for (let i = 0; i < arr.length; i += CHUNK) {
      chunks.push(String.fromCharCode.apply(null, arr.subarray(i, i + CHUNK)));
    }
    return btoa(chunks.join(''));
  }

  function listenEvent(eventName, callback) {
    let unlistenId = null;
    let disposed = false;
    const handlerId = internals.transformCallback(event => {
      if (!disposed && typeof callback === 'function') {
        callback(event && Object.prototype.hasOwnProperty.call(event, 'payload') ? event.payload : event);
      }
    });
    const setup = internals
      .invoke('plugin:event|listen', {
        event: eventName,
        target: { kind: 'Any' },
        handler: handlerId,
      })
      .then(id => {
        unlistenId = id;
        if (disposed) {
          internals.invoke('plugin:event|unlisten', { event: eventName, eventId: id }).catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (unlistenId !== null) {
        internals.invoke('plugin:event|unlisten', { event: eventName, eventId: unlistenId }).catch(() => {});
      } else {
        setup.catch(() => {});
      }
    };
  }

  // Trusted Ctrl+Click local link capability (backed by server-side origin.text link verification in Rust).
  let pendingLink = null;
  let linkSequence = 0;
  let renderedLinkListener = null;

  window.addEventListener(
    'click',
    event => {
      if (
        !event.isTrusted ||
        !event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        event.metaKey ||
        event.button !== 0 ||
        !renderedLinkListener
      ) {
        return;
      }
      const target = event.target;
      if (!target || !target.closest || !target.closest('#editor-area')) return;
      const linkNode = target.closest('[data-mddoc-href],a[href]');
      const href = linkNode?.getAttribute('data-mddoc-href') ?? linkNode?.getAttribute('href');
      if (!href || href.startsWith('#') || href.length > 4096) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const token = String(++linkSequence);
      pendingLink = { token, href, expires: Date.now() + 30000 };
      renderedLinkListener(token);
    },
    true
  );

  // Prevent WebView2 default file navigation on drag-over; actual drop paths come from Rust OS event.
  window.addEventListener(
    'dragover',
    event => {
      if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault();
    },
    true
  );

  let documentDropListener = null;
  listenEvent('mddoc:document-drop', token => {
    if (documentDropListener && typeof token === 'string') {
      documentDropListener(token);
    }
  });

  let imageDropListener = null;
  listenEvent('mddoc:image-drop', token => {
    if (imageDropListener && typeof token === 'string') {
      imageDropListener(token);
    }
  });

  const desktop = Object.freeze({
    externalPrepare: (id, generation, version, discard = false) =>
      call('mddoc_external_prepare', { id, generation, version, discard: !!discard }),
    externalFinish: (id, token, applied) =>
      call('mddoc_external_finish', { id, token, applied: !!applied }),
    onExternalChange: callback => listenEvent('mddoc:external-change', callback),
    onDocumentDrop: callback => {
      documentDropListener = callback;
      return () => {
        if (documentDropListener === callback) documentDropListener = null;
      };
    },
    onImageDrop: callback => {
      imageDropListener = callback;
      return () => {
        if (imageDropListener === callback) imageDropListener = null;
      };
    },
    openDropped: token => call('mddoc_open_dropped', { token: String(token || '') }),
    importDroppedImages: (token, id) =>
      call('mddoc_import_dropped_images', { token: String(token || ''), id }),
    preflightEdit: (id, text, generation = 0) =>
      call('mddoc_preflight_edit', { id, text, generation }),
    activate: id => call('mddoc_activate', { id }),
    showTabMenu: id => call('mddoc_tab_context_menu', { id }),
    closeDocument: id => call('mddoc_close_document', { id }),
    closeOtherDocuments: id => call('mddoc_close_other_documents', { id }),
    closeReady: () => call('mddoc_close_ready'),
    closeCancel: () => call('mddoc_close_cancel'),
    rendererReady: () => call('mddoc_renderer_ready'),
    bootstrap: () => call('mddoc_bootstrap'),
    refreshPreferences: () => call('mddoc_refresh_preferences'),
    clearRecent: () => call('mddoc_clear_recent'),
    open: recentIndex =>
      call('mddoc_open', { recentIndex: Number.isInteger(recentIndex) ? recentIndex : null }),
    newDocument: () => call('mddoc_new'),
    save: (as = false, id = null) => call('mddoc_save', { saveAs: !!as, id }),
    change: (id, text, dirty, generation = 0) =>
      call('mddoc_change', { id, text, dirty: !!dirty, generation }),
    onTabAction: callback => listenEvent('mddoc:tab-action', callback),
    hasPendingLaunch: () => call('mddoc_has_pending_launch'),
    openLaunch: () => call('mddoc_open_launch'),
    copyDocument: id => call('mddoc_copy_document', { id }),
    importImages: (items, id) => {
      const normalized = Array.isArray(items)
        ? items.map(item => ({
            name: String(item?.name || 'image.png'),
            base64: bytesToBase64(item?.bytes),
          }))
        : [];
      return call('mddoc_import_images', { items: normalized, id });
    },
    chooseImages: id => call('mddoc_choose_images', { id }),
    exportFile: (kind, payload, id) => call('mddoc_export', { kind, payload: payload || {}, id }),
    help: kind => call('mddoc_help', { kind }),
    toggleFullscreen: () => call('mddoc_toggle_fullscreen'),
    openLink: url => call('mddoc_open_link', { url }),
    preferences: changes => call('mddoc_preferences', { changes: changes || {} }),
    onRenderedLink: callback => {
      renderedLinkListener = callback;
      return () => {
        if (renderedLinkListener === callback) renderedLinkListener = null;
      };
    },
    openRenderedLink: (token, id, generation) => {
      if (!pendingLink || pendingLink.token !== token) {
        return Promise.reject(new Error('链接操作已失效，请重新点击。'));
      }
      const link = pendingLink;
      pendingLink = null;
      if (link.expires < Date.now()) {
        return Promise.reject(new Error('链接操作已失效，请重新点击。'));
      }
      return call('mddoc_open_rendered_link', { id, generation, href: link.href });
    },
    onCommand: callback => {
      commandListener = callback;
      return listenEvent('mddoc:command', cmd => dispatchCommand(cmd, 'menu'));
    },
  });

  let commandListener = null;
  let lastCmd = '';
  let lastCmdSource = '';
  let lastCmdAt = 0;
  const NO_DEDUP_COMMANDS = new Set(['close-flush', 'open-launch', 'recovery-error', 'drop-unsupported']);
  function dispatchCommand(cmd, source) {
    if (!commandListener || typeof cmd !== 'string') return;
    const now = performance.now();
    // Only deduplicate cross-source double triggers (keyboard capture + native Win32 menu accelerator)
    // so rapid repeated key presses (e.g. Ctrl+Z, Ctrl+Tab) are never throttled.
    if (!NO_DEDUP_COMMANDS.has(cmd) && cmd === lastCmd && source !== lastCmdSource && now - lastCmdAt < 120) {
      return;
    }
    lastCmd = cmd;
    lastCmdSource = source;
    lastCmdAt = now;
    commandListener(cmd);
  }

  // Capture-phase application shortcuts so WebView2 / CM6 never swallow MdDoc shortcuts
  // (Ctrl+/, Ctrl+G, Ctrl+O, Ctrl+S, Ctrl+F, Ctrl+P, Ctrl+W, Ctrl+N, F8, etc.).
  window.addEventListener(
    'keydown',
    event => {
      if (event.isComposing || event.keyCode === 229) return;
      const ctrl = event.ctrlKey || event.metaKey;
      const alt = event.altKey;
      const shift = event.shiftKey;
      const key = String(event.key || '').toLowerCase();
      const code = String(event.code || '');

      let cmd = null;
      if (!ctrl && !alt && !shift && event.key === 'F8') {
        cmd = 'focus';
      } else if (!ctrl && !alt && !shift && event.key === 'F11') {
        cmd = 'fullscreen';
      } else if (ctrl && !alt && !shift) {
        if (key === 'n') cmd = 'new';
        else if (key === 'o') cmd = 'open';
        else if (key === 'w') cmd = 'close-tab';
        else if (key === 's') cmd = 'save';
        else if (key === 'p') cmd = 'export-pdf';
        else if (key === 'f') cmd = 'find';
        else if (key === 'g') cmd = 'goto-line';
        else if (key === '/' || code === 'Slash') cmd = 'source';
        else if (key === 'tab') cmd = 'next-tab';
        else if (key === 'z' && !event.target?.closest?.('input,textarea,dialog,#document-search')) cmd = 'undo';
        else if (key === 'y' && !event.target?.closest?.('input,textarea,dialog,#document-search')) cmd = 'redo';
      } else if (ctrl && !alt && shift) {
        if (key === 's') cmd = 'save-as';
        else if (key === 'p') cmd = 'palette';
        else if (key === 'o') cmd = 'jump-heading';
        else if (key === 'tab') cmd = 'previous-tab';
        else if (key === 'z' && !event.target?.closest?.('input,textarea,dialog,#document-search')) cmd = 'redo';
      } else if (ctrl && alt && !shift) {
        if (key === 'f') cmd = 'replace';
        else if (key === 'o') cmd = 'switch-document';
        else if (key === 'b') cmd = 'toggle-sidebar';
        else if (key === 'h') cmd = 'toggle-header';
      }

      if (cmd) {
        event.preventDefault();
        event.stopImmediatePropagation();
        dispatchCommand(cmd, 'keyboard');
      }
    },
    true
  );

  Object.defineProperty(window, 'desktop', {
    value: desktop,
    writable: false,
    configurable: false,
  });
})();
