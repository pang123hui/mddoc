'use strict';

// On-demand offline highlight.js loader & theme stylesheet switcher.
const HLJS_SCRIPT_ID = 'mddoc-hljs-script';
const HLJS_CSS_ID = 'mddoc-hljs-css';
const resolveAsset = rel => (typeof window !== 'undefined' && window.location ? new URL(rel, window.location.href).href : 'mddoc://app/' + rel);
const HLJS_JS_URL = resolveAsset('vendor/hljs/highlight.min.js');
const HLJS_LIGHT_CSS = resolveAsset('vendor/hljs/github.min.css');
const HLJS_DARK_CSS = resolveAsset('vendor/hljs/github-dark.min.css');

let loadPromise = null;

export function syncHljsTheme(dark) {
  const href = dark ? HLJS_DARK_CSS : HLJS_LIGHT_CSS;
  let link = document.getElementById(HLJS_CSS_ID);
  if (!link) {
    link = document.createElement('link');
    link.id = HLJS_CSS_ID;
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
  } else if (link.getAttribute('href') !== href) {
    link.setAttribute('href', href);
  }
}

export function ensureHljsLoaded(dark = false) {
  syncHljsTheme(dark);
  if (typeof window !== 'undefined' && window.hljs) {
    return Promise.resolve(window.hljs);
  }
  if (loadPromise) return loadPromise;
  loadPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(HLJS_SCRIPT_ID);
    if (existing && window.hljs) {
      resolve(window.hljs);
      return;
    }
    const script = document.createElement('script');
    script.id = HLJS_SCRIPT_ID;
    script.src = HLJS_JS_URL;
    script.onload = () => {
      if (window.hljs) resolve(window.hljs);
      else {
        loadPromise = null;
        script.remove();
        reject(new Error('highlight.js 加载失败。'));
      }
    };
    script.onerror = () => {
      loadPromise = null;
      script.remove();
      reject(new Error('无法加载离线语法高亮引擎。'));
    };
    document.head.appendChild(script);
  });
  return loadPromise;
}

const MAX_HIGHLIGHT_CACHE = 256;
const highlightCache = new Map();

// Tokenize a code snippet with highlight.js into flat { from, to, cls } spans
// relative to the snippet's UTF-16 offsets, without touching the live DOM.
export function highlightSpans(code, lang) {
  const hljs = typeof window !== 'undefined' ? window.hljs : null;
  if (!hljs || !code || code.length > 65536) return null;
  const normalizedLang = normalizeLanguage(lang);
  const key = normalizedLang + '\0' + code;
  const cached = highlightCache.get(key);
  if (cached !== undefined) {
    highlightCache.delete(key);
    highlightCache.set(key, cached);
    return cached;
  }
  let html = '';
  try {
    if (normalizedLang && hljs.getLanguage(normalizedLang)) {
      html = hljs.highlight(code, { language: normalizedLang, ignoreIllegals: true }).value;
    } else {
      return [];
    }
  } catch {
    return [];
  }
  const spans = parseHljsHtml(html, code.length);
  highlightCache.set(key, spans);
  while (highlightCache.size > MAX_HIGHLIGHT_CACHE) {
    highlightCache.delete(highlightCache.keys().next().value);
  }
  return spans;
}

export function normalizeLanguage(raw) {
  const lang = String(raw || '').trim().toLowerCase().split(/\s+/)[0] || '';
  const aliases = {
    'c++': 'cpp',
    'c#': 'csharp',
    sh: 'bash',
    shell: 'bash',
    zsh: 'bash',
    js: 'javascript',
    ts: 'typescript',
    py: 'python',
    yml: 'yaml',
    md: 'markdown',
    ps1: 'powershell',
  };
  return aliases[lang] || lang;
}

function decodeEntity(entity) {
  switch (entity) {
    case '&lt;': return '<';
    case '&gt;': return '>';
    case '&amp;': return '&';
    case '&quot;': return '"';
    case '&#x27;':
    case '&#39;': return "'";
    case '&#x60;': return '`';
    default: {
      if (entity.startsWith('&#x')) {
        const n = parseInt(entity.slice(3, -1), 16);
        return Number.isFinite(n) ? String.fromCodePoint(n) : entity;
      }
      if (entity.startsWith('&#')) {
        const n = parseInt(entity.slice(2, -1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : entity;
      }
      return entity;
    }
  }
}

function parseHljsHtml(html, maxLen) {
  const spans = [];
  const stack = [];
  let pos = 0;
  let i = 0;
  const n = html.length;
  while (i < n && pos <= maxLen) {
    const ch = html.charCodeAt(i);
    if (ch === 60) { // '<'
      const close = html.indexOf('>', i + 1);
      if (close < 0) break;
      const tag = html.slice(i + 1, close);
      if (tag.startsWith('/span')) {
        const entry = stack.pop();
        if (entry && pos > entry.start && entry.cls) {
          spans.push({ from: entry.start, to: Math.min(pos, maxLen), cls: entry.cls });
        }
      } else if (tag.startsWith('span')) {
        const m = tag.match(/class="([^"]+)"/);
        stack.push({ start: pos, cls: m ? m[1] : '' });
      }
      i = close + 1;
    } else if (ch === 38) { // '&'
      const semi = html.indexOf(';', i + 1);
      if (semi > i && semi - i <= 10) {
        const decoded = decodeEntity(html.slice(i, semi + 1));
        pos += decoded.length;
        i = semi + 1;
      } else {
        pos += 1;
        i += 1;
      }
    } else {
      let next = i + 1;
      while (next < n && html.charCodeAt(next) !== 60 && html.charCodeAt(next) !== 38) next++;
      pos += next - i;
      i = next;
    }
  }
  spans.sort((a, b) => a.from - b.from || b.to - a.to);
  return spans;
}
