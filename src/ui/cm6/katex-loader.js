'use strict';

// On-demand offline KaTeX loader & bounded render cache.
const KATEX_SCRIPT_ID = 'mddoc-katex-script';
const KATEX_CSS_ID = 'mddoc-katex-css';
const KATEX_JS_URL = typeof window !== 'undefined' && window.location ? new URL('vendor/katex/katex.min.js', window.location.href).href : 'mddoc://app/vendor/katex/katex.min.js';
const KATEX_CSS_URL = typeof window !== 'undefined' && window.location ? new URL('vendor/katex/katex.min.css', window.location.href).href : 'mddoc://app/vendor/katex/katex.min.css';
const MAX_CACHE = 256;

let loadPromise = null;
const mathCache = new Map();

export function ensureKatexLoaded() {
  if (typeof window !== 'undefined' && window.katex) {
    ensureKatexCss();
    return Promise.resolve(window.katex);
  }
  if (loadPromise) return loadPromise;
  ensureKatexCss();
  loadPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(KATEX_SCRIPT_ID);
    if (existing && window.katex) {
      resolve(window.katex);
      return;
    }
    const script = document.createElement('script');
    script.id = KATEX_SCRIPT_ID;
    script.src = KATEX_JS_URL;
    script.onload = () => {
      if (window.katex) resolve(window.katex);
      else {
        loadPromise = null;
        script.remove();
        reject(new Error('KaTeX 脚本加载后未导出全局对象。'));
      }
    };
    script.onerror = () => {
      loadPromise = null;
      script.remove();
      reject(new Error('无法加载离线 KaTeX 引擎。'));
    };
    document.head.appendChild(script);
  });
  return loadPromise;
}

function ensureKatexCss() {
  if (document.getElementById(KATEX_CSS_ID)) return;
  const link = document.createElement('link');
  link.id = KATEX_CSS_ID;
  link.rel = 'stylesheet';
  link.href = KATEX_CSS_URL;
  document.head.appendChild(link);
}

export function getCachedKatexHtml(tex, displayMode) {
  const key = (displayMode ? 'D' : 'I') + '\0' + tex;
  const hit = mathCache.get(key);
  if (hit !== undefined) {
    mathCache.delete(key);
    mathCache.set(key, hit);
  }
  return hit;
}

export async function renderKatexHtml(tex, displayMode = false) {
  const source = String(tex || '');
  const key = (displayMode ? 'D' : 'I') + '\0' + source;
  const hit = getCachedKatexHtml(source, displayMode);
  if (hit !== undefined) return hit;
  const katex = await ensureKatexLoaded();
  const raw = katex.renderToString(source, {
    displayMode: !!displayMode,
    throwOnError: false,
    trust: false,
    strict: 'ignore',
    maxSize: 20,
    maxExpand: 1000,
  });
  const purify = window.DOMPurify;
  const clean = purify
    ? String(purify.sanitize(raw, {
        FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'style'],
        FORBID_ATTR: ['srcset'],
      }) || '')
    : '';
  if (mathCache.has(key)) mathCache.delete(key);
  mathCache.set(key, clean);
  while (mathCache.size > MAX_CACHE) {
    mathCache.delete(mathCache.keys().next().value);
  }
  return clean;
}
