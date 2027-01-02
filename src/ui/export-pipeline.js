/* Renders sanitized Markdown export HTML using markdown-it, KaTeX, Mermaid, and highlight.js (Vditor-free). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MdDocExport = factory();
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';

  const CONCURRENCY = 6;
  const VALID_DOC_BASE_RE = /^(?:mddoc:\/\/doc|http:\/\/mddoc-doc\.localhost)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/;
  const VALID_IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;
  const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpe?g|gif|webp|bmp|avif);base64,/i;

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

  // Strict per-document local image validation (identical capability boundary to Live Preview).
  // Blocks mddoc://app/*, cross-tab mddoc://doc/<other-uuid>/*, remote URLs, traversal, and SVG/non-raster paths.
  function resolveExportImageUrl(rawSrc, imageBase, UrlClass = globalThis.URL) {
    const cleaned = String(rawSrc || '').trim().replace(/^<|>$/g, '');
    if (!cleaned) return { ok: false, reason: 'empty' };
    if (SAFE_DATA_IMAGE_RE.test(cleaned)) return { ok: true, data: true, href: cleaned };
    if (!VALID_DOC_BASE_RE.test(imageBase || '')) return { ok: false, reason: 'no-base' };
    const isTauriDoc = imageBase.startsWith('http://mddoc-doc.localhost/');
    if (/^mddoc:/i.test(cleaned)) {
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
      const base = new UrlClass(imageBase);
      const url = new UrlClass(cleaned, base);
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
      if (!VALID_IMAGE_EXT_RE.test(relative)) return { ok: false, reason: 'extension' };
      return { ok: true, data: false, href: url.href };
    } catch {
      return { ok: false, reason: 'malformed' };
    }
  }

  // Extract display ($$...$$) and inline ($...$) math outside fenced, indented, and inline code
  // into unique placeholders so markdown-it never mangles TeX underscores/backslashes.
  function extractMathPlaceholders(markdown, tokenPrefix) {
    const items = [];
    const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let fence = null;
    let prevBlank = true;
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const stripped = line.replace(/^(?:[ \t]*>[ \t]?)+/, '');
      if (fence) {
        out.push(line);
        const close = stripped.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
        if (close && close[1][0] === fence.ch && close[1].length >= fence.len) fence = null;
        prevBlank = /^[ \t]*$/.test(stripped);
        i++;
        continue;
      }
      const openFence = stripped.match(/^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/);
      if (openFence && !(openFence[1][0] === '`' && openFence[2].includes('`'))) {
        fence = { ch: openFence[1][0], len: openFence[1].length };
        out.push(line);
        prevBlank = false;
        i++;
        continue;
      }
      // Skip 4-space / tab indented code blocks after a blank line
      if (prevBlank && /^(?: {4}|\t)/.test(stripped) && stripped.trim() !== '') {
        out.push(line);
        i++;
        continue;
      }
      if (/^ {0,3}\$\$[ \t]*$/.test(line)) {
        let j = i + 1;
        while (j < lines.length && !/^ {0,3}\$\$[ \t]*$/.test(lines[j])) j++;
        if (j < lines.length) {
          const idx = items.length;
          items.push({ display: true, tex: lines.slice(i + 1, j).join('\n').trim() });
          out.push(`\n${tokenPrefix}BLOCK${idx}END\n`);
          prevBlank = true;
          i = j + 1;
          continue;
        }
      }
      const singleBlock = line.match(/^ {0,3}\$\$(.+?)\$\$[ \t]*$/);
      if (singleBlock && singleBlock[1].trim()) {
        const idx = items.length;
        items.push({ display: true, tex: singleBlock[1].trim() });
        out.push(`\n${tokenPrefix}BLOCK${idx}END\n`);
        prevBlank = true;
        i++;
        continue;
      }
      if (line.includes('$')) {
        let replaced = '';
        let pos = 0;
        let inCode = false;
        let tickLen = 0;
        while (pos < line.length) {
          if (line[pos] === '`') {
            let run = pos;
            while (run < line.length && line[run] === '`') run++;
            const len = run - pos;
            if (!inCode) { inCode = true; tickLen = len; }
            else if (len === tickLen) { inCode = false; tickLen = 0; }
            replaced += line.slice(pos, run);
            pos = run;
            continue;
          }
          if (!inCode && line[pos] === '$' && line[pos + 1] !== '$' && (pos === 0 || line[pos - 1] !== '\\')) {
            const rest = line.slice(pos + 1);
            const m = rest.match(/^(?!\s)([^$\n]+?)(?<!\s)\$/);
            if (m) {
              const idx = items.length;
              items.push({ display: false, tex: m[1] });
              replaced += `${tokenPrefix}INLINE${idx}END`;
              pos += 1 + m[0].length;
              continue;
            }
          }
          replaced += line[pos];
          pos++;
        }
        out.push(replaced);
      } else {
        out.push(line);
      }
      prevBlank = /^[ \t]*$/.test(stripped);
      i++;
    }
    return { text: out.join('\n'), items };
  }

  // Replace math placeholders ONLY inside DOM text nodes (never inside HTML attributes or code/pre),
  // eliminating any HTML attribute escape hazard.
  function hydrateMathInDom(container, doc, tokenPrefix, items, renderedMath) {
    if (!items.length || typeof doc.createTreeWalker !== 'function') return;
    const tokenRe = new RegExp(`${tokenPrefix}(BLOCK|INLINE)(\\d+)END`, 'g');
    // 1. Replace standalone block paragraphs `<p>TOKEN_BLOCK_N_END</p>` cleanly.
    for (const p of [...container.querySelectorAll('p')]) {
      const m = (p.textContent || '').trim().match(new RegExp(`^${tokenPrefix}BLOCK(\\d+)END$`));
      if (m) {
        const idx = Number(m[1]);
        const div = doc.createElement('div');
        div.className = 'mddoc-export-math-block';
        div.innerHTML = renderedMath[idx] || '';
        p.replaceWith(div);
      }
    }
    // 2. Replace inline/remaining tokens only within text nodes outside code/pre/script/style.
    const textNodes = [];
    const walker = doc.createTreeWalker(container, 4 /* NodeFilter.SHOW_TEXT */);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.includes(tokenPrefix)) continue;
      if (node.parentElement?.closest?.('code,pre,script,style')) continue;
      textNodes.push(node);
    }
    for (const tn of textNodes) {
      const raw = tn.nodeValue;
      const frag = doc.createDocumentFragment();
      let last = 0;
      tokenRe.lastIndex = 0;
      let match;
      while ((match = tokenRe.exec(raw)) !== null) {
        if (match.index > last) frag.append(doc.createTextNode(raw.slice(last, match.index)));
        const kind = match[1];
        const idx = Number(match[2]);
        const holder = doc.createElement(kind === 'BLOCK' ? 'div' : 'span');
        if (kind === 'BLOCK') holder.className = 'mddoc-export-math-block';
        holder.innerHTML = renderedMath[idx] || '';
        frag.append(holder);
        last = match.index + match[0].length;
      }
      if (last < raw.length) frag.append(doc.createTextNode(raw.slice(last)));
      tn.replaceWith(frag);
    }
  }

  function create(deps = {}) {
    const {
      cdn = 'mddoc://app/vendor',
      getDocumentState,
      getCurrentText,
      isRaw = state => ['txt', 'c', 'h', 'json'].includes(state?.kind),
      fetch: fetchImpl = (...args) => globalThis.fetch(...args),
      FileReader: FileReaderImpl = globalThis.FileReader,
      URL: UrlClass = globalThis.URL,
      document: doc = globalThis.document,
      querySelector = selector => doc.querySelector(selector),
      markdownit: mdImpl = () => globalThis.markdownit,
      MdDocCalloutMarkdown: calloutMdImpl = () => globalThis.MdDocCalloutMarkdown,
      MdDocTables: tablesImpl = () => globalThis.MdDocTables,
      MdDocCM6: cm6Impl = () => globalThis.MdDocCM6,
      DOMPurify: purifyImpl = () => globalThis.DOMPurify,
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

    async function inlineCssUrls(url, required = false) {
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
            const appBase = cdn.replace(/\/vendor\/?$/, '');
            const [contentStyle, hljsStyle, tableStyle, calloutStyle] = await Promise.all([
              fetchImpl(appBase + '/export-content.css'),
              fetchImpl(cdn + '/hljs/github.min.css'),
              fetchImpl(appBase + '/table.css'),
              fetchImpl(appBase + '/callout.css'),
            ]);
            if (!tableStyle.ok) throw Error('表格导出样式无法读取');
            if (!calloutStyle.ok) throw Error('提示块导出样式无法读取，请检查应用文件是否完整。');
            const [contentCss, hljsCss, tableCss, calloutCss] = await Promise.all([
              contentStyle.ok ? contentStyle.text() : '',
              hljsStyle.ok ? hljsStyle.text() : '',
              tableStyle.text(),
              calloutStyle.text(),
            ]);
            return contentCss + '\n' + hljsCss + '\n' + tableCss + '\n' + calloutCss + EXPORT_BASE_CSS;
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
            return await inlineCssUrls(cdn + '/katex/katex.min.css', true);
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

    async function prepareExport() {
      const state = getDocumentState();
      if (isRaw(state)) throw Error('原文文档不支持 Markdown 导出。');
      const liveStage = querySelector('#export-stage');
      if (liveStage?.replaceChildren) liveStage.replaceChildren();

      // Parse & mutate strictly inside a detached DOM (DOMParser inert document when available)
      // so unsanitized HTML/image URLs never enter the active application DOM.
      let workDoc = doc;
      let stage = liveStage;
      if (typeof globalThis.DOMParser === 'function' && liveStage?.nodeType === 1) {
        workDoc = new globalThis.DOMParser().parseFromString('<!doctype html><div id="work"></div>', 'text/html');
        stage = workDoc.getElementById('work');
      }

      try {
        const rawText = String(getCurrentText() || '').replace(/^\ufeff/, '');
        const tokenPrefix =
          'MDDOCMATH' +
          (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID().replaceAll('-', '') : String(Date.now()));
        const mathExtracted = extractMathPlaceholders(rawText, tokenPrefix);

        const MarkdownIt = mdImpl();
        const md = MarkdownIt({ html: false, linkify: false, typographer: false });
        // Whitelist strictly attribute-free <br> / <br/> / <br /> for table/body line breaks while keeping html: false.
        if (md?.inline?.ruler?.before) {
          md.inline.ruler.before('html_inline', 'mddoc_safe_br', (st, silent) => {
            if (st.src.charCodeAt(st.pos) !== 0x3c) return false;
            const m = /^<br\s*\/?>/i.exec(st.src.slice(st.pos));
            if (!m) return false;
            if (!silent) st.push('hardbreak', 'br', 0);
            st.pos += m[0].length;
            return true;
          });
        }
        const calloutMd = calloutMdImpl();
        if (calloutMd && typeof calloutMd.install === 'function') calloutMd.install(md);

        const renderedHtml = md.render(mathExtracted.text);
        stage.innerHTML = renderedHtml;

        const hasMath = mathExtracted.items.length > 0;
        const cm6 = cm6Impl();
        if (hasMath && cm6?.renderKatexHtml) {
          const renderedMath = await Promise.all(
            mathExtracted.items.map(item => cm6.renderKatexHtml(item.tex, item.display))
          );
          hydrateMathInDom(stage, workDoc, tokenPrefix, mathExtracted.items, renderedMath);
        }

        // Render [TOC] paragraphs into heading list (exclude headings inside blockquotes/callouts,
        // and strip hidden KaTeX MathML nodes when reading heading plain text so math never duplicates).
        const headingEls = [...stage.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(
          h => !h.closest('blockquote, .mddoc-callout')
        );
        headingEls.forEach((h, i) => {
          if (!h.id) h.id = 'mddoc-h-' + (i + 1);
        });
        const cleanHeadingLabel = h => {
          if (h.querySelector?.('.katex-mathml, script, style')) {
            const clone = h.cloneNode(true);
            for (const extra of clone.querySelectorAll('.katex-mathml, script, style')) extra.remove();
            return (clone.textContent || '').trim();
          }
          return (h.textContent || '').trim();
        };
        for (const p of [...stage.querySelectorAll('p')]) {
          if (/^\[TOC\]$/i.test((p.textContent || '').trim())) {
            const toc = workDoc.createElement('nav');
            toc.className = 'mddoc-export-toc';
            const ul = workDoc.createElement('ul');
            for (const h of headingEls) {
              const li = workDoc.createElement('li');
              const lvl = Number(h.tagName.slice(1)) || 1;
              li.style.paddingLeft = Math.max(0, lvl - 1) * 14 + 'px';
              const a = workDoc.createElement('a');
              a.href = '#' + h.id;
              a.textContent = cleanHeadingLabel(h);
              li.append(a);
              ul.append(li);
            }
            toc.append(ul);
            p.replaceWith(toc);
          }
        }

        // Convert GFM task list syntax [x] / [ ] strictly in unordered list items (ul > li)
        for (const li of [...stage.querySelectorAll('ul > li')]) {
          const target = li.firstElementChild?.tagName === 'P' ? li.firstElementChild : li;
          const first = target.firstChild;
          if (first && first.nodeType === 3) {
            const m = first.nodeValue.match(/^\[([ xX])\]\s+/);
            if (m) {
              li.classList.add('mddoc-task-item');
              first.nodeValue = (m[1].toLowerCase() === 'x' ? '☑ ' : '☐ ') + first.nodeValue.slice(m[0].length);
            }
          }
        }

        // Render Mermaid blocks (strict light theme, sanitized SVG -> trusted WeakSet <img>)
        const trustedMermaidImgs = new WeakSet();
        const mermaidCodes = [...stage.querySelectorAll('pre > code.language-mermaid')];
        if (mermaidCodes.length && cm6?.renderMermaidSvg) {
          const purify = purifyImpl();
          for (const code of mermaidCodes) {
            const pre = code.parentElement;
            const source = code.textContent || '';
            try {
              const svgMarkup = await cm6.renderMermaidSvg(source, false);
              const clean = purify.sanitize(svgMarkup, {
                USE_PROFILES: { svg: true, svgFilters: true },
                ADD_TAGS: ['style'],
              });
              const wrap = workDoc.createElement('div');
              wrap.className = 'mddoc-export-mermaid';
              const im = workDoc.createElement('img');
              im.alt = 'Mermaid 图表';
              im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(clean);
              const vbMatch = clean.match(/viewBox="[^"]*?\s+([\d.]+)\s+([\d.]+)"/i);
              if (vbMatch && Number(vbMatch[1]) > 0) im.style.width = vbMatch[1] + 'px';
              trustedMermaidImgs.add(im);
              wrap.append(im);
              pre.replaceWith(wrap);
            } catch {
              // Preserve raw code block on diagram syntax error.
            }
          }
        }

        // Highlight remaining fenced code blocks offline
        const codeNodes = [...stage.querySelectorAll('pre > code[class*="language-"]')].filter(
          n => !n.classList.contains('language-mermaid')
        );
        if (codeNodes.length && cm6?.ensureHljsLoaded) {
          const hljs = await cm6.ensureHljsLoaded(false).catch(() => null);
          if (hljs) {
            for (const code of codeNodes) {
              const langClass = [...code.classList].find(c => c.startsWith('language-'));
              const rawLang = langClass ? langClass.slice(9).toLowerCase() : '';
              const langMap = { 'c++': 'cpp', 'c#': 'csharp', sh: 'bash', shell: 'bash', js: 'javascript', ts: 'typescript', py: 'python', yml: 'yaml', ps1: 'powershell' };
              const lang = langMap[rawLang] || rawLang;
              if (lang && hljs.getLanguage(lang)) {
                code.innerHTML = hljs.highlight(code.textContent || '', { language: lang, ignoreIllegals: true }).value;
                code.classList.add('hljs');
              }
            }
          }
        }

        // Strictly validate and inline ONLY current document's local raster images (and trusted Mermaid SVGs).
        // Rejects mddoc://app/*, cross-tab mddoc://doc/<other>/*, remote URLs, traversal, and SVG/non-raster paths.
        const pendingImages = [];
        const imageHrefs = new Set();
        for (const img of [...stage.querySelectorAll('img')]) {
          if (trustedMermaidImgs.has(img)) continue;
          const src = img.getAttribute('src');
          const check = resolveExportImageUrl(src, state.imageBase, UrlClass);
          if (!check.ok) {
            const label = workDoc.createElement('span');
            label.textContent = '[图片不可用：' + (img.alt || '') + ']';
            img.replaceWith(label);
            continue;
          }
          if (check.data) continue;
          pendingImages.push({ img, href: check.href });
          imageHrefs.add(check.href);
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
            const label = workDoc.createElement('span');
            label.textContent = '[图片不可用：' + (item.img.alt || '') + ']';
            item.img.replaceWith(label);
          }
        }

        tablesImpl().apply(stage);
        const purify = purifyImpl();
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
          css: await invokeCssForExport(hasMath || stage.querySelectorAll('.katex').length > 0),
          title: exportTitle,
        };
      } finally {
        if (stage?.replaceChildren) stage.replaceChildren();
        if (liveStage && liveStage !== stage && liveStage.replaceChildren) liveStage.replaceChildren();
      }
    }

    return {
      dataUrl: resolveDataUrl,
      cssForExport: resolveCssForExport,
      prepareExport,
      extractMathPlaceholders,
      resolveExportImageUrl,
    };
  }

  return { mapConcurrent, extractMathPlaceholders, resolveExportImageUrl, create };
});
