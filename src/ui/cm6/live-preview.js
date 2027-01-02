'use strict';

import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { getCachedMermaidSvg, renderMermaidSvg } from './mermaid-policy';
import { getCachedKatexHtml, renderKatexHtml } from './katex-loader';
import { ensureHljsLoaded, highlightSpans, normalizeLanguage } from './hljs-loader';

// Effects to refresh Live Preview widgets when theme, imageBase, or async assets change.
export const liveConfigEffect = StateEffect.define();
export const liveAssetReadyEffect = StateEffect.define();
export const setTocHeadingsEffect = StateEffect.define();

export const liveConfigField = StateField.define({
  create() {
    return { dark: false, imageBase: '', enabled: true, onOpenLink: null, onCopyCode: null };
  },
  update(value, tr) {
    let next = value;
    for (const effect of tr.effects) {
      if (effect.is(liveConfigEffect)) {
        next = { ...next, ...effect.value };
      }
    }
    return next;
  },
});

function selectionTouches(selection, from, to) {
  for (const range of selection.ranges) {
    if (range.from <= to && range.to >= from) return true;
  }
  return false;
}

function selectionTouchesLine(state, lineFrom, lineTo) {
  return selectionTouches(state.selection, lineFrom, lineTo);
}

// Strict local image validation matching MdDoc's per-document capability boundary (Electron mddoc://doc/<uuid>/ or Tauri http://mddoc-doc.localhost/<uuid>/).
const VALID_DOC_BASE_RE = /^(?:mddoc:\/\/doc|http:\/\/mddoc-doc\.localhost)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/;
const VALID_IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;

export function resolveSafeLocalImageUrl(rawSrc, imageBase) {
  const cleaned = String(rawSrc || '').trim().replace(/^<|>$/g, '');
  if (!cleaned) return { ok: false, reason: 'empty' };
  if (/^data:image\/(png|jpe?g|gif|webp|bmp|avif);base64,/i.test(cleaned)) {
    return { ok: true, href: cleaned };
  }
  if (!VALID_DOC_BASE_RE.test(imageBase || '')) {
    return { ok: false, reason: 'no-base' };
  }
  const isTauriDoc = imageBase.startsWith('http://mddoc-doc.localhost/');
  if (/^mddoc:/i.test(cleaned)) {
    // Reject non-canonical raw authority (e.g. user@doc, doc:123, doc.evil) before Chromium URL strips userinfo/port.
    if (!cleaned.startsWith(imageBase)) return { ok: false, reason: 'raw-authority' };
  } else if (isTauriDoc && /^http:\/\/mddoc-doc\.localhost\//i.test(cleaned)) {
    if (!cleaned.startsWith(imageBase)) return { ok: false, reason: 'raw-authority' };
  } else if (/^(https?|ftp|file|javascript|vbscript|blob|data):/i.test(cleaned)) {
    return { ok: false, reason: 'remote' };
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(cleaned)) {
    return { ok: false, reason: 'scheme' };
  } else if (/^[/\\]/.test(cleaned)) {
    return { ok: false, reason: 'outside' };
  }
  try {
    const base = new URL(imageBase);
    const url = new URL(cleaned, base);
    if (url.protocol !== base.protocol || url.hostname !== base.hostname || url.port || url.username || url.password) {
      return { ok: false, reason: 'protocol' };
    }
    if (!url.href.startsWith(imageBase) || !url.pathname.startsWith(base.pathname)) {
      return { ok: false, reason: 'outside' };
    }
    const relative = decodeURIComponent(url.pathname.slice(base.pathname.length));
    if (!relative || relative.includes('\\') || relative.startsWith('/') || relative.split('/').includes('..') || /[\x00-\x1f:]/.test(relative)) {
      return { ok: false, reason: 'traversal' };
    }
    if (!VALID_IMAGE_EXT_RE.test(relative)) {
      return { ok: false, reason: 'extension' };
    }
    return { ok: true, href: url.href };
  } catch {
    return { ok: false, reason: 'malformed' };
  }
}

let sharedCalloutSanitizer = null;
let activeCalloutImageBase = '';

function sanitizeFragmentWithImages(html, imageBase) {
  const DOMPurify = window.DOMPurify;
  if (!DOMPurify) return '';
  if (!sharedCalloutSanitizer) {
    sharedCalloutSanitizer = DOMPurify(window);
    sharedCalloutSanitizer.addHook('uponSanitizeAttribute', (node, data) => {
      if (node.tagName !== 'IMG' || data.attrName !== 'src') return;
      const raw = String(data.attrValue || '').replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '').replace(/[\t\r\n]/g, '');
      data.keepAttr = false;
      const check = resolveSafeLocalImageUrl(raw, activeCalloutImageBase);
      if (check.ok) {
        node.setAttribute('src', check.href);
        data.attrValue = check.href;
        data.keepAttr = true;
        data.forceKeepAttr = true;
      }
    });
  }
  activeCalloutImageBase = imageBase || '';
  try {
    return sharedCalloutSanitizer.sanitize(html, {
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'audio', 'video', 'style'],
      FORBID_ATTR: ['srcset'],
    });
  } finally {
    activeCalloutImageBase = '';
  }
}

function installSafeLineBreakRule(md) {
  if (!md || md.__mddocSafeBrInstalled) return md;
  md.__mddocSafeBrInstalled = true;
  // Whitelist strictly attribute-free <br> / <br/> / <br /> while keeping html: false (zero XSS surface).
  md.inline.ruler.before('html_inline', 'mddoc_safe_br', (state, silent) => {
    if (state.src.charCodeAt(state.pos) !== 0x3c /* < */) return false;
    const match = /^<br\s*\/?>/i.exec(state.src.slice(state.pos));
    if (!match) return false;
    if (!silent) {
      state.push('hardbreak', 'br', 0);
    }
    state.pos += match[0].length;
    return true;
  });
  return md;
}

let sharedMd = null;
function getMarkdownIt() {
  if (!sharedMd && typeof window !== 'undefined' && window.markdownit) {
    sharedMd = installSafeLineBreakRule(
      window.markdownit({ html: false, linkify: false, typographer: false, breaks: false })
    );
  }
  return sharedMd;
}

function createMarkdownRendererForImages(imageBase) {
  const md = getMarkdownIt();
  if (!md) return null;
  return src => {
    const tokens = md.parse(src, {});
    const rewriteTokens = list => {
      for (const t of list || []) {
        if (t.type === 'image') {
          const idx = t.attrIndex('src');
          if (idx >= 0) {
            const raw = t.attrs[idx][1];
            const res = resolveSafeLocalImageUrl(raw, imageBase);
            t.attrs[idx][1] = res.ok ? res.href : '';
          }
        }
        if (t.children) rewriteTokens(t.children);
      }
    };
    rewriteTokens(tokens);
    return md.renderer.render(tokens, md.options, {});
  };
}

function enterSourceAtDom(view, domNode, fallbackPos) {
  let pos = fallbackPos;
  try {
    if (domNode?.isConnected) pos = view.posAtDOM(domNode);
  } catch {
    pos = fallbackPos;
  }
  const clamped = Math.max(0, Math.min(pos, view.state.doc.length));
  view.dispatch({
    selection: { anchor: clamped },
    scrollIntoView: false,
  });
  view.focus();
}

// =========================================================================
// Block & Inline Widgets
// =========================================================================

class TableWidget extends WidgetType {
  constructor(source, from, imageBase, dark) {
    super();
    this.source = source;
    this.from = from;
    this.imageBase = imageBase;
    this.dark = dark;
  }
  eq(other) {
    return (
      other instanceof TableWidget &&
      this.source === other.source &&
      this.imageBase === other.imageBase &&
      this.dark === other.dark
    );
  }
  toDOM(view) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-widget cm-md-table-widget vditor-reset';
    wrap.tabIndex = -1;
    const render = createMarkdownRendererForImages(this.imageBase);
    if (render) {
      const html = sanitizeFragmentWithImages(render(this.source), this.imageBase);
      wrap.innerHTML = html;
      // Preserve alt label for blocked/missing images inside table cells.
      for (const img of [...wrap.querySelectorAll('img')]) {
        if (!img.getAttribute('src')) {
          const span = document.createElement('span');
          span.className = 'cm-md-img-blocked';
          span.textContent = '[图片不可用：' + (img.alt || '') + ']';
          img.replaceWith(span);
        }
      }
      if (window.MdDocTables) window.MdDocTables.apply(wrap);
    } else {
      wrap.textContent = this.source;
    }
    // Single click / drag selects & copies cell text cleanly; double click opens Markdown source for editing.
    wrap.addEventListener('dblclick', e => {
      if (e.button !== 0) return;
      if (e.target.closest('a[href]') && e.ctrlKey) return;
      e.preventDefault();
      enterSourceAtDom(view, wrap, this.from);
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

class MermaidWidget extends WidgetType {
  constructor(source, from, dark) {
    super();
    this.source = source;
    this.from = from;
    this.dark = dark;
  }
  eq(other) {
    return other instanceof MermaidWidget && this.source === other.source && this.dark === other.dark;
  }
  toDOM(view) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-widget cm-md-mermaid-widget';
    const box = document.createElement('div');
    box.className = 'language-mermaid';
    wrap.append(box);

    const applySvg = svgMarkup => {
      box.innerHTML = svgMarkup;
      box.dataset.processed = 'true';
      const svg = box.querySelector('svg');
      if (svg && window.MdDocMermaidView?.fitDiagram) {
        window.MdDocMermaidView.fitDiagram(svg);
      }
    };

    const cached = getCachedMermaidSvg(this.source, this.dark);
    if (cached) {
      applySvg(cached);
    } else {
      const loading = document.createElement('div');
      loading.className = 'cm-md-widget-loading';
      loading.textContent = '正在渲染 Mermaid 图表…';
      box.append(loading);
      renderMermaidSvg(this.source, this.dark)
        .then(svgMarkup => {
          if (!wrap.isConnected) return;
          applySvg(svgMarkup);
        })
        .catch(err => {
          if (!wrap.isConnected) return;
          box.replaceChildren();
          const pre = document.createElement('pre');
          pre.className = 'cm-md-widget-error';
          pre.textContent = 'Mermaid 渲染失败：' + (err?.message || String(err));
          box.append(pre);
          box.dataset.processed = 'true';
        });
    }

    wrap.addEventListener('dblclick', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      enterSourceAtDom(view, wrap, this.from);
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

class MathWidget extends WidgetType {
  constructor(tex, from, displayMode) {
    super();
    this.tex = tex;
    this.from = from;
    this.displayMode = !!displayMode;
  }
  eq(other) {
    return other instanceof MathWidget && this.tex === other.tex && this.displayMode === other.displayMode;
  }
  toDOM(view) {
    const el = document.createElement(this.displayMode ? 'div' : 'span');
    el.className = this.displayMode ? 'cm-md-widget cm-md-math-block' : 'cm-md-math-inline';
    const cached = getCachedKatexHtml(this.tex, this.displayMode);
    if (cached !== undefined) {
      el.innerHTML = cached;
    } else {
      el.textContent = this.tex;
      renderKatexHtml(this.tex, this.displayMode)
        .then(html => {
          if (el.isConnected) el.innerHTML = html;
        })
        .catch(() => {
          if (el.isConnected) el.textContent = this.tex;
        });
    }
    el.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      enterSourceAtDom(view, el, this.from);
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

class CalloutWidget extends WidgetType {
  constructor(marker, body, from, imageBase, dark, refsSuffix) {
    super();
    this.marker = marker;
    this.body = body;
    this.from = from;
    this.imageBase = imageBase;
    this.dark = dark;
    this.refsSuffix = refsSuffix || '';
  }
  eq(other) {
    return (
      other instanceof CalloutWidget &&
      this.marker === other.marker &&
      this.body === other.body &&
      this.imageBase === other.imageBase &&
      this.dark === other.dark &&
      this.refsSuffix === other.refsSuffix
    );
  }
  toDOM(view) {
    const box = document.createElement('div');
    box.className = 'cm-md-widget mddoc-callout vditor-reset';
    box.setAttribute('role', 'note');
    if (this.marker) {
      const m = document.createElement('div');
      m.className = 'mddoc-callout-marker';
      m.textContent = this.marker;
      box.append(m);
    }
    const bodyEl = document.createElement('div');
    bodyEl.className = 'mddoc-callout-body';
    const render = createMarkdownRendererForImages(this.imageBase);
    if (render) {
      const source = this.refsSuffix ? this.body + '\n\n' + this.refsSuffix : this.body;
      bodyEl.innerHTML = sanitizeFragmentWithImages(render(source), this.imageBase);
      for (const img of [...bodyEl.querySelectorAll('img')]) {
        if (!img.getAttribute('src')) {
          const span = document.createElement('span');
          span.className = 'cm-md-img-blocked';
          span.textContent = '[图片不可用：' + (img.alt || '') + ']';
          img.replaceWith(span);
        }
      }
      if (window.MdDocTables) window.MdDocTables.apply(bodyEl);
      let needsHljs = false;
      for (const pre of [...bodyEl.querySelectorAll('pre')]) {
        const code = pre.querySelector('code');
        if (!code) continue;
        const langClass = [...code.classList].find(c => c.startsWith('language-'));
        if (langClass === 'language-mermaid') {
          const src = code.textContent || '';
          const mBox = document.createElement('div');
          mBox.className = 'language-mermaid';
          const applyCalloutSvg = svg => {
            mBox.innerHTML = svg;
            mBox.dataset.processed = 'true';
            const svgEl = mBox.querySelector('svg');
            if (svgEl && window.MdDocMermaidView?.fitDiagram) window.MdDocMermaidView.fitDiagram(svgEl);
          };
          const cached = getCachedMermaidSvg(src, this.dark);
          if (cached) {
            applyCalloutSvg(cached);
          } else {
            mBox.innerHTML = '<div class="cm-md-widget-loading">正在渲染 Mermaid 图表…</div>';
            renderMermaidSvg(src, this.dark)
              .then(svg => {
                if (!mBox.isConnected) return;
                applyCalloutSvg(svg);
              })
              .catch(err => {
                if (!mBox.isConnected) return;
                const errEl = document.createElement('pre');
                errEl.className = 'cm-md-widget-error';
                errEl.textContent = 'Mermaid 渲染失败：' + (err?.message || String(err));
                mBox.replaceChildren(errEl);
                mBox.dataset.processed = 'true';
              });
          }
          pre.replaceWith(mBox);
          continue;
        }
        if (langClass) {
          const lang = normalizeLanguage(langClass.slice(9));
          if (window.hljs) {
            if (lang && window.hljs.getLanguage(lang)) {
              code.innerHTML = window.DOMPurify.sanitize(
                window.hljs.highlight(code.textContent, { language: lang, ignoreIllegals: true }).value
              );
              code.classList.add('hljs');
            }
          } else {
            needsHljs = true;
          }
        }
        const copyBtn = createSafeCopyButton(() => code.textContent.replace(/\n$/, ''), view);
        pre.style.position = 'relative';
        pre.prepend(copyBtn);
      }
      // Hydrate block ($$...$$) and inline ($...$) KaTeX inside callout text nodes only (never inside code/pre/mermaid).
      const mathWalker = document.createTreeWalker(bodyEl, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.includes('$')) return NodeFilter.FILTER_REJECT;
          if (node.parentElement?.closest('code, pre, .language-mermaid, .katex')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      const mathTextNodes = [];
      let mNode;
      while ((mNode = mathWalker.nextNode())) mathTextNodes.push(mNode);
      for (const node of mathTextNodes) {
        const text = node.nodeValue || '';
        const matches = [];
        const re = /\$\$([\s\S]+?)\$\$|\$(?!\s)([^\n$]+?)(?<!\s)\$/g;
        let match;
        while ((match = re.exec(text)) !== null) {
          const isBlock = match[1] !== undefined;
          const expr = (isBlock ? match[1] : match[2]).trim();
          if (!expr) continue;
          matches.push({ start: match.index, end: match.index + match[0].length, expr, display: isBlock });
        }
        if (!matches.length) continue;
        const frag = document.createDocumentFragment();
        let cursor = 0;
        for (const item of matches) {
          if (item.start > cursor) frag.append(document.createTextNode(text.slice(cursor, item.start)));
          const slot = document.createElement(item.display ? 'div' : 'span');
          slot.className = item.display ? 'cm-md-math-block' : 'cm-md-math-inline';
          const cachedHtml = getCachedKatexHtml(item.expr, item.display);
          if (cachedHtml !== undefined) {
            slot.innerHTML = cachedHtml;
          } else {
            slot.textContent = item.display ? `$$${item.expr}$$` : `$${item.expr}$`;
            renderKatexHtml(item.expr, item.display)
              .then(html => { if (slot.isConnected && html) slot.innerHTML = html; })
              .catch(() => {});
          }
          frag.append(slot);
          cursor = item.end;
        }
        if (cursor < text.length) frag.append(document.createTextNode(text.slice(cursor)));
        node.replaceWith(frag);
      }
      if (needsHljs) {
        ensureHljsLoaded(this.dark)
          .then(() => {
            if (view.dom?.isConnected) view.dispatch({ effects: liveAssetReadyEffect.of('hljs') });
          })
          .catch(() => {});
      }
    } else {
      bodyEl.textContent = this.body;
    }
    box.append(bodyEl);
    box.addEventListener('dblclick', e => {
      if (e.button !== 0) return;
      if (e.target.closest('.mddoc-code-copy-btn')) return;
      if (e.target.closest('a[href]') && e.ctrlKey) return;
      e.preventDefault();
      enterSourceAtDom(view, box, this.from);
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class ImageWidget extends WidgetType {
  constructor(alt, rawSrc, from, imageBase) {
    super();
    this.alt = alt;
    this.rawSrc = rawSrc;
    this.from = from;
    this.imageBase = imageBase;
  }
  eq(other) {
    return (
      other instanceof ImageWidget &&
      this.alt === other.alt &&
      this.rawSrc === other.rawSrc &&
      this.imageBase === other.imageBase
    );
  }
  toDOM(view) {
    const check = resolveSafeLocalImageUrl(this.rawSrc, this.imageBase);
    const wrap = document.createElement('span');
    wrap.className = 'cm-md-image-wrap';
    if (!check.ok) {
      const badge = document.createElement('span');
      badge.className = 'cm-md-img-blocked';
      badge.textContent = check.reason === 'remote'
        ? `[已阻止远程图片：${this.alt || this.rawSrc}]`
        : `[图片不可用：${this.alt || this.rawSrc}]`;
      wrap.append(badge);
    } else {
      const img = document.createElement('img');
      img.className = 'cm-md-image';
      img.alt = this.alt;
      img.src = check.href;
      img.draggable = false;
      img.addEventListener('error', () => {
        if (!wrap.isConnected) return;
        const badge = document.createElement('span');
        badge.className = 'cm-md-img-blocked';
        badge.textContent = `[图片不可用：${this.alt || this.rawSrc}]`;
        wrap.replaceChildren(badge);
      });
      wrap.append(img);
    }
    wrap.addEventListener('dblclick', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      enterSourceAtDom(view, wrap, this.from);
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(checked, pos) {
    super();
    this.checked = checked;
    this.pos = pos;
  }
  eq(other) {
    return other instanceof CheckboxWidget && this.checked === other.checked && this.pos === other.pos;
  }
  toDOM(view) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'cm-md-checkbox';
    input.checked = this.checked;
    input.setAttribute('aria-label', this.checked ? '已完成任务' : '未完成任务');
    input.addEventListener('mousedown', e => {
      e.preventDefault();
      e.stopPropagation();
      if (view.state.readOnly || view.composing) return;
      const ch = view.state.doc.sliceString(this.pos, this.pos + 3);
      if (/^\[[ xX]\]$/.test(ch)) {
        view.dispatch({
          changes: { from: this.pos, to: this.pos + 3, insert: this.checked ? '[ ]' : '[x]' },
          userEvent: 'input',
        });
      }
    });
    return input;
  }
  ignoreEvent() {
    return true;
  }
}

class HrWidget extends WidgetType {
  eq(other) {
    return other instanceof HrWidget;
  }
  toDOM() {
    const hr = document.createElement('hr');
    hr.className = 'cm-md-hr';
    return hr;
  }
}

class BulletWidget extends WidgetType {
  eq(other) {
    return other instanceof BulletWidget;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-md-bullet';
    span.textContent = '• ';
    return span;
  }
}

class TocWidget extends WidgetType {
  constructor(items, from) {
    super();
    this.items = items;
    this.from = from;
    this.key = items.map(h => h.level + ':' + h.text + ':' + h.start).join('\n');
  }
  eq(other) {
    return other instanceof TocWidget && this.key === other.key;
  }
  toDOM(view) {
    const nav = document.createElement('div');
    nav.className = 'cm-md-widget cm-md-toc';
    const title = document.createElement('div');
    title.className = 'cm-md-toc-title';
    title.textContent = '目录';
    nav.append(title);
    if (!this.items.length) {
      const empty = document.createElement('div');
      empty.className = 'cm-md-toc-empty';
      empty.textContent = '暂无标题';
      nav.append(empty);
    } else {
      const list = document.createElement('ul');
      for (const h of this.items) {
        const li = document.createElement('li');
        li.style.paddingLeft = Math.max(0, h.level - 1) * 14 + 'px';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = h.text;
        btn.addEventListener('mousedown', e => {
          e.preventDefault();
          e.stopPropagation();
          if (view.composing) return;
          view.dispatch({
            selection: { anchor: h.start },
            effects: EditorView.scrollIntoView(h.start, { y: 'start' }),
          });
          view.focus();
        });
        li.append(btn);
        list.append(li);
      }
      nav.append(list);
    }
    nav.addEventListener('mousedown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault();
      enterSourceAtDom(view, nav, this.from);
    });
    return nav;
  }
  ignoreEvent() {
    return true;
  }
}

// CSP-safe, editor-external clipboard copy helper (matches code-copy.js security boundary).
function createSafeCopyButton(getCode, view) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mddoc-code-copy-btn';
  btn.textContent = '复制';
  btn.setAttribute('aria-label', '复制');
  const stop = e => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  let resetTimer = null;
  const copy = e => {
    stop(e);
    if (!e.isTrusted || !btn.isConnected || view?.composing) return;
    const active = document.activeElement;
    const prevSel = view?.state?.selection;
    let copied = false;
    let temp;
    try {
      temp = document.createElement('textarea');
      temp.value = getCode();
      temp.readOnly = true;
      temp.tabIndex = -1;
      temp.style.cssText = 'position:fixed;left:-10000px;top:0;opacity:0';
      document.body.append(temp);
      temp.focus({ preventScroll: true });
      temp.select();
      copied = document.execCommand('copy') === true;
    } catch {
      copied = false;
    } finally {
      temp?.remove();
      if (active?.isConnected && active !== temp) active.focus({ preventScroll: true });
      if (prevSel && view) {
        try { view.dispatch({ selection: prevSel, scrollIntoView: false }); } catch {}
      }
      clearTimeout(resetTimer);
      btn.textContent = copied ? '已复制' : '复制失败';
      btn.setAttribute('aria-label', copied ? '已复制' : '复制失败，请重试');
      resetTimer = setTimeout(() => {
        if (btn.isConnected) {
          btn.textContent = '复制';
          btn.setAttribute('aria-label', '复制');
        }
      }, 1500);
    }
  };
  btn.addEventListener('pointerdown', stop);
  btn.addEventListener('mousedown', stop);
  btn.addEventListener('click', copy);
  return btn;
}

class CodeFenceHeaderWidget extends WidgetType {
  constructor(lang, bodyFrom, bodyTo) {
    super();
    this.lang = lang || '';
    this.bodyFrom = bodyFrom;
    this.bodyTo = bodyTo;
  }
  eq(other) {
    return (
      other instanceof CodeFenceHeaderWidget &&
      this.lang === other.lang &&
      this.bodyFrom === other.bodyFrom &&
      this.bodyTo === other.bodyTo
    );
  }
  toDOM(view) {
    const bar = document.createElement('span');
    bar.className = 'cm-md-code-header';
    if (this.lang) {
      const badge = document.createElement('span');
      badge.className = 'cm-md-code-lang';
      badge.textContent = this.lang;
      bar.append(badge);
    }
    const copyBtn = createSafeCopyButton(() => {
      const doc = view.state.doc;
      const a = Math.max(0, Math.min(this.bodyFrom, doc.length));
      const b = Math.max(a, Math.min(this.bodyTo, doc.length));
      return doc.sliceString(a, b).replace(/\n$/, '');
    }, view);
    bar.append(copyBtn);
    return bar;
  }
  ignoreEvent() {
    return true;
  }
}

// =========================================================================
// Block Descriptor Scanner (runs ONLY on docChanged, cached in StateField)
// =========================================================================

let cachedRefLinesSig = null;
let cachedRefOut = '';

function extractCalloutReferences(text, lines) {
  if (!text.includes(']:') || typeof window === 'undefined' || !window.markdownit) return '';
  if (Array.isArray(lines)) {
    const refParts = [];
    let fenceChar = '';
    let fenceLen = 0;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (fenceChar) {
        const cm = ln.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
        if (cm && cm[1][0] === fenceChar && cm[1].length >= fenceLen) {
          fenceChar = '';
          fenceLen = 0;
        }
        continue;
      }
      if (ln.includes('`') || ln.includes('~')) {
        const fm = ln.match(/^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/);
        if (fm && !(fm[1][0] === '`' && fm[2].includes('`'))) {
          fenceChar = fm[1][0];
          fenceLen = fm[1].length;
          continue;
        }
      }
      if (ln.includes(']:')) {
        // Include line index and up to 2 continuation lines (multi-line destination & title)
        refParts.push(`${i}:${ln}\n${lines[i + 1] || ''}\n${lines[i + 2] || ''}`);
      }
    }
    if (!refParts.length) return '';
    const sig = refParts.join('\0');
    if (sig === cachedRefLinesSig) return cachedRefOut;
    cachedRefLinesSig = sig;
  }
  try {
    const env = {};
    const md = window.markdownit({ html: false, linkify: false });
    md.block.parse(text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '\ufffd').replace(/^\ufeff/, ''), md, env, []);
    const built = Object.entries(env.references || {})
      .map(([label, ref]) =>
        '[' + label.replace(/[\\[\]]/g, c => '\\' + c) + ']: <' +
        ref.href.replace(/[<>\r\n]/g, c => encodeURIComponent(c)) + '>' +
        (ref.title ? ' ' + JSON.stringify(ref.title.replace(/[\r\n]+/g, ' ')) : '')
      )
      .join('\n');
    if (Array.isArray(lines)) cachedRefOut = built;
    return built;
  } catch {
    if (Array.isArray(lines)) cachedRefOut = '';
    return '';
  }
}

function scanSpecialBlocks(doc) {
  const blocks = [];
  const lineCount = doc.lines;
  // Fast sequential pass over lines without per-line B-Tree lookups.
  const lines = [];
  const starts = [];
  let offset = 0;
  const iter = doc.iterLines();
  while (!iter.next().done) {
    lines.push(iter.value);
    starts.push(offset);
    offset += iter.value.length + 1;
  }

  // 1. Callout blocks (conservative column-0 scanner shared with export).
  const calloutRanges = [];
  let hasCallout = false;
  for (let k = 0; k < lines.length; k++) {
    if (lines[k].startsWith(':::callout')) { hasCallout = true; break; }
  }
  if (hasCallout && window.MdDocCalloutSyntax) {
    const fullText = doc.toString();
    const refsSuffix = extractCalloutReferences(fullText, lines);
    const scanned = window.MdDocCalloutSyntax.scan(fullText);
    for (const c of scanned) {
      const from = c.start;
      const to = c.end > c.start && fullText.charCodeAt(c.end - 1) === 10 ? c.end - 1 : c.end;
      calloutRanges.push([from, to]);
      blocks.push({ type: 'callout', from, to, marker: c.marker, body: c.body, refsSuffix });
    }
  }
  calloutRanges.sort((a, b) => a[0] - b[0]);
  let calloutCursor = 0;
  const insideCallout = pos => {
    while (calloutCursor < calloutRanges.length && calloutRanges[calloutCursor][1] < pos) calloutCursor++;
    return calloutCursor < calloutRanges.length && pos >= calloutRanges[calloutCursor][0] && pos <= calloutRanges[calloutCursor][1];
  };

  // 2. Single linear line pass for fenced code blocks (mermaid + regular), block math $$, and GFM tables.
  let i = 0;
  while (i < lineCount) {
    const lineFrom = starts[i];
    const text = lines[i];
    const lineTo = lineFrom + text.length;
    if (insideCallout(lineFrom)) { i++; continue; }

    // Fenced code block (``` or ~~~)
    if (text.includes('`') || text.includes('~')) {
      const fenceMatch = text.match(/^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/);
      if (fenceMatch && !(fenceMatch[1][0] === '`' && fenceMatch[2].includes('`'))) {
        const fenceChar = fenceMatch[1][0];
        const fenceLen = fenceMatch[1].length;
        const lang = fenceMatch[2].trim().split(/\s+/)[0] || '';
        let closeIdx = -1;
        let j = i + 1;
        while (j < lineCount) {
          const curText = lines[j];
          const closeMatch = curText.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
          if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
            closeIdx = j;
            break;
          }
          j++;
        }
        const endIdx = closeIdx >= 0 ? closeIdx : lineCount - 1;
        const endTo = starts[endIdx] + lines[endIdx].length;
        const bodyFrom = lineTo < starts[endIdx] ? lineTo + 1 : lineTo;
        const bodyTo = closeIdx >= 0 ? starts[closeIdx] : endTo;
        if (lang.toLowerCase() === 'mermaid' && closeIdx >= 0) {
          const body = doc.sliceString(bodyFrom, bodyTo);
          blocks.push({
            type: 'mermaid',
            from: lineFrom,
            to: endTo,
            source: body,
            lang: 'mermaid',
            openLineNo: i + 1,
            closeLineNo: closeIdx + 1,
            bodyFrom,
            bodyTo,
          });
        } else {
          blocks.push({
            type: 'code',
            from: lineFrom,
            to: endTo,
            openLineNo: i + 1,
            closeLineNo: closeIdx >= 0 ? closeIdx + 1 : -1,
            endLineNo: endIdx + 1,
            lang,
            bodyFrom,
            bodyTo,
          });
        }
        i = endIdx + 1;
        continue;
      }
    }

    // Block math: $$ ... $$ (multi-line or single-line $$...$$)
    if (text.includes('$$')) {
      if (/^ {0,3}\$\$[ \t]*$/.test(text)) {
        let closeIdx = -1;
        let j = i + 1;
        while (j < lineCount) {
          if (/^ {0,3}\$\$[ \t]*$/.test(lines[j])) {
            closeIdx = j;
            break;
          }
          j++;
        }
        if (closeIdx >= 0) {
          const bodyFrom = lineTo + 1;
          const bodyTo = starts[closeIdx];
          const tex = doc.sliceString(bodyFrom, bodyTo).trim();
          blocks.push({ type: 'math', from: lineFrom, to: starts[closeIdx] + lines[closeIdx].length, tex });
          i = closeIdx + 1;
          continue;
        }
      } else {
        const singleMath = text.match(/^ {0,3}\$\$(.+?)\$\$[ \t]*$/);
        if (singleMath && singleMath[1].trim()) {
          blocks.push({ type: 'math', from: lineFrom, to: lineTo, tex: singleMath[1].trim() });
          i++;
          continue;
        }
      }
    }

    // GFM Table: header row with `|` followed by delimiter row `| --- |` (including single `-`)
    if (text.includes('|') && i + 1 < lineCount) {
      const sepText = lines[i + 1];
      if (/^ {0,3}\|?[ \t]*:?-+?:?[ \t]*(?:\|[ \t]*:?-+?:?[ \t]*)+\|?[ \t]*$/.test(sepText) ||
          /^ {0,3}\|[ \t]*:?-+?:?[ \t]*\|?[ \t]*$/.test(sepText)) {
        let endIdx = i + 1;
        while (endIdx + 1 < lineCount) {
          const nextText = lines[endIdx + 1];
          if (!nextText.trim() || !nextText.includes('|')) break;
          if (/^ {0,3}(#{1,6}\s|```|~~~|:::|\$\$)/.test(nextText)) break;
          endIdx++;
        }
        const endTo = starts[endIdx] + lines[endIdx].length;
        blocks.push({
          type: 'table',
          from: lineFrom,
          to: endTo,
          source: doc.sliceString(lineFrom, endTo),
        });
        i = endIdx + 1;
        continue;
      }
    }

    i++;
  }

  blocks.sort((a, b) => a.from - b.from);
  return blocks;
}

const BLOCK_TRIGGER_RE = /[\n\r`~$|:<>\-]/;
const LINE_STRUCT_RE = /[|`~$<>]|:::|\]:/;

function canFastMapBlocks(tr, blocks) {
  let canFast = true;
  const oldDoc = tr.startState.doc;
  const newDoc = tr.state.doc;
  tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
    if (!canFast) return;
    const ins = inserted.toString();
    if (BLOCK_TRIGGER_RE.test(ins)) { canFast = false; return; }
    if (toA > fromA && BLOCK_TRIGGER_RE.test(oldDoc.sliceString(fromA, toA))) { canFast = false; return; }

    // Inspect the edited line and its immediate neighbors for structural/blank-line changes
    // (e.g. indentation 4->3 spaces, blank line before :::callout, GFM table, reference link def).
    const oldLine = oldDoc.lineAt(fromA);
    const newLine = newDoc.lineAt(fromB);
    const oldBlank = /^[ \t]*$/.test(oldLine.text);
    const newBlank = /^[ \t]*$/.test(newLine.text);
    if (oldBlank !== newBlank) { canFast = false; return; }
    if (LINE_STRUCT_RE.test(oldLine.text) || LINE_STRUCT_RE.test(newLine.text)) { canFast = false; return; }
    if (/^[ \t]/.test(ins) || (toA > fromA && /^[ \t]/.test(oldDoc.sliceString(fromA, toA)))) {
      if (fromA - oldLine.from <= 4) { canFast = false; return; }
    }
    if (oldLine.number < oldDoc.lines && LINE_STRUCT_RE.test(oldDoc.line(oldLine.number + 1).text)) {
      canFast = false; return;
    }

    // Check if change falls inside or immediately adjacent to any existing block.
    for (let k = 0; k < blocks.length; k++) {
      const b = blocks[k];
      if (toA >= b.from - 1 && fromA <= b.to + 1) { canFast = false; return; }
    }
  });
  return canFast;
}

const blockDescriptorsField = StateField.define({
  create(state) {
    return { blocks: scanSpecialBlocks(state.doc), fastMapped: false };
  },
  update(value, tr) {
    if (!tr.docChanged) return value.fastMapped ? { blocks: value.blocks, fastMapped: false } : value;
    if (canFastMapBlocks(tr, value.blocks)) {
      const mapped = value.blocks.map(b => {
        const next = { ...b, from: tr.changes.mapPos(b.from, 1), to: tr.changes.mapPos(b.to, 1) };
        if (b.type === 'code' || b.type === 'mermaid') {
          next.bodyFrom = tr.changes.mapPos(b.bodyFrom, 1);
          next.bodyTo = tr.changes.mapPos(b.bodyTo, 1);
        }
        return next;
      });
      return { blocks: mapped, fastMapped: true };
    }
    return { blocks: scanSpecialBlocks(tr.state.doc), fastMapped: false };
  },
});

// Cached [TOC] headings pushed from debounced outlineController (O(1) on keystrokes, zero rescan).
const tocHeadingsField = StateField.define({
  create() {
    return [];
  },
  update(items, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setTocHeadingsEffect)) {
        return Array.isArray(effect.value) ? effect.value : [];
      }
    }
    return items;
  },
});

function buildBlockDecorations(state) {
  const cfg = state.field(liveConfigField);
  if (!cfg.enabled) return Decoration.none;
  const { blocks } = state.field(blockDescriptorsField);
  if (!blocks.length) return Decoration.none;

  const decos = [];
  for (const b of blocks) {
    if (b.type === 'code') continue;
    if (selectionTouches(state.selection, b.from, b.to)) continue;
    let widget = null;
    if (b.type === 'table') {
      widget = new TableWidget(b.source, b.from, cfg.imageBase, cfg.dark);
    } else if (b.type === 'mermaid') {
      widget = new MermaidWidget(b.source, b.from, cfg.dark);
    } else if (b.type === 'math') {
      widget = new MathWidget(b.tex, b.from, true);
    } else if (b.type === 'callout') {
      widget = new CalloutWidget(b.marker, b.body, b.from, cfg.imageBase, cfg.dark, b.refsSuffix);
    }
    if (widget) {
      decos.push(Decoration.replace({ widget, block: true }).range(b.from, b.to));
    }
  }
  return Decoration.set(decos, true);
}

function activeBlockSignature(state) {
  const { blocks } = state.field(blockDescriptorsField);
  if (!blocks.length) return '';
  let sig = '';
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.type === 'code') continue;
    if (selectionTouches(state.selection, b.from, b.to)) sig += i + ',';
  }
  return sig;
}

const blockWidgetsField = StateField.define({
  create(state) {
    return { sig: activeBlockSignature(state), decos: buildBlockDecorations(state) };
  },
  update(value, tr) {
    const configChanged = tr.effects.some(e => e.is(liveConfigEffect) || e.is(liveAssetReadyEffect));
    if (configChanged) {
      return { sig: activeBlockSignature(tr.state), decos: buildBlockDecorations(tr.state) };
    }
    if (tr.docChanged) {
      const desc = tr.state.field(blockDescriptorsField);
      const nextSig = activeBlockSignature(tr.state);
      if (desc.fastMapped && nextSig === value.sig) {
        return { sig: nextSig, decos: value.decos.map(tr.changes) };
      }
      return { sig: nextSig, decos: buildBlockDecorations(tr.state) };
    }
    if (tr.selection) {
      const nextSig = activeBlockSignature(tr.state);
      if (nextSig !== value.sig) {
        return { sig: nextSig, decos: buildBlockDecorations(tr.state) };
      }
    }
    return value;
  },
  provide: f => EditorView.decorations.from(f, v => v.decos),
});

// =========================================================================
// Visible-Viewport Inline & Single-Line Decorations (ViewPlugin)
// =========================================================================

const hideDeco = Decoration.replace({});
const mutedMark = Decoration.mark({ class: 'cm-md-syntax' });
const strongMark = Decoration.mark({ class: 'cm-md-strong' });
const emMark = Decoration.mark({ class: 'cm-md-em' });
const strikeMark = Decoration.mark({ class: 'cm-md-strike' });
const inlineCodeMark = Decoration.mark({ class: 'cm-md-inline-code' });
const quoteLineDeco = Decoration.line({ class: 'cm-md-quote-line' });
const quoteFirstDeco = Decoration.line({ class: 'cm-md-quote-line cm-md-quote-first' });
const quoteLastDeco = Decoration.line({ class: 'cm-md-quote-line cm-md-quote-last' });
const quoteSingleDeco = Decoration.line({ class: 'cm-md-quote-line cm-md-quote-first cm-md-quote-last' });
const codeLineDeco = Decoration.line({ class: 'cm-md-code-line' });
const codeOpenLineDeco = Decoration.line({ class: 'cm-md-code-line cm-md-code-open' });
const codeCloseLineDeco = Decoration.line({ class: 'cm-md-code-line cm-md-code-close' });

const headingLineDecos = [
  null,
  Decoration.line({ class: 'cm-md-h1', attributes: { role: 'heading', 'aria-level': '1' } }),
  Decoration.line({ class: 'cm-md-h2', attributes: { role: 'heading', 'aria-level': '2' } }),
  Decoration.line({ class: 'cm-md-h3', attributes: { role: 'heading', 'aria-level': '3' } }),
  Decoration.line({ class: 'cm-md-h4', attributes: { role: 'heading', 'aria-level': '4' } }),
  Decoration.line({ class: 'cm-md-h5', attributes: { role: 'heading', 'aria-level': '5' } }),
  Decoration.line({ class: 'cm-md-h6', attributes: { role: 'heading', 'aria-level': '6' } }),
];

function isSafeLinkHref(raw) {
  const href = String(raw || '').trim();
  if (!href || href.length > 4096 || /[\x00-\x1f\x7f]/.test(href)) return '';
  if (href.startsWith('#') || /^https?:\/\//i.test(href)) return href;
  // Relative local link: disallow any explicit scheme or leading backslash/UNC
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || /^\\|^\/\//.test(href)) return '';
  return href;
}

function buildVisibleInlineDecorations(view) {
  const state = view.state;
  const cfg = state.field(liveConfigField);
  if (!cfg.enabled) return Decoration.none;

  const { blocks } = state.field(blockDescriptorsField);
  const decos = [];
  const doc = state.doc;
  const handledCodeBlocks = new Set();
  let needsHljs = false;

  // Map visible line ranges that belong to replaced block widgets (skip inline styling inside them when collapsed)
  const replacedRanges = [];
  const codeBlocks = [];
  for (const b of blocks) {
    if (b.type === 'code') codeBlocks.push(b);
    else if (!selectionTouches(state.selection, b.from, b.to)) replacedRanges.push(b);
    else if (b.type === 'mermaid') codeBlocks.push(b);
  }
  const inReplaced = pos => {
    let lo = 0, hi = replacedRanges.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const b = replacedRanges[mid];
      if (pos < b.from) hi = mid - 1;
      else if (pos > b.to) lo = mid + 1;
      else return true;
    }
    return false;
  };
  const findCodeBlockAt = pos => {
    let lo = 0, hi = codeBlocks.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const b = codeBlocks[mid];
      if (pos < b.from) hi = mid - 1;
      else if (pos > b.to) lo = mid + 1;
      else return b;
    }
    return null;
  };

  for (const { from: vFrom, to: vTo } of view.visibleRanges) {
    const startLine = doc.lineAt(vFrom).number;
    const endLine = doc.lineAt(vTo).number;

    for (let ln = startLine; ln <= endLine; ln++) {
      const line = doc.line(ln);
      if (inReplaced(line.from)) continue;
      const activeLine = selectionTouchesLine(state, line.from, line.to);

      // 1. Inside fenced code block
      const cb = findCodeBlockAt(line.from);
      if (cb) {
        if (ln === cb.openLineNo) {
          decos.push(codeOpenLineDeco.range(line.from));
          if (!activeLine) decos.push(mutedMark.range(line.from, line.to));
          decos.push(
            Decoration.widget({
              widget: new CodeFenceHeaderWidget(cb.lang, cb.bodyFrom, cb.bodyTo),
              side: 1,
            }).range(line.to)
          );
        } else if (ln === cb.closeLineNo) {
          decos.push(codeCloseLineDeco.range(line.from));
          if (!activeLine) decos.push(mutedMark.range(line.from, line.to));
        } else {
          decos.push(codeLineDeco.range(line.from));
        }
        if (!handledCodeBlocks.has(cb) && cb.lang && cb.bodyTo > cb.bodyFrom) {
          handledCodeBlocks.add(cb);
          if (!window.hljs) {
            needsHljs = true;
          } else {
            const codeText = doc.sliceString(cb.bodyFrom, cb.bodyTo);
            const spans = highlightSpans(codeText, cb.lang);
            if (spans) {
              for (const s of spans) {
                const absFrom = cb.bodyFrom + s.from;
                const absTo = cb.bodyFrom + s.to;
                if (absTo <= vFrom || absFrom >= vTo) continue;
                // Clip span per line because Decoration.mark shouldn't cross unnecessary hidden ranges
                const a = Math.max(absFrom, cb.bodyFrom);
                const b = Math.min(absTo, cb.bodyTo);
                if (b > a) {
                  decos.push(Decoration.mark({ class: s.cls }).range(a, b));
                }
              }
            }
          }
        }
        continue;
      }

      const text = line.text;

      // 2. [TOC] standalone line (reads cached StateField, zero per-keystroke/per-scroll reparsing)
      if (/^ {0,3}\[TOC\][ \t]*$/i.test(text) && !activeLine) {
        const items = state.field(tocHeadingsField);
        decos.push(
          Decoration.replace({ widget: new TocWidget(items, line.from) }).range(line.from, line.to)
        );
        continue;
      }

      // 3. Horizontal rule
      if (/^ {0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/.test(text) && !activeLine) {
        decos.push(Decoration.replace({ widget: new HrWidget() }).range(line.from, line.to));
        continue;
      }

      // 4. ATX Headings (# .. ######)
      const hMatch = text.match(/^( {0,3})(#{1,6})([ \t]+)(.*)$/);
      if (hMatch) {
        const level = hMatch[2].length;
        decos.push(headingLineDecos[level].range(line.from));
        const markerEnd = line.from + hMatch[1].length + hMatch[2].length + hMatch[3].length;
        if (!activeLine) {
          decos.push(hideDeco.range(line.from, markerEnd));
        } else {
          decos.push(mutedMark.range(line.from, markerEnd));
        }
      }

      // 5. Blockquotes (> ) with smooth first/middle/last block breathing room
      const qMatch = text.match(/^( {0,3}>[ \t]?)/);
      if (qMatch) {
        const prevIsQuote = ln > 1 && /^ {0,3}>/.test(doc.line(ln - 1).text);
        const nextIsQuote = ln < doc.lines && /^ {0,3}>/.test(doc.line(ln + 1).text);
        const qDeco = !prevIsQuote && !nextIsQuote
          ? quoteSingleDeco
          : !prevIsQuote
            ? quoteFirstDeco
            : !nextIsQuote
              ? quoteLastDeco
              : quoteLineDeco;
        decos.push(qDeco.range(line.from));
        if (!activeLine) decos.push(hideDeco.range(line.from, line.from + qMatch[1].length));
        else decos.push(mutedMark.range(line.from, line.from + qMatch[1].length));
      }

      // 6. Task list (- [ ] / - [x]) or Bullet list (- / * / +)
      const taskMatch = text.match(/^([ \t]*)(?:[-*+])[ \t]+(\[[ xX]\])([ \t]+)/);
      if (taskMatch) {
        const prefixStart = line.from + taskMatch[1].length;
        const boxPos = text.indexOf(taskMatch[2], taskMatch[1].length);
        const absBoxPos = line.from + boxPos;
        const checked = taskMatch[2][1].toLowerCase() === 'x';
        if (!activeLine) {
          decos.push(
            Decoration.replace({ widget: new CheckboxWidget(checked, absBoxPos) }).range(
              prefixStart,
              absBoxPos + 3
            )
          );
          if (checked) {
            const restStart = absBoxPos + 3 + taskMatch[3].length;
            if (restStart < line.to) decos.push(Decoration.mark({ class: 'cm-md-task-done' }).range(restStart, line.to));
          }
        } else {
          decos.push(mutedMark.range(prefixStart, absBoxPos + 3));
        }
      } else {
        const bulletMatch = text.match(/^([ \t]*)([-*+])([ \t]+)/);
        if (bulletMatch && !/^ {0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,})$/.test(text)) {
          const bStart = line.from + bulletMatch[1].length;
          const bEnd = bStart + bulletMatch[2].length + bulletMatch[3].length;
          if (!activeLine) decos.push(Decoration.replace({ widget: new BulletWidget() }).range(bStart, bEnd));
          else decos.push(mutedMark.range(bStart, bEnd));
        }
      }

      // 7. Inline math ($...$) on this line (avoiding code spans and $$)
      if (text.includes('$') && !text.includes('$$')) {
        const inlineMathRe = /(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$/g;
        let m;
        while ((m = inlineMathRe.exec(text)) !== null) {
          const mFrom = line.from + m.index;
          const mTo = mFrom + m[0].length;
          // Skip if inside inline code backticks on same line
          const before = text.slice(0, m.index);
          if ((before.match(/`/g) || []).length % 2 === 1) continue;
          if (!selectionTouches(state.selection, mFrom, mTo)) {
            decos.push(Decoration.replace({ widget: new MathWidget(m[1], mFrom, false) }).range(mFrom, mTo));
          }
        }
      }
    }

    // 8. Lezer Markdown inline syntax tree pass strictly over visible range!
    syntaxTree(state).iterate({
      from: vFrom,
      to: vTo,
      enter(node) {
        if (inReplaced(node.from) || findCodeBlockAt(node.from)) return false;
        const name = node.name;
        const from = node.from;
        const to = node.to;
        const touched = selectionTouches(state.selection, from, to);

        if (name === 'Escape') {
          if (to - from === 2 && doc.sliceString(from, from + 1) === '\\') {
            const line = doc.lineAt(from);
            const active = selectionTouchesLine(state, line.from, line.to);
            decos.push((active ? mutedMark : hideDeco).range(from, from + 1));
          }
          return false;
        }
        if (name === 'StrongEmphasis') {
          decos.push(strongMark.range(from, to));
          const marks = node.node.getChildren('EmphasisMark');
          for (const mk of marks) {
            decos.push((touched ? mutedMark : hideDeco).range(mk.from, mk.to));
          }
          return;
        }
        if (name === 'Emphasis') {
          decos.push(emMark.range(from, to));
          const marks = node.node.getChildren('EmphasisMark');
          for (const mk of marks) {
            decos.push((touched ? mutedMark : hideDeco).range(mk.from, mk.to));
          }
          return;
        }
        if (name === 'Strikethrough') {
          decos.push(strikeMark.range(from, to));
          const marks = node.node.getChildren('StrikethroughMark');
          for (const mk of marks) {
            decos.push((touched ? mutedMark : hideDeco).range(mk.from, mk.to));
          }
          return;
        }
        if (name === 'InlineCode') {
          decos.push(inlineCodeMark.range(from, to));
          const marks = node.node.getChildren('CodeMark');
          for (const mk of marks) {
            decos.push((touched ? mutedMark : hideDeco).range(mk.from, mk.to));
          }
          return false;
        }
        if (name === 'Image') {
          if (!touched) {
            const raw = doc.sliceString(from, to);
            const m = raw.match(/^!\[([^\]]*)\]\((?:<([^>\r\n]+)>|([^)\s]+))(?:\s+["'][^"']*["'])?\)$/);
            if (m) {
              decos.push(
                Decoration.replace({ widget: new ImageWidget(m[1], m[2] || m[3], from, cfg.imageBase) }).range(from, to)
              );
              return false;
            }
          }
          return;
        }
        if (name === 'Link') {
          const urlNode = node.node.getChild('URL');
          const href = urlNode ? doc.sliceString(urlNode.from, urlNode.to).trim() : '';
          const safeHref = isSafeLinkHref(href);
          if (!touched && urlNode) {
            const raw = doc.sliceString(from, to);
            const closeBracket = raw.indexOf('](');
            if (closeBracket > 0 && raw.startsWith('[') && raw.endsWith(')')) {
              decos.push(hideDeco.range(from, from + 1));
              decos.push(
                Decoration.mark({
                  class: 'cm-md-link',
                  attributes: safeHref ? { 'data-mddoc-href': safeHref } : {},
                }).range(from + 1, from + closeBracket)
              );
              decos.push(hideDeco.range(from + closeBracket, to));
              return false;
            }
          } else if (safeHref) {
            decos.push(
              Decoration.mark({
                class: 'cm-md-link cm-md-link-editing',
                attributes: { 'data-mddoc-href': safeHref },
              }).range(from, to)
            );
          }
        }
      },
    });
  }

  if (needsHljs) {
    ensureHljsLoaded(cfg.dark)
      .then(() => {
        if (view.dom?.isConnected) {
          view.dispatch({ effects: liveAssetReadyEffect.of('hljs') });
        }
      })
      .catch(() => {});
  }

  decos.sort((a, b) => a.from - b.from || a.startSide - b.startSide);
  return Decoration.set(decos, true);
}

const inlineLivePreviewPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = buildVisibleInlineDecorations(view);
    }
    update(update) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        update.transactions.some(tr =>
          tr.effects.some(e => e.is(liveConfigEffect) || e.is(liveAssetReadyEffect) || e.is(setTocHeadingsEffect))
        )
      ) {
        this.decorations = buildVisibleInlineDecorations(update.view);
      }
    }
  },
  { decorations: v => v.decorations }
);

// Keep Ctrl+Click on a Live Preview link from moving the caret and tearing down
// the link span between mousedown and click so preload's trusted click handler fires.
const ctrlClickLinkPreserver = EditorView.domEventHandlers({
  mousedown(event) {
    if (event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && event.button === 0) {
      const target = event.target;
      if (target?.closest?.('[data-mddoc-href], a[href]')) {
        event.preventDefault();
        return true;
      }
    }
    return false;
  },
});

export const livePreviewExtension = [
  liveConfigField,
  blockDescriptorsField,
  tocHeadingsField,
  blockWidgetsField,
  inlineLivePreviewPlugin,
  ctrlClickLinkPreserver,
];
