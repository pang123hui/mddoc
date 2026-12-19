(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MdDocChromeLayout = factory();
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const SIDEBAR_DEFAULT = 235;
  const SIDEBAR_MIN = 180;
  const SIDEBAR_MAX = 480;
  const MAIN_MIN_WIDTH = 480;

  function clampSidebarWidth(width, viewport) {
    const dynamicMax = Number.isFinite(viewport)
      ? Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.floor(viewport) - MAIN_MIN_WIDTH))
      : SIDEBAR_MAX;
    if (!Number.isFinite(width)) return Math.min(Math.max(SIDEBAR_DEFAULT, SIDEBAR_MIN), dynamicMax);
    return Math.min(Math.max(Math.round(width), SIDEBAR_MIN), dynamicMax);
  }

  function create({
    $,
    doc = typeof document !== 'undefined' ? document : null,
    win = typeof window !== 'undefined' ? window : null,
    getPreferences,
    savePreferences,
    scheduleLineStatus,
    onLayoutChange,
    onError,
    hideLinkHint,
    raf,
    caf,
  }) {
    const ABSENT = Symbol('absent');
    const confirmed = Object.create(null);
    const confirmedSeq = Object.create(null);
    const keySeq = Object.create(null);
    let appliedFontSize = null;
    let appliedPageWidth = null;
    let lastEffectiveWidth = null;
    let resizeFrame = null;
    let dragFrame = null;
    let drag = null;
    let resizerEl = null;
    let onPointerDown = null;
    let onPointerMove = null;
    let onPointerEnd = null;
    let onDblClick = null;
    let onResizerKeyDown = null;
    let onResize = null;
    let onKeyCancel = null;

    const scheduleFrame = raf || (win?.requestAnimationFrame ? fn => win.requestAnimationFrame(fn) : fn => setTimeout(fn, 0));
    const cancelFrame = caf || (win?.cancelAnimationFrame ? id => win.cancelAnimationFrame(id) : id => clearTimeout(id));

    function viewportWidth() {
      return Number.isFinite(win?.innerWidth) ? win.innerWidth : 1280;
    }

    function updateSidebarToggleState() {
      if (!doc) return;
      const visible = !doc.body.classList.contains('sidebar-hidden');
      for (const el of [$('#toggle-sidebar'), $('#toggle-sidebar-compact')]) {
        el?.setAttribute('aria-pressed', String(visible));
      }
    }

    function applyReadingPreferences() {
      scheduleLineStatus?.();
      const preferences = getPreferences();
      const size = Number.isInteger(preferences.fontSize) ? Math.max(14, Math.min(26, preferences.fontSize)) : 18;
      const width = preferences.pageWidth === 'reading' ? 'reading' : 'wide';
      preferences.fontSize = size;
      preferences.pageWidth = width;
      if (appliedFontSize === size && appliedPageWidth === width) return;
      appliedFontSize = size;
      appliedPageWidth = width;
      doc?.documentElement.style.setProperty('--editor-font-size', size + 'px');
      doc?.body.classList.toggle('reading-width', width === 'reading');
      const valEl = $('#font-size-value');
      if (valEl) valEl.textContent = String(size);
      const smaller = $('#font-smaller');
      if (smaller) smaller.disabled = size <= 14;
      const larger = $('#font-larger');
      if (larger) larger.disabled = size >= 26;
      const pageWidthBtn = $('#page-width');
      if (pageWidthBtn) {
        pageWidthBtn.textContent = width === 'wide' ? '宽幅' : '舒适';
        pageWidthBtn.setAttribute('aria-pressed', String(width === 'wide'));
      }
    }

    function applyChromePreferences({ measure = true } = {}) {
      const preferences = getPreferences();
      const vw = viewportWidth();
      const custom = Number.isInteger(preferences.sidebarWidth);
      const width = custom ? clampSidebarWidth(preferences.sidebarWidth, vw) : clampSidebarWidth(SIDEBAR_DEFAULT, vw);
      doc?.body.classList.toggle('sidebar-custom-width', custom);
      if (custom) doc?.documentElement.style.setProperty('--sidebar-width', width + 'px');
      else doc?.documentElement.style.removeProperty('--sidebar-width');

      const widthChanged = lastEffectiveWidth !== null && lastEffectiveWidth !== width;
      lastEffectiveWidth = width;

      const resizer = $('#sidebar-resizer');
      if (resizer) {
        const maxNow = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.floor(vw) - MAIN_MIN_WIDTH));
        resizer.setAttribute('aria-valuemax', String(maxNow));
        const liveWidth = custom ? width : (measure ? Math.round($('#sidebar')?.getBoundingClientRect().width || width) : width);
        resizer.setAttribute('aria-valuenow', String(liveWidth));
      }

      const collapsed = preferences.headerCollapsed === true;
      doc?.body.classList.toggle('header-collapsed', collapsed);
      const exportMenu = $('#export-menu');
      if (collapsed && exportMenu) exportMenu.hidden = true;
      const toggle = $('#toggle-header');
      if (toggle) {
        toggle.textContent = collapsed ? '⌄' : '⌃';
        const label = collapsed ? '展开顶部标题栏 Ctrl+Alt+H' : '折叠顶部标题栏 Ctrl+Alt+H';
        toggle.title = label;
        toggle.setAttribute('aria-label', label);
        toggle.setAttribute('aria-pressed', String(collapsed));
      }
      const hidden = preferences.sidebarHidden === true;
      doc?.body.classList.toggle('sidebar-hidden', hidden);
      updateSidebarToggleState();
      return widthChanged;
    }

    async function persistPatch(patch, applyFn) {
      const preferences = getPreferences();
      const tokens = {};
      for (const key of Object.keys(patch)) {
        if (!Object.prototype.hasOwnProperty.call(confirmed, key)) {
          confirmed[key] = Object.prototype.hasOwnProperty.call(preferences, key) ? preferences[key] : ABSENT;
        }
        const seq = (keySeq[key] || 0) + 1;
        keySeq[key] = seq;
        tokens[key] = seq;
      }
      Object.assign(preferences, patch);
      applyFn();
      try {
        const saved = await savePreferences(patch);
        let syncedAny = false;
        for (const [key, seq] of Object.entries(tokens)) {
          const confirmedVal = saved && Object.prototype.hasOwnProperty.call(saved, key) ? saved[key] : patch[key];
          if (seq > (confirmedSeq[key] || 0)) {
            confirmed[key] = confirmedVal;
            confirmedSeq[key] = seq;
          }
          if (keySeq[key] === seq && preferences[key] !== confirmedVal) {
            preferences[key] = confirmedVal;
            syncedAny = true;
          }
        }
        if (syncedAny) applyFn();
      } catch (e) {
        let rolledBack = false;
        for (const [key, seq] of Object.entries(tokens)) {
          if (keySeq[key] === seq) {
            const prev = confirmed[key];
            if (prev === ABSENT) delete preferences[key];
            else preferences[key] = prev;
            rolledBack = true;
          }
        }
        if (rolledBack) applyFn();
        onError?.(e);
      }
    }

    function toggleSidebar(force) {
      const preferences = getPreferences();
      const next = typeof force === 'boolean' ? force : !(preferences.sidebarHidden === true);
      return persistPatch({ sidebarHidden: next }, () => {
        applyChromePreferences();
        onLayoutChange?.();
      });
    }

    function toggleHeaderCollapsed(force) {
      const preferences = getPreferences();
      const next = typeof force === 'boolean' ? force : !(preferences.headerCollapsed === true);
      return persistPatch({ headerCollapsed: next }, () => {
        applyChromePreferences();
        onLayoutChange?.();
      });
    }

    function persistSidebarWidth(width) {
      const clamped = clampSidebarWidth(width, viewportWidth());
      return persistPatch({ sidebarWidth: clamped }, () => {
        applyChromePreferences();
        onLayoutChange?.();
      });
    }

    function changeReading(changes) {
      const preferences = getPreferences();
      const nextFontSize = Object.prototype.hasOwnProperty.call(changes, 'fontSize') ? changes.fontSize : preferences.fontSize;
      const nextPageWidth = Object.prototype.hasOwnProperty.call(changes, 'pageWidth') ? changes.pageWidth : preferences.pageWidth;
      const clampedFont = Number.isInteger(nextFontSize) ? Math.max(14, Math.min(26, nextFontSize)) : 18;
      const clampedWidth = nextPageWidth === 'reading' ? 'reading' : 'wide';
      return persistPatch({ fontSize: clampedFont, pageWidth: clampedWidth }, () => {
        applyReadingPreferences();
      });
    }

    function cancelSidebarDrag() {
      if (!drag) return false;
      if (dragFrame !== null) { cancelFrame(dragFrame); dragFrame = null; }
      const finished = drag;
      drag = null;
      doc?.body.classList.remove('sidebar-resizing');
      try {
        if (finished.resizer.hasPointerCapture?.(finished.pointerId)) {
          finished.resizer.releasePointerCapture(finished.pointerId);
        }
      } catch {}
      applyChromePreferences();
      onLayoutChange?.();
      return true;
    }

    function installSidebarResizer() {
      dispose();
      const resizer = $('#sidebar-resizer');
      const sidebar = $('#sidebar');
      if (!resizer || !sidebar) return;
      resizerEl = resizer;

      const setLiveWidth = w => {
        const clamped = clampSidebarWidth(w, viewportWidth());
        doc?.body.classList.add('sidebar-custom-width');
        doc?.documentElement.style.setProperty('--sidebar-width', clamped + 'px');
        resizer.setAttribute('aria-valuenow', String(clamped));
        return clamped;
      };

      onPointerDown = e => {
        if (e.button !== 0) return;
        if (drag) cancelSidebarDrag();
        e.preventDefault();
        hideLinkHint?.();
        const startWidth = Math.round(sidebar.getBoundingClientRect().width);
        drag = { resizer, pointerId: e.pointerId, startX: e.clientX, startWidth, current: setLiveWidth(startWidth) };
        doc?.body.classList.add('sidebar-resizing');
        resizer.setPointerCapture?.(e.pointerId);
      };

      onPointerMove = e => {
        if (!drag || e.pointerId !== drag.pointerId) return;
        drag.pendingX = e.clientX;
        if (dragFrame !== null) return;
        dragFrame = scheduleFrame(() => {
          dragFrame = null;
          if (!drag || typeof drag.pendingX !== 'number') return;
          drag.current = setLiveWidth(drag.startWidth + (drag.pendingX - drag.startX));
        });
      };

      onPointerEnd = e => {
        if (!drag || e.pointerId !== drag.pointerId) return;
        if (dragFrame !== null) { cancelFrame(dragFrame); dragFrame = null; }
        const finished = drag;
        if (typeof finished.pendingX === 'number') {
          finished.current = setLiveWidth(finished.startWidth + (finished.pendingX - finished.startX));
        }
        drag = null;
        doc?.body.classList.remove('sidebar-resizing');
        try {
          if (resizer.hasPointerCapture?.(e.pointerId)) resizer.releasePointerCapture(e.pointerId);
        } catch {}
        if (finished.current !== finished.startWidth) {
          persistSidebarWidth(finished.current);
        } else {
          if (!Number.isInteger(getPreferences().sidebarWidth)) {
            applyChromePreferences({ measure: false });
          }
          onLayoutChange?.();
        }
      };

      onDblClick = () => persistSidebarWidth(SIDEBAR_DEFAULT);

      onResizerKeyDown = e => {
        if (e.key === 'Escape' && cancelSidebarDrag()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const cur = Math.round(sidebar.getBoundingClientRect().width);
        if (e.key === 'ArrowLeft') { e.preventDefault(); persistSidebarWidth(cur - 16); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); persistSidebarWidth(cur + 16); }
        else if (e.key === 'Home') { e.preventDefault(); persistSidebarWidth(SIDEBAR_MIN); }
        else if (e.key === 'End') { e.preventDefault(); persistSidebarWidth(SIDEBAR_MAX); }
      };

      resizer.addEventListener('pointerdown', onPointerDown);
      resizer.addEventListener('pointermove', onPointerMove);
      resizer.addEventListener('pointerup', onPointerEnd);
      resizer.addEventListener('pointercancel', onPointerEnd);
      resizer.addEventListener('dblclick', onDblClick);
      resizer.addEventListener('keydown', onResizerKeyDown);

      onKeyCancel = e => {
        if (e.key === 'Escape' && cancelSidebarDrag()) {
          e.preventDefault();
          e.stopPropagation();
        }
      };
      doc?.addEventListener('keydown', onKeyCancel, true);

      onResize = () => {
        if (drag || resizeFrame !== null) return;
        resizeFrame = scheduleFrame(() => {
          resizeFrame = null;
          if (drag) return;
          const widthChanged = applyChromePreferences({ measure: false });
          if (widthChanged) onLayoutChange?.();
        });
      };
      win?.addEventListener('resize', onResize);
    }

    function dispose() {
      if (resizeFrame !== null) {
        cancelFrame(resizeFrame);
        resizeFrame = null;
      }
      if (dragFrame !== null) {
        cancelFrame(dragFrame);
        dragFrame = null;
      }
      if (resizerEl) {
        if (onPointerDown) resizerEl.removeEventListener('pointerdown', onPointerDown);
        if (onPointerMove) resizerEl.removeEventListener('pointermove', onPointerMove);
        if (onPointerEnd) {
          resizerEl.removeEventListener('pointerup', onPointerEnd);
          resizerEl.removeEventListener('pointercancel', onPointerEnd);
        }
        if (onDblClick) resizerEl.removeEventListener('dblclick', onDblClick);
        if (onResizerKeyDown) resizerEl.removeEventListener('keydown', onResizerKeyDown);
      }
      resizerEl = null;
      onPointerDown = null;
      onPointerMove = null;
      onPointerEnd = null;
      onDblClick = null;
      onResizerKeyDown = null;
      if (onResize) {
        win?.removeEventListener('resize', onResize);
        onResize = null;
      }
      if (onKeyCancel) {
        doc?.removeEventListener('keydown', onKeyCancel, true);
        onKeyCancel = null;
      }
      doc?.body.classList.remove('sidebar-resizing');
      drag = null;
    }

    return {
      clampSidebarWidth: (w, vp = viewportWidth()) => clampSidebarWidth(w, vp),
      applyReadingPreferences,
      applyChromePreferences,
      updateSidebarToggleState,
      toggleSidebar,
      toggleHeaderCollapsed,
      persistSidebarWidth,
      changeReading,
      installSidebarResizer,
      cancelSidebarDrag,
      dispose,
    };
  }

  return {
    SIDEBAR_DEFAULT,
    SIDEBAR_MIN,
    SIDEBAR_MAX,
    MAIN_MIN_WIDTH,
    clampSidebarWidth,
    create,
  };
});
