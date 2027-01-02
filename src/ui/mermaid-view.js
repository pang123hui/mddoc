(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MdDocMermaidView = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_RECONCILE_RETRIES = 2;
  const ZOOM_MIN = 0.25;
  const ZOOM_MAX = 3;
  const ZOOM_STEP = 0.25;
  const PREVIEW_SVG_SELECTOR =
    '.cm-md-mermaid-widget .language-mermaid svg, .mddoc-callout .language-mermaid svg, .vditor-ir__preview .language-mermaid svg';
  const PROCESSED_PREVIEW_SELECTOR = '[data-type="code-block"]:not([data-mddoc-callout]) > .vditor-ir__preview .language-mermaid[data-processed="true"]';
  const ANY_PREVIEW_SELECTOR = '[data-type="code-block"]:not([data-mddoc-callout]) > .vditor-ir__preview .language-mermaid';

  function parseSvgDimensions(svg) {
    const vb = svg?.viewBox?.baseVal;
    if (vb && Number.isFinite(vb.width) && vb.width > 0) {
      return { width: vb.width, height: Number.isFinite(vb.height) && vb.height > 0 ? vb.height : 0 };
    }
    const rawViewBox = svg?.getAttribute?.('viewBox');
    if (typeof rawViewBox === 'string') {
      const parts = rawViewBox.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && Number.isFinite(parts[2]) && parts[2] > 0) {
        return { width: parts[2], height: Number.isFinite(parts[3]) && parts[3] > 0 ? parts[3] : 0 };
      }
    }
    const maxWidth = parseFloat(svg?.style?.maxWidth || '');
    if (Number.isFinite(maxWidth) && maxWidth > 0) return { width: maxWidth, height: 0 };
    return { width: 0, height: 0 };
  }

  function parseSvgWidth(svg) {
    return parseSvgDimensions(svg).width;
  }

  function detectSvgTheme(svg) {
    const css = (svg?.querySelector?.('style')?.textContent || '').toLowerCase();
    if (!css) return null;
    if (css.includes('#303831') || css.includes('rgb(48, 56, 49)') || css.includes('#e4e8e0') || css.includes('#272d28')) return 'dark';
    if (css.includes('#f6f7f5') || css.includes('rgb(246, 247, 245)') || css.includes('#242926') || css.includes('#fffefa')) return 'light';
    return null;
  }

  function sanitizeSvgDataUrl(svg, purify) {
    if (!svg || typeof svg.outerHTML !== 'string' || typeof purify?.sanitize !== 'function') return null;
    const clean = String(purify.sanitize(svg.outerHTML, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ['style'],
    }) || '').trim();
    if (!clean.startsWith('<svg')) return null;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(clean);
  }

  function clampZoom(value) {
    if (!Number.isFinite(value)) return 1;
    return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
  }

  function fitDiagram(svg) {
    if (!svg || !svg.style) return 0;
    if (svg.style.minWidth) svg.style.removeProperty('min-width');
    if (svg.style.height !== 'auto') svg.style.height = 'auto';
    return parseSvgWidth(svg);
  }

  function fitAll(scope) {
    if (!scope?.querySelectorAll) return 0;
    let fitted = 0;
    for (const svg of scope.querySelectorAll(PREVIEW_SVG_SELECTOR)) {
      if (fitDiagram(svg) > 0) fitted++;
    }
    return fitted;
  }

  function extractMermaidSource(previewEl) {
    const block = previewEl?.closest?.('[data-type="code-block"]');
    if (!block || block.hasAttribute?.('data-mddoc-callout')) return null;
    const code = block.querySelector?.('pre.vditor-ir__marker--pre code');
    if (!code) return null;
    const text = String(code.textContent || '').replace(/\u200b/g, '');
    return text.trim() ? text : null;
  }

  function refreshTheme(scope, cdn, dark, vditor) {
    if (!scope?.querySelectorAll || typeof vditor?.mermaidRender !== 'function') return false;
    const targets = scope.querySelectorAll(PROCESSED_PREVIEW_SELECTOR);
    if (!targets.length) return false;
    const theme = dark ? 'dark' : 'light';
    const previews = [];
    for (const el of targets) {
      if (el.closest?.('.vditor-ir__marker--pre') || el.closest?.('[data-mddoc-callout]')) continue;
      const preview = el.closest?.('.vditor-ir__preview');
      if (!preview) continue;
      const existingSvg = el.querySelector?.('svg');
      if (existingSvg && detectSvgTheme(existingSvg) === theme) continue;
      const source = extractMermaidSource(el);
      if (!source) continue;
      el.removeAttribute('data-processed');
      el.textContent = source;
      if (!previews.includes(preview)) previews.push(preview);
    }
    if (!previews.length) return false;
    for (const preview of previews) {
      vditor.mermaidRender(preview, cdn, theme);
    }
    return true;
  }

  function observe(scope, options = {}) {
    if (!scope) {
      return { fitAll() { return 0; }, refreshTheme() { return false; }, hideOverlay() {}, openZoom() { return false; }, dispose() {} };
    }
    const {
      getTheme = null,
      isBusy = null,
      canShowOverlay = null,
      purify = () => globalThis.DOMPurify,
    } = options;
    const doc = scope.ownerDocument || null;
    const view = doc?.defaultView || globalThis;
    const Observer = view.MutationObserver;
    const scheduleTimer = typeof view.setTimeout === 'function' ? view.setTimeout.bind(view) : setTimeout;
    const cancelTimer = typeof view.clearTimeout === 'function' ? view.clearTimeout.bind(view) : clearTimeout;
    let observer = null;
    let fallbackTheme = null;
    let lastCdn = '';
    let lastVditor = null;
    let reconcileTimer = null;
    let reconcileRetries = 0;
    let disposed = false;

    // External read-only zoom controls mounted on document.body (never inside editor DOM).
    let zoomBtn = null;
    let hoveredBox = null;
    let hoveredSvg = null;
    let dialog = null;
    let dialogStage = null;
    let dialogImg = null;
    let dialogPercent = null;
    let naturalWidth = 0;
    let naturalHeight = 0;
    let zoomLevel = 1;
    let dragState = null;
    let returnFocus = null;

    function desiredTheme() {
      if (typeof getTheme === 'function') {
        const value = getTheme();
        return value === 'dark' ? 'dark' : value === 'light' ? 'light' : null;
      }
      return fallbackTheme;
    }

    function scheduleReconcile() {
      const targetTheme = desiredTheme();
      if (disposed || !targetTheme || !lastVditor || isBusy?.() || reconcileTimer !== null) return;
      if (reconcileRetries >= MAX_RECONCILE_RETRIES) return;
      reconcileTimer = scheduleTimer(() => {
        reconcileTimer = null;
        const latestTheme = desiredTheme();
        if (disposed || !latestTheme || !lastVditor || isBusy?.()) return;
        reconcileRetries++;
        refreshTheme(scope, lastCdn, latestTheme === 'dark', lastVditor);
      }, 40);
    }

    function handleSvg(svg) {
      fitDiagram(svg);
      const targetTheme = desiredTheme();
      if (!targetTheme || !lastVditor || isBusy?.()) return;
      if (svg.closest?.('[data-mddoc-callout]') || svg.closest?.('.vditor-ir__marker--pre')) return;
      const actual = detectSvgTheme(svg);
      if (actual && actual !== targetTheme) scheduleReconcile();
    }

    function hideZoomButton() {
      hoveredBox = null;
      hoveredSvg = null;
      if (zoomBtn) zoomBtn.hidden = true;
    }

    function applyDialogZoom(next) {
      zoomLevel = clampZoom(next);
      if (dialogPercent) dialogPercent.textContent = Math.round(zoomLevel * 100) + '%';
      if (dialogImg && naturalWidth > 0) {
        dialogImg.style.width = Math.round(naturalWidth * zoomLevel) + 'px';
        dialogImg.style.height = 'auto';
      }
    }

    function fitDialogToStage() {
      if (!dialogStage || naturalWidth <= 0) { applyDialogZoom(1); return; }
      const pad = 48;
      const availW = Math.max(200, dialogStage.clientWidth - pad);
      const availH = Math.max(160, dialogStage.clientHeight - pad);
      const ratioW = availW / naturalWidth;
      const ratioH = naturalHeight > 0 ? availH / naturalHeight : ratioW;
      applyDialogZoom(Math.min(1, ratioW, ratioH));
    }

    function closeZoomDialog() {
      dragState = null;
      if (dialogStage) dialogStage.classList.remove('dragging');
      if (dialogImg) dialogImg.removeAttribute('src');
      if (dialog?.open) dialog.close();
    }

    function ensureDialog() {
      if (dialog || !doc?.body || typeof doc.createElement !== 'function') return dialog;
      dialog = doc.createElement('dialog');
      dialog.className = 'mermaid-zoom-dialog';
      dialog.setAttribute('aria-label', '放大查看流程图');

      const head = doc.createElement('div');
      head.className = 'mermaid-zoom-head';
      const title = doc.createElement('strong');
      title.textContent = '流程图查看器';
      const controls = doc.createElement('div');
      controls.className = 'mermaid-zoom-controls';

      const outBtn = doc.createElement('button');
      outBtn.type = 'button';
      outBtn.textContent = '−';
      outBtn.title = '缩小 (-)';
      outBtn.setAttribute('aria-label', '缩小');
      outBtn.onclick = () => applyDialogZoom(zoomLevel - ZOOM_STEP);

      dialogPercent = doc.createElement('button');
      dialogPercent.type = 'button';
      dialogPercent.className = 'mermaid-zoom-percent';
      dialogPercent.textContent = '100%';
      dialogPercent.title = '恢复 100% 原始尺寸 (0)';
      dialogPercent.setAttribute('aria-label', '恢复原始尺寸');
      dialogPercent.onclick = () => applyDialogZoom(1);

      const inBtn = doc.createElement('button');
      inBtn.type = 'button';
      inBtn.textContent = '＋';
      inBtn.title = '放大 (+)';
      inBtn.setAttribute('aria-label', '放大');
      inBtn.onclick = () => applyDialogZoom(zoomLevel + ZOOM_STEP);

      const fitBtn = doc.createElement('button');
      fitBtn.type = 'button';
      fitBtn.textContent = '适应窗口';
      fitBtn.title = '缩放以完整适应窗口';
      fitBtn.onclick = () => fitDialogToStage();

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = '关闭';
      closeBtn.title = '关闭 (Esc)';
      closeBtn.onclick = () => closeZoomDialog();

      controls.append(outBtn, dialogPercent, inBtn, fitBtn, closeBtn);
      head.append(title, controls);

      dialogStage = doc.createElement('div');
      dialogStage.className = 'mermaid-zoom-stage';
      dialogImg = doc.createElement('img');
      dialogImg.alt = 'Mermaid 图表放大预览';
      dialogImg.draggable = false;
      dialogStage.append(dialogImg);

      const hint = doc.createElement('p');
      hint.className = 'mermaid-zoom-hint';
      hint.textContent = '提示：拖动画面平移，Ctrl + 滚轮或按 + / − / 0 缩放，按 Esc 关闭';

      dialog.append(head, dialogStage, hint);
      dialog.addEventListener('click', event => {
        if (event.target === dialog) closeZoomDialog();
      });
      dialog.addEventListener('close', () => {
        dragState = null;
        dialogStage?.classList.remove('dragging');
        dialogImg?.removeAttribute('src');
        const target = returnFocus;
        returnFocus = null;
        if (target && target.isConnected && !target.hidden && typeof target.focus === 'function') {
          target.focus({ preventScroll: true });
        }
      });
      dialog.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeZoomDialog(); return; }
        if (event.key === '+' || event.key === '=') { event.preventDefault(); applyDialogZoom(zoomLevel + ZOOM_STEP); }
        else if (event.key === '-' || event.key === '_') { event.preventDefault(); applyDialogZoom(zoomLevel - ZOOM_STEP); }
        else if (event.key === '0') { event.preventDefault(); applyDialogZoom(1); }
      });
      dialogStage.addEventListener('wheel', event => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        applyDialogZoom(zoomLevel + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP));
      }, { passive: false });
      dialogStage.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        const rect = dialogStage.getBoundingClientRect();
        if (event.clientX >= rect.left + dialogStage.clientWidth || event.clientY >= rect.top + dialogStage.clientHeight) return;
        dragState = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          left: dialogStage.scrollLeft,
          top: dialogStage.scrollTop,
        };
        dialogStage.classList.add('dragging');
        dialogStage.setPointerCapture?.(event.pointerId);
      });
      dialogStage.addEventListener('pointermove', event => {
        if (!dragState || event.pointerId !== dragState.id) return;
        dialogStage.scrollLeft = dragState.left - (event.clientX - dragState.x);
        dialogStage.scrollTop = dragState.top - (event.clientY - dragState.y);
      });
      const stopDrag = event => {
        if (!dragState || event.pointerId !== dragState.id) return;
        dragState = null;
        dialogStage.classList.remove('dragging');
        if (dialogStage.hasPointerCapture?.(event.pointerId)) dialogStage.releasePointerCapture(event.pointerId);
      };
      dialogStage.addEventListener('pointerup', stopDrag);
      dialogStage.addEventListener('pointercancel', stopDrag);

      doc.body.append(dialog);
      return dialog;
    }

    function openZoom(svg) {
      if (disposed || !svg) return false;
      if (svg.getAttribute?.('aria-roledescription') === 'error') return false;
      const sanitizer = typeof purify === 'function' ? purify() : purify;
      const dataUrl = sanitizeSvgDataUrl(svg, sanitizer);
      if (!dataUrl) return false;
      const dlg = ensureDialog();
      if (!dlg || typeof dlg.showModal !== 'function') return false;
      const dims = parseSvgDimensions(svg);
      naturalWidth = dims.width || 960;
      naturalHeight = dims.height || 0;
      const active = doc?.activeElement;
      returnFocus = active && active !== doc.body && active !== zoomBtn ? active : null;
      dialogImg.src = dataUrl;
      hideZoomButton();
      if (!dlg.open) dlg.showModal();
      applyDialogZoom(1);
      if (dialogStage) {
        dialogStage.scrollLeft = Math.max(0, Math.round((dialogStage.scrollWidth - dialogStage.clientWidth) / 2));
        dialogStage.scrollTop = 0;
      }
      return true;
    }

    function ensureZoomButton() {
      if (zoomBtn || !doc?.body || typeof doc.createElement !== 'function') return zoomBtn;
      zoomBtn = doc.createElement('button');
      zoomBtn.id = 'mermaid-zoom-btn';
      zoomBtn.type = 'button';
      zoomBtn.hidden = true;
      zoomBtn.textContent = '放大';
      zoomBtn.title = '在清晰视图中放大查看此流程图';
      zoomBtn.setAttribute('aria-label', '放大查看流程图');
      zoomBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (hoveredSvg && scope.contains?.(hoveredSvg)) openZoom(hoveredSvg);
      });
      zoomBtn.addEventListener('pointerleave', event => {
        if (hoveredBox && hoveredBox.contains?.(event.relatedTarget)) return;
        hideZoomButton();
      });
      doc.body.append(zoomBtn);
      return zoomBtn;
    }

    function positionZoomButton(box, svg) {
      const btn = ensureZoomButton();
      if (!btn || typeof box.getBoundingClientRect !== 'function') return;
      const rect = box.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 24) { hideZoomButton(); return; }
      const top = Math.max(8, Math.min(rect.top + 8, (view.innerHeight || 800) - 36));
      const left = Math.max(8, Math.min(rect.right - 64, (view.innerWidth || 1200) - 72));
      hoveredBox = box;
      hoveredSvg = svg;
      btn.style.top = Math.round(top) + 'px';
      btn.style.left = Math.round(left) + 'px';
      btn.hidden = false;
    }

    const onPointerOver = event => {
      if (disposed || event.pointerType === 'touch' || isBusy?.()) return;
      if (typeof canShowOverlay === 'function' && !canShowOverlay()) return;
      const box = event.target?.closest?.(
        '.cm-md-mermaid-widget .language-mermaid, .mddoc-callout .language-mermaid, .vditor-ir__preview .language-mermaid'
      );
      if (!box || box.closest?.('.vditor-ir__marker--pre')) return;
      const svg = box.querySelector?.('svg');
      if (!svg || svg.getAttribute?.('aria-roledescription') === 'error') return;
      if (box === hoveredBox && svg === hoveredSvg && zoomBtn && !zoomBtn.hidden) return;
      positionZoomButton(box, svg);
    };
    const onPointerOut = event => {
      if (!hoveredBox) return;
      const related = event.relatedTarget;
      if (related && (hoveredBox.contains?.(related) || related === zoomBtn || zoomBtn?.contains?.(related))) return;
      hideZoomButton();
    };
    const onScrollOrResize = () => {
      if (hoveredBox) hideZoomButton();
    };
    const onScopePointerDown = () => {
      if (hoveredBox) hideZoomButton();
    };

    if (typeof scope.addEventListener === 'function') {
      scope.addEventListener('pointerover', onPointerOver, true);
      scope.addEventListener('pointerout', onPointerOut, true);
      scope.addEventListener('pointerdown', onScopePointerDown, true);
      scope.addEventListener('scroll', onScrollOrResize, { passive: true });
    }
    if (typeof view.addEventListener === 'function') {
      view.addEventListener('resize', onScrollOrResize, { passive: true });
      view.addEventListener('blur', onScrollOrResize);
    }

    if (typeof Observer === 'function') {
      observer = new Observer(records => {
        for (const record of records) {
          for (const node of record.addedNodes || []) {
            if (!node || node.nodeType !== 1) continue;
            const tag = String(node.tagName || '').toLowerCase();
            if (tag === 'svg') {
              const target = record.target;
              if (target?.classList?.contains?.('language-mermaid') && !target.closest?.('.vditor-ir__marker--pre')) {
                handleSvg(node);
              } else if (node.closest?.('.vditor-ir__preview .language-mermaid')) {
                handleSvg(node);
              }
              continue;
            }
            if (!node.firstElementChild || typeof node.querySelectorAll !== 'function') continue;
            for (const svg of node.querySelectorAll(PREVIEW_SVG_SELECTOR)) {
              handleSvg(svg);
            }
          }
        }
      });
      observer.observe(scope, { subtree: true, childList: true });
    }
    fitAll(scope);

    return {
      fitAll: () => fitAll(scope),
      refreshTheme(cdn, dark, vditor) {
        fallbackTheme = dark ? 'dark' : 'light';
        lastCdn = cdn;
        lastVditor = vditor;
        reconcileRetries = 0;
        hideZoomButton();
        closeZoomDialog();
        if (reconcileTimer !== null) { cancelTimer(reconcileTimer); reconcileTimer = null; }
        if (!scope.querySelector?.(ANY_PREVIEW_SELECTOR)) return false;
        return refreshTheme(scope, cdn, dark, vditor);
      },
      hideOverlay() {
        hideZoomButton();
        closeZoomDialog();
      },
      openZoom,
      dispose() {
        disposed = true;
        hideZoomButton();
        closeZoomDialog();
        if (reconcileTimer !== null) { cancelTimer(reconcileTimer); reconcileTimer = null; }
        observer?.disconnect();
        scope.removeEventListener?.('pointerover', onPointerOver, true);
        scope.removeEventListener?.('pointerout', onPointerOut, true);
        scope.removeEventListener?.('pointerdown', onScopePointerDown, true);
        scope.removeEventListener?.('scroll', onScrollOrResize);
        view.removeEventListener?.('resize', onScrollOrResize);
        view.removeEventListener?.('blur', onScrollOrResize);
        zoomBtn?.remove();
        dialog?.remove();
        zoomBtn = null;
        dialog = null;
        dialogStage = null;
        dialogImg = null;
        dialogPercent = null;
        lastVditor = null;
        returnFocus = null;
      }
    };
  }

  return {
    MAX_RECONCILE_RETRIES,
    ZOOM_MIN,
    ZOOM_MAX,
    ZOOM_STEP,
    parseSvgDimensions,
    parseSvgWidth,
    detectSvgTheme,
    sanitizeSvgDataUrl,
    clampZoom,
    fitDiagram,
    fitAll,
    extractMermaidSource,
    refreshTheme,
    observe
  };
});
