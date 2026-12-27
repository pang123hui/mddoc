/* Renders sanitized Markdown export HTML and inlines required styles, fonts, and local images. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MdDocExport = factory();
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';

  const CONCURRENCY = 6;
  const EXPORT_BASE_CSS =
    '\nhtml,body{margin:0;background:white;color:#222}' +
    'article.vditor-reset{box-sizing:border-box;max-width:980px;margin:auto;padding:35px 48px;' +
    'font:15px/1.8 "Segoe UI","Microsoft YaHei",sans-serif}' +
    'img,svg{max-width:100%;height:auto}pre,blockquote,tr,img,svg{break-inside:avoid}' +
    'h1,h2,h3{break-after:avoid}a{color:#3e6452}pre{white-space:pre-wrap;overflow-wrap:anywhere}' +
    '@page{size:A4;margin:15mm}@media print{article.vditor-reset{padding:0;max-width:none}}';

  async function mapConcurrent(items, limit, fn) {
    if (!items.length) return [];
    const results = new Array(items.length);
    let next = 0;
    const workers = Math.min(Math.max(1, Math.trunc(limit) || 1), items.length);
    await Promise.all(
      Array.from({ length: workers }, async () => {
        while (next < items.length) {
          const i = next++;
          results[i] = await fn(items[i], i);
        }
      })
    );
    return results;
  }

  function create(deps = {}) {
    const {
      cdn = 'mddoc://app/vendor/vditor',
      getDocumentState,
      getCurrentText,
      isRaw = state => ['txt', 'c', 'h', 'json'].includes(state?.kind),
      fetch: fetchImpl = (...args) => globalThis.fetch(...args),
      FileReader: FileReaderImpl = globalThis.FileReader,
      URL: UrlClass = globalThis.URL,
      document: doc = globalThis.document,
      querySelector = selector => doc.querySelector(selector),
      Vditor: vditorImpl = () => globalThis.Vditor,
      MdDocTables: tablesImpl = () => globalThis.MdDocTables,
      MdDocCalloutRender: calloutRenderImpl = () => globalThis.MdDocCalloutRender,
      DOMPurify: purifyImpl = () => globalThis.DOMPurify,
      setTimeout: waitTimeout = (fn, ms) => globalThis.setTimeout(fn, ms),
    } = deps;

    let exportCSS = null;
    let exportMathCSS = null;

    async function defaultDataUrl(url) {
      const response = await fetchImpl(url);
      if (!response.ok) throw Error('图片或字体无法读取');
      const blob = await response.blob();
      return new Promise((res, rej) => {
        const reader = new FileReaderImpl();
        reader.onload = () => res(reader.result);
        reader.onerror = rej;
        reader.readAsDataURL(blob);
      });
    }

    const resolveDataUrl = deps.dataUrl || defaultDataUrl;

    async function inlineCssUrls(relative, required = false) {
      const url = cdn + '/' + relative;
      const response = await fetchImpl(url);
      if (!response.ok) {
        if (required) throw Error('数学公式导出样式无法读取，请检查应用文件是否完整。');
        return '';
      }
      let part = await response.text();
      const tokens = new Map();
      const hrefs = new Set();
      for (const match of part.matchAll(/url\((['"]?)([^)'"\s]+)\1\)/g)) {
        if (/^data:/i.test(match[2]) || tokens.has(match[0])) continue;
        try {
          const href = new UrlClass(match[2], url).href;
          tokens.set(match[0], href);
          hrefs.add(href);
        } catch {
          tokens.set(match[0], null);
        }
      }
      const resolved = new Map();
      await mapConcurrent([...hrefs], CONCURRENCY, async href => {
        try {
          resolved.set(href, `url("${await resolveDataUrl(href)}")`);
        } catch {
          resolved.set(href, 'url("")');
        }
      });
      for (const [token, href] of tokens) {
        part = part.split(token).join(href ? resolved.get(href) : 'url("")');
      }
      return part;
    }

    async function cssForExport(includeMath = false) {
      const needMath = includeMath === true;
      if (!exportCSS) {
        exportCSS = (async () => {
          try {
            const parts = await Promise.all(
              ['dist/index.css', 'dist/css/content-theme/light.css', 'dist/js/highlight.js/styles/github.min.css'].map(
                relative => inlineCssUrls(relative)
              )
            );
            const [tableStyle, calloutStyle] = await Promise.all([
              fetchImpl('mddoc://app/table.css'),
              fetchImpl('mddoc://app/callout.css'),
            ]);
            if (!tableStyle.ok) throw Error('表格导出样式无法读取');
            if (!calloutStyle.ok) throw Error('提示块导出样式无法读取，请检查应用文件是否完整。');
            const [tableCss, calloutCss] = await Promise.all([tableStyle.text(), calloutStyle.text()]);
            return parts.join('') + tableCss + calloutCss + EXPORT_BASE_CSS;
          } catch (error) {
            exportCSS = null;
            throw error;
          }
        })();
      }
      const base = await exportCSS;
      if (!needMath) return base;
      if (!exportMathCSS) {
        exportMathCSS = (async () => {
          try {
            return await inlineCssUrls('dist/js/katex/katex.min.css', true);
          } catch (error) {
            exportMathCSS = null;
            throw error;
          }
        })();
      }
      return (await exportMathCSS) + base;
    }

    const resolveCssForExport = deps.cssForExport || cssForExport;
    const invokeCssForExport = deps.invokeCssForExport || resolveCssForExport;
    const delay = ms => new Promise(resolve => waitTimeout(resolve, ms));

    async function prepareExport() {
      const state = getDocumentState();
      if (isRaw(state)) throw Error('原文文档不支持 Markdown 导出。');
      const stage = querySelector('#export-stage');
      stage.replaceChildren();
      try {
        const callouts = calloutRenderImpl().prepare(getCurrentText());
        await vditorImpl().preview(stage, callouts.markdown, {
          transform: callouts.transform,
          cdn,
          mode: 'light',
          theme: { current: 'light', path: cdn + '/dist/css/content-theme' },
          markdown: { toc: true, sanitize: true, linkBase: state.imageBase },
          math: { engine: 'KaTeX', inlineDigit: true },
          hljs: { style: 'github', lineNumber: false },
          after() {},
        });

        const extraDiagrams = stage.querySelectorAll(
          '.language-flowchart,.language-echarts,.language-graphviz,.language-mindmap,.language-markmap,.language-plantuml,.language-abc,.language-wavedrom,.language-smiles'
        );
        if (extraDiagrams.length) {
          await delay(800);
        } else {
          const mathNodes = [...stage.querySelectorAll('.language-math')];
          const codeNodes = [...stage.querySelectorAll('pre > code[class*="language-"]')].filter(
            n =>
              !n.classList.contains('language-mermaid') &&
              !n.classList.contains('language-math') &&
              !n.classList.contains('language-markmap')
          );
          for (let i = 0; i < 16; i++) {
            const pendingMath = mathNodes.some(
              n => !n.classList.contains('vditor-reset--error') && !n.querySelector('.katex,.katex-error')
            );
            const pendingCode = codeNodes.some(n => !n.classList.contains('hljs'));
            if (!pendingMath && !pendingCode) break;
            await delay(50);
          }
        }

        for (let i = 0; i < 30; i++) {
          const pending = [...stage.querySelectorAll('.language-mermaid')].some(
            n => !n.querySelector('svg') && !n.dataset.processed
          );
          if (!pending) break;
          await delay(150);
        }

        const pendingImages = [];
        const imageHrefs = new Set();
        for (const img of [...stage.querySelectorAll('img')]) {
          try {
            const src = img.getAttribute('src');
            if (src && /^data:/i.test(src)) continue;
            const url = new UrlClass(src, state.imageBase);
            if (url.protocol !== 'mddoc:') throw Error('远程图片已阻止');
            pendingImages.push({ img, href: url.href });
            imageHrefs.add(url.href);
          } catch {
            const label = doc.createElement('span');
            label.textContent = '[图片不可用：' + (img.alt || '') + ']';
            img.replaceWith(label);
          }
        }
        const resolvedImages = new Map();
        await mapConcurrent([...imageHrefs], CONCURRENCY, async href => {
          try {
            resolvedImages.set(href, await resolveDataUrl(href));
          } catch {
            resolvedImages.set(href, null);
          }
        });
        for (const item of pendingImages) {
          const data = resolvedImages.get(item.href);
          if (data) {
            item.img.src = data;
          } else {
            const label = doc.createElement('span');
            label.textContent = '[图片不可用：' + (item.img.alt || '') + ']';
            item.img.replaceWith(label);
          }
        }

        const purify = purifyImpl();
        for (const svg of [...stage.querySelectorAll('svg')]) {
          const clean = purify.sanitize(svg.outerHTML, {
            USE_PROFILES: { svg: true, svgFilters: true },
            ADD_TAGS: ['style'],
          });
          const im = doc.createElement('img');
          im.alt = 'Mermaid 图表';
          im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(clean);
          const width = svg.viewBox?.baseVal?.width;
          if (width) im.style.width = width + 'px';
          svg.replaceWith(im);
        }

        for (const input of [...stage.querySelectorAll('input[type=checkbox]')]) {
          input.replaceWith(doc.createTextNode(input.checked ? '☑ ' : '☐ '));
        }

        tablesImpl().apply(stage);
        const html = purify.sanitize(stage.innerHTML, {
          FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'audio', 'video', 'style'],
          FORBID_ATTR: ['srcset'],
          ADD_ATTR: ['target'],
        });
        let headingTitle = '';
        const firstH1 = stage.querySelectorAll?.('h1')?.[0];
        if (firstH1) {
          if (typeof firstH1.cloneNode === 'function') {
            const clone = firstH1.cloneNode(true);
            clone.querySelectorAll?.('.katex-mathml,script,style')?.forEach?.(n => n.remove());
            headingTitle = (clone.textContent || '').trim();
          } else {
            headingTitle = (firstH1.textContent || '').trim();
          }
        }
        const docStem = state?.name ? state.name.replace(/\.[^.]+$/, '') : '';
        const exportTitle = headingTitle || docStem || 'MdDoc export';
        return {
          html,
          css: await invokeCssForExport(stage.querySelectorAll('.katex,.language-math').length > 0),
          title: exportTitle,
        };
      } finally {
        stage.replaceChildren();
      }
    }

    return { dataUrl: resolveDataUrl, cssForExport: resolveCssForExport, prepareExport };
  }

  return { mapConcurrent, create };
});
