/* Gutter is outside the editable document, so markers cannot enter Markdown or exports. */
(function () {
  'use strict';
  const { compare, textChanges } = window.MdDocLineDiff;
  const MAX_CHARS = 400000, MAX_UNITS = 6000;
  const excluded = '.vditor-ir__marker,[data-type$="-marker"],[data-type="code-block-info"],.vditor-copy';
  const sourceNormalize = text => text.replace(/\r\n?/g, '\n');
  const normalize = text => sourceNormalize(text).replace(/\u200b/g, '');
  // Source length is the common budget: render() already declines both modes
  // above it, regardless of how short rich Markdown might become.
  const withinSourceBudget = text => text !== null && sourceNormalize(text).length <= MAX_CHARS;
  // Only one synchronous unitsFor pass owns this bounded cache. It is never
  // retained across edits, documents or Lute configuration changes.
  function createUnitConverter(lute) {
    const cache = new Map();
    let characters = 0;
    return input => {
      if (cache.has(input)) return cache.get(input);
      const result = normalize(lute.VditorIRDOM2Md(input));
      const size = input.length + result.length;
      if (cache.size < 256 && characters + size <= 65536) {
        cache.set(input, result); characters += size;
      }
      return result;
    };
  }
  function create({ getEditor, isSource, getText, isLoading, isDirty, preserveSerialization = callback => callback() }) {
    const area = document.querySelector('#editor-area'), source = document.querySelector('#source');
    const layer = document.createElement('div');
    layer.id = 'line-status-gutter'; layer.setAttribute('role', 'img');
    area.append(layer);
    const mirror = document.createElement('div');
    mirror.id = 'line-status-mirror'; mirror.setAttribute('aria-hidden', 'true');
    document.body.append(mirror);
    const summary = document.querySelector('#line-status-summary');
    let savedSource = null, savedSourceLines = null, savedRich = null, savedUnits = null, frame = 0, suspended = true;
    let cache = null, mirrorKey = '', mirrorStyleKey = '', mirrorLines = [], sourceRows = [], connectedRoot, observer, liveUnits = null, richText = null, savedVersion = 0, liveVersion = 0;
    let topBlockUnits = new WeakMap(), topBlockLute = null, topBlockContext = null, dirtyAllTopBlocks = true;
    function resetTopBlockCache(dirtyAll = true) {
      topBlockUnits = new WeakMap();
      dirtyAllTopBlocks = dirtyAll;
    }
    function rectsForNodes(nodes, clip) {
      const all = [];
      for (const node of nodes) {
        const range = document.createRange(); range.selectNodeContents(node);
        for (const r of range.getClientRects()) if (r.height > 0 && r.width > 0 && (!clip || (r.bottom >= clip.top && r.top <= clip.bottom))) all.push(r);
      }
      all.sort((a, b) => a.top - b.top || a.left - b.left);
      const rows = [];
      for (const rect of all) {
        const center = (rect.top + rect.bottom) / 2;
        let row;
        for (let i = Math.max(0, rows.length - 3); i < rows.length; i++) if (Math.abs(rows[i].center - center) < Math.min(6, rect.height / 3)) { row = rows[i]; break; }
        if (row) { row.top = Math.min(row.top, rect.top); row.bottom = Math.max(row.bottom, rect.bottom); }
        else rows.push({ top: rect.top, bottom: rect.bottom, center });
      }
      return rows;
    }
    function nodesFor(root, skipNested = false) {
      const nodes = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const n = walker.currentNode, p = n.parentElement;
        if (!p || p.closest(excluded) || p.closest('.vditor-ir__preview')) continue;
        if (skipNested && p !== root && p.closest('ul,ol,blockquote') && root.contains(p.closest('ul,ol,blockquote'))) continue;
        nodes.push(n);
      }
      return nodes;
    }
    function unitsFor(root, options = {}) {
      const instance = getEditor().vditor, lute = instance.lute, units = [];
      const reuse = options.reuse === true;
      if (reuse) {
        const ctx = cacheContext ? cacheContext() : null;
        if (dirtyAllTopBlocks || topBlockLute !== lute || topBlockContext !== ctx) {
          topBlockUnits = new WeakMap();
          topBlockLute = lute;
          topBlockContext = ctx;
          dirtyAllTopBlocks = false;
        }
      }
      const cellMarkdown = createUnitConverter(lute);
      const blockMarkdown = createUnitConverter(lute);
      const decorations = '.vditor-ir__preview,.vditor-copy';
      let target = units, truncated = false;
      function atLimit() {
        if (units.length + (target === units ? 0 : target.length) > MAX_UNITS) {
          truncated = true;
          return true;
        }
        return false;
      }
      const structureAttrs = ['href','src','alt','title','checked','align','start','data-type','data-marker'];
      function structure(node) {
        if (node.nodeType !== 1 || node.tagName === 'WBR' || node.classList.contains('vditor-wbr')) return '';
        let attrs = '';
        for (let i = 0; i < structureAttrs.length; i++) {
          const name = structureAttrs[i];
          if (node.hasAttribute(name)) attrs += (attrs ? '|' : '') + name + '=' + node.getAttribute(name);
        }
        const language = node.tagName === 'CODE' ? node.className : '';
        const info = node.getAttribute('data-type') === 'code-block-info' ? node.textContent : '';
        let children = '';
        for (let child = node.firstElementChild; child; child = child.nextElementSibling) children += structure(child);
        return '<' + node.tagName + ':' + attrs + ':' + language + ':' + info + '>' + children + '</' + node.tagName + '>';
      }
      function add(element, context, options = {}) {
        if (atLimit()) return;
        const strip = options.skipNested ? 'ul,ol,blockquote,' + decorations : decorations;
        let semantic = element;
        if (element.querySelector(strip)) {
          semantic = element.cloneNode(true);
          semantic.querySelectorAll(strip).forEach(n => n.remove());
        }
        let markdown;
        if (element.tagName === 'TR') {
          markdown = JSON.stringify([...semantic.cells].map(cell => [
            cell.tagName, cell.getAttribute('align') || '',
            cellMarkdown('<p data-block="0">' + cell.innerHTML + '</p>')
          ]));
        } else {
          let html = semantic.outerHTML;
          if (element.tagName === 'LI') html = '<ul>' + html + '</ul>';
          markdown = blockMarkdown(html);
        }
        const key = context + '/' + element.tagName + ':' + markdown;
        let nodes = nodesFor(element, options.skipNested), text;
        if (options.code) {
          const raw = element.querySelector('pre.vditor-ir__marker--pre code');
          text = raw ? normalize(raw.textContent) : '';
        } else text = normalize(nodes.map(n => n.textContent).join(''));
        target.push({ element, key, shape: context + structure(semantic), nodes, text, ...options });
      }
      function walk(element, context = '') {
        if (atLimit()) return;
        const tag = element.tagName;
        if (tag === 'TABLE') { for (const row of element.querySelectorAll('tr')) { if (atLimit()) break; add(row, context, { atomic: true }); } return; }
        if (tag === 'UL' || tag === 'OL' || tag === 'BLOCKQUOTE') {
          for (const child of element.children) { if (atLimit()) break; walk(child, context + '/' + tag + (tag === 'OL' ? ':' + (element.getAttribute('start') || '1') : '')); }
          return;
        }
        if (tag === 'LI') {
          const blocks = [...element.children].filter(e => /^(P|UL|OL|BLOCKQUOTE)$/.test(e.tagName));
          const hasOwnText = [...element.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) ||
            [...element.children].some(e => !/^(P|UL|OL|BLOCKQUOTE)$/.test(e.tagName));
          if (hasOwnText || !blocks.length) add(element, context, { skipNested: true });
          for (const child of blocks) walk(child, context + '/LI');
          return;
        }
        const code = element.dataset.type === 'code-block';
        add(element, context, { code, atomic: !code && !!element.querySelector('img,svg,.katex') });
      }
      for (const element of root.children) {
        if (units.length > MAX_UNITS) break;
        if (reuse && topBlockUnits.has(element)) {
          const reusedUnits = topBlockUnits.get(element);
          for (let i = 0; i < reusedUnits.length; i++) {
            if (units.length > MAX_UNITS) break;
            units.push(reusedUnits[i]);
          }
          continue;
        }
        target = reuse ? [] : units;
        truncated = false;
        walk(element);
        if (reuse) {
          if (!truncated) topBlockUnits.set(element, target);
          for (let i = 0; i < target.length; i++) {
            if (units.length > MAX_UNITS) break;
            units.push(target[i]);
          }
        }
      }
      return units;
    }
    const savedCache = window.MdDocSavedUnitsCache.create();
    let cacheLute = null, cacheContext = () => null;
    function configureCache() {
      const instance = getEditor().vditor;
      if (cacheLute !== instance.lute) {
        savedCache.clear(); cacheLute = instance.lute;
        cacheContext = window.MdDocSavedUnitsCache.watch(cacheLute, savedCache, instance.options.preview.markdown.linkBase, instance.options.preview.markdown.toc, () => {
          resetTopBlockCache(true);
          liveUnits = null;
          richText = null;
          cache = null;
          liveVersion++;
        });
      }
    }
    function currentRoot() { return getEditor()?.vditor?.ir?.element; }
    function remember(raw, canonical, options = {}) {
      configureCache();
      const owner = options.cache === true ? options.owner : undefined;
      // Save, rollback and edited-but-canonically-equal live DOM keep legacy
      // semantics; only a compatible detached saved baseline may be reused.
      if (typeof options.owner === 'string' && owner === undefined) savedCache.forget(options.owner);
      savedSource = raw === null ? null : sourceNormalize(raw);
      savedSourceLines = savedSource === null || savedSource.length > MAX_CHARS ? null : savedSource.split('\n');
      savedRich = canonical === null ? null : normalize(canonical);
      savedUnits = null; liveUnits = null; cache = null; mirrorKey = ''; mirrorStyleKey = ''; mirrorLines = []; richText = null; savedVersion++; liveVersion++; resetTopBlockCache(true);
      mirror.replaceChildren(); sourceRows = [];
      if (withinSourceBudget(savedSource) && savedRich !== null && savedRich.length <= MAX_CHARS) {
        // A saved baseline needs semantic text, never detached DOM or text-node references.
        // When the renderer verified the live document matches it, reuse that parsed tree.
        const root = options.useCurrent ? currentRoot() : null;
        const kind = root ? 'live' : 'detached';
        const context = cacheContext(), epoch = cacheContext.epoch;
        // Retain only expensive detached saved baselines. Fresh clean rich
        // loads keep the original active-only behavior and retain no snapshots.
        const reused = root ? undefined : savedCache.get(owner, savedSource, savedRich, context, kind);
        if (reused !== undefined) {
          savedUnits = reused;
          suspended = false; schedule(); return;
        }
        let units;
        if (root) {
          // Pending records describe the DOM just sampled below. Do not let
          // them invalidate the new baseline; later mutations still notify.
          if (connectedRoot === root) observer.takeRecords();
          resetTopBlockCache(true);
          units = liveUnits = preserveSerialization(() => unitsFor(root, { reuse: true }));
          richText = savedRich;
        } else {
          resetTopBlockCache(true);
          const holder = document.createElement('div');
          holder.innerHTML = DOMPurify.sanitize(getEditor().vditor.lute.Md2VditorIRDOM(savedRich), { ADD_ATTR: ['data-type', 'data-marker', 'data-block', 'data-tight'] });
          if (!holder.children.length) holder.innerHTML = '<p data-block="0"></p>';
          units = preserveSerialization(() => unitsFor(holder));
        }
        savedUnits = units.map(({ key, text, shape }) => ({ key, text, shape }));
        if (!root && typeof owner === 'string' && context === cacheContext() && epoch === cacheContext.epoch) savedUnits = savedCache.put(owner, savedSource, savedRich, context, kind, savedUnits) || savedUnits;
      } else { resetTopBlockCache(true); if (typeof owner === 'string') savedCache.forget(owner); }
      suspended = false; schedule();
    }
    function pause() { suspended = true; resetTopBlockCache(true); layer.replaceChildren(); }
    function schedule() { if (!frame) frame = setTimeout(() => { frame = 0; render(); }, 32); }
    function textGeometry(unit, clip) {
      let nodes = unit.nodes;
      if (unit.code) {
        // A folded IR source <pre> has zero height, but its <code> child can
        // still report thousands of pixels of hidden, wrapped text. Measure
        // the visible container, never that clipped child's geometry.
        const preview = unit.element.querySelector('pre.vditor-ir__preview');
        const raw = unit.element.querySelector('pre.vditor-ir__marker--pre');
        const visible = [preview, raw].find(n => n && n.getBoundingClientRect().height > 0 && getComputedStyle(n).visibility !== 'hidden');
        if (!visible) return { rows: [], nodes: [], atomic: true };
        const bounds = visible.getBoundingClientRect();
        const content = visible.querySelector(':scope > code');
        // Mermaid and other graphical previews represent one changed block.
        // Their SVG labels are not source lines and must not be diffed as text.
        if (!content) return { rows: [], nodes: [], atomic: true, block: { top: bounds.top, bottom: bounds.bottom } };
        nodes = []; const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) nodes.push(walker.currentNode);
        const visibleClip = { top: Math.max(bounds.top, clip.top), bottom: Math.min(bounds.bottom, clip.bottom) };
        const rows = rectsForNodes(nodes, visibleClip).map(row => ({ ...row, top: Math.max(row.top, visibleClip.top), bottom: Math.min(row.bottom, visibleClip.bottom) })).filter(row => row.bottom > row.top);
        return { rows, nodes, atomic: false };
      }
      if (!unit.atomic && unit.element.querySelector('img,svg,.katex')) return { rows: [], nodes: [], atomic: true };
      nodes = nodes.filter(n => n.parentElement?.getClientRects().length && n.textContent);
      return { rows: rectsForNodes(nodes, clip), nodes, atomic: unit.atomic };
    }
    function normalizedNodeText(nodes) {
      let raw = '';
      for (const node of nodes) raw += node.textContent;
      if (!raw.includes('\u200b') && !raw.includes('\r')) {
        return { text: raw, mapOffset: i => i };
      }
      const clean = [];
      const toRawStart = [];
      const toRawEnd = [];
      for (let i = 0; i < raw.length; i++) {
        const ch = raw[i];
        if (ch === '\u200b') continue;
        if (ch === '\r') {
          const start = i;
          if (raw[i + 1] === '\n') i++;
          clean.push('\n');
          toRawStart.push(start);
          toRawEnd.push(i + 1);
          continue;
        }
        clean.push(ch);
        toRawStart.push(i);
        toRawEnd.push(i + 1);
      }
      return {
        text: clean.join(''),
        mapOffset(index, isEnd = false) {
          if (!toRawStart.length) return 0;
          if (index <= 0) return toRawStart[0];
          if (index >= toRawStart.length) return raw.length;
          return isEnd ? toRawEnd[index - 1] : toRawStart[index];
        },
      };
    }
    function spanRects(nodes, start, end, clip) {
      const result = []; let offset = 0;
      for (const node of nodes) {
        const length = node.textContent.length, left = Math.max(0, start - offset), right = Math.min(length, end - offset);
        if (right > left) {
          const range = document.createRange(); range.setStart(node, left); range.setEnd(node, right);
          for (const rect of range.getClientRects()) if (!clip || (rect.bottom >= clip.top && rect.top <= clip.bottom)) result.push(rect);
        }
        offset += length;
      }
      return result;
    }
    function sourceGeometry(lines) {
      const style = getComputedStyle(source);
      const styleKey = [source.clientWidth, style.font, style.lineHeight, style.paddingTop, style.paddingRight, style.paddingLeft, style.tabSize, style.wordSpacing].join('\0');
      const key = [source.value, styleKey].join('\0');
      if (mirrorKey === key) return sourceRows;
      const styleChanged = mirrorStyleKey !== styleKey || mirror.children.length !== mirrorLines.length;
      mirrorKey = key;
      if (styleChanged) {
        mirrorStyleKey = styleKey;
        mirror.replaceChildren();
        for (const property of ['fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','lineHeight','tabSize','paddingTop','paddingRight','paddingBottom','paddingLeft','textIndent','wordSpacing'])
          mirror.style[property] = style[property];
        mirror.style.width = source.clientWidth + 'px';
        const fragment = document.createDocumentFragment();
        for (const line of lines) { const item = document.createElement('div'); item.textContent = line || '\u200b'; fragment.append(item); }
        mirror.append(fragment);
        const base = mirror.getBoundingClientRect().top;
        sourceRows = [...mirror.children].map(item => {
          const range = document.createRange(); range.selectNodeContents(item);
          const rows = [...range.getClientRects()].filter(r => r.height > 0 && r.width > 0);
          return (rows.length ? rows : [item.getBoundingClientRect()]).map(r => ({ top: r.top - base, bottom: r.bottom - base }));
        });
        mirrorLines = lines.slice();
        return sourceRows;
      }
      let firstDirty = Math.min(mirrorLines.length, lines.length);
      for (let i = 0; i < firstDirty; i++) {
        if (mirrorLines[i] !== lines[i]) { firstDirty = i; break; }
      }
      if (lines.length === mirrorLines.length && firstDirty === lines.length) return sourceRows;
      for (let i = firstDirty; i < Math.min(lines.length, mirrorLines.length); i++) {
        if (mirrorLines[i] !== lines[i]) mirror.children[i].textContent = lines[i] || '\u200b';
      }
      if (lines.length > mirrorLines.length) {
        const fragment = document.createDocumentFragment();
        for (let i = mirrorLines.length; i < lines.length; i++) {
          const item = document.createElement('div'); item.textContent = lines[i] || '\u200b'; fragment.append(item);
        }
        mirror.append(fragment);
      } else {
        while (mirror.children.length > lines.length) mirror.lastElementChild.remove();
      }
      const base = mirror.getBoundingClientRect().top;
      sourceRows.length = lines.length;
      for (let i = firstDirty; i < lines.length; i++) {
        const item = mirror.children[i];
        const range = document.createRange(); range.selectNodeContents(item);
        const rows = [...range.getClientRects()].filter(r => r.height > 0 && r.width > 0);
        sourceRows[i] = (rows.length ? rows : [item.getBoundingClientRect()]).map(r => ({ top: r.top - base, bottom: r.bottom - base }));
      }
      mirrorLines = lines.slice();
      return sourceRows;
    }
    function render() {
      if (suspended || isLoading() || !currentRoot()) return;
      // Scroll/resize does not change Markdown. Serializing the full IR tree on
      // every frame costs hundreds of milliseconds for ordinary rich documents.
      // The observer invalidates both caches for every document DOM mutation.
      const sourceMode = isSource();
      const knownLimited = (savedSource !== null && savedSource.length > MAX_CHARS) ||
        (sourceMode ? savedSourceLines?.length > MAX_UNITS : savedUnits?.length > MAX_UNITS);
      // The saved baseline alone can already prove comparison is out of budget.
      // Do not serialize a multi-megabyte rich DOM merely to rediscover that fact.
      const text = knownLimited ? '' : sourceMode ? sourceNormalize(getText()) : (richText ??= normalize(getText()));
      const root = sourceMode ? source : currentRoot();
      const clipElement = sourceMode ? source : root.parentElement;
      const clip = clipElement.getBoundingClientRect(), box = area.getBoundingClientRect();
      layer.style.top = Math.max(0, clip.top - box.top - area.clientTop) + 'px';
      layer.style.height = Math.max(0, Math.min(clip.bottom, box.bottom) - clip.top) + 'px';
      const markers = [];
      function add(top, bottom, state, label, deletion = false) {
        if (bottom < clip.top || top > clip.bottom) return;
        if (state !== 'changed') return;
        const start = deletion ? (top + bottom) / 2 - 2 : top;
        markers.push({ top: Math.max(0, start - clip.top), height: deletion ? 3 : Math.max(4, bottom - Math.max(start, clip.top)), state, label, deletion });
      }
      let changed = 0, deleted = 0, unknown = savedSource === null, limited = false;
      if (knownLimited || text.length > MAX_CHARS) {
        // Preserve existing limits even when the text is unchanged: a clean
        // shortcut must not turn a bounded/unknown comparison into a guarantee.
        limited = true; unknown = true;
      } else if ((sourceMode ? savedSource : savedRich) === text) {
        // A clean document needs only the continuous rail, not thousands of
        // offscreen text ranges or a duplicate source mirror. Keep the saved
        // semantic units for the first actual edit and preserve unknown states.
        unknown = false;
        // A mirror from an earlier edit is not useful once clean again, and must
        // not retain a previous document's line nodes across tab switches.
        if (mirror.childNodes.length) { mirror.replaceChildren(); mirrorKey = ''; mirrorStyleKey = ''; mirrorLines = []; sourceRows = []; }
      } else if (sourceMode) {
        const lines = text.split('\n');
        if (lines.length > MAX_UNITS || (savedSourceLines && savedSourceLines.length > MAX_UNITS)) { limited = true; unknown = true; }
        else {
          const diff = compare(savedSourceLines, lines);
          const geometry = sourceGeometry(lines);
          for (let i = 0; i < diff.states.length; i++) if (diff.states[i] === 'changed') changed++;
          limited = diff.limited;
          for (let i = 0; i < lines.length; i++) for (const row of geometry[i]) {
            add(clip.top + row.top - source.scrollTop, clip.top + row.bottom - source.scrollTop, diff.states[i],
              '源码第 ' + (i + 1) + ' 行：' + labelFor(diff.states[i]));
          }
          for (const deletion of diff.deletions) {
            const row = geometry[Math.min(deletion.index, geometry.length - 1)];
            const at = deletion.index < geometry.length ? row[0].top : row[row.length - 1].bottom;
            add(clip.top + at - source.scrollTop, clip.top + at - source.scrollTop, 'changed', '此处删除了 ' + deletion.count + ' 行', true);
            deleted += deletion.count;
          }
        }
      } else {
        const units = liveUnits || (liveUnits = preserveSerialization(() => unitsFor(root, { reuse: true })));
        if (savedUnits === null) unknown = true;
        if (units.length > MAX_UNITS || (savedUnits && savedUnits.length > MAX_UNITS)) { limited = true; unknown = true; }
        else {
          const cacheKey = savedVersion + ':' + liveVersion;
          if (!cache || cache.key !== cacheKey) cache = { key: cacheKey, diff: compare(savedUnits === null ? null : savedUnits.map(u => u.key), units.map(u => u.key)) };
          const diff = cache.diff; limited = diff.limited;
          for (let i = 0; i < diff.states.length; i++) if (diff.states[i] === 'changed') changed++;
          for (let i = 0; i < units.length; i++) {
            const unit = units[i], state = diff.states[i];
            // Clean/unknown units never produce red markers. Do not force their
            // layout or measure their individual text nodes.
            if (state !== 'changed') continue;
            const bounds = unit.element.getBoundingClientRect();
            if (bounds.bottom < clip.top || bounds.top > clip.bottom) continue;
            const geometry = textGeometry(unit, clip);
            let rows = geometry.rows;
            if (geometry.atomic || !rows.length) rows = [geometry.block || { top: bounds.top, bottom: unit.element.tagName === 'TR' ? bounds.bottom : Math.min(bounds.bottom, bounds.top + 24) }];
            const old = savedUnits?.[diff.oldIndices[i]];
            let changes;
            if (state === 'changed' && old && old.text !== unit.text && old.shape === unit.shape && !geometry.atomic) changes = textChanges(old.text, unit.text);
            const nodeMap = (changes && !changes.limited) || changes?.deletions?.length ? normalizedNodeText(geometry.nodes) : null;
            const changedRects = changes && !changes.limited ? changes.spans.flatMap(span => spanRects(geometry.nodes, nodeMap.mapOffset(span.start, false), nodeMap.mapOffset(span.end, true), clip)) : [];
            const exactTextGeometry = !!changes && !changes.limited && nodeMap.text === unit.text;
            for (const row of rows) {
              let rowState = state;
              if (exactTextGeometry) {
                rowState = changedRects.some(r => r.bottom > row.top + 2 && r.top < row.bottom - 2) ? 'changed' : 'clean';
              }
              add(row.top, row.bottom, rowState, (unit.atomic ? '内容块/表格行：' : '显示行：') + labelFor(rowState));
            }
            for (const deletion of changes?.deletions || []) {
              const at = Math.max(0, Math.min(unit.text.length - 1, deletion.index));
              const rect = spanRects(geometry.nodes, nodeMap.mapOffset(at, false), nodeMap.mapOffset(at + 1, true), clip)[0];
              const y = rect ? rect.top : bounds.top;
              add(y, y, 'changed', '此处有删除的文字', true);
            }
          }
          for (const deletion of diff.deletions) {
            const next = units[deletion.index], previous = units[Math.min(deletion.index, units.length) - 1];
            const at = next ? next.element.getBoundingClientRect().top : previous ? previous.element.getBoundingClientRect().bottom : root.getBoundingClientRect().top + parseFloat(getComputedStyle(root).paddingTop);
            add(at, at, 'changed', '此处删除了 ' + deletion.count + ' 个内容块', true);
            deleted += deletion.count;
          }
        }
      }
      const fragment = document.createDocumentFragment();
      const rail = document.createElement('span');
      const railState = unknown || limited ? 'unknown' : 'clean';
      rail.className = 'line-status-rail ' + railState;
      rail.dataset.state = railState;
      rail.title = railState === 'clean' ? '与最近打开或保存一致；红色位置表示改动' : '保存基准未知或比较受限';
      fragment.append(rail);
      for (const marker of markers) {
        const el = document.createElement('span'); el.className = 'line-status-mark ' + marker.state + (marker.deletion ? ' deletion' : '');
        el.style.top = marker.top + 'px'; el.style.height = marker.height + 'px'; el.title = marker.label; el.dataset.state = marker.state;
        if (marker.deletion) el.dataset.deletion = 'true';
        fragment.append(el);
      }
      layer.replaceChildren(fragment);
      const message = limited ? '逐行比较已简化，未确认的改动保守标红；超大文档暂停标记' :
        unknown ? '缺少可用保存基准，灰色表示状态未知；保存成功后建立基准' :
        '连续绿色长条：与最近打开或保存一致；红色覆盖段：未保存的改动；红色短横：删除；保存成功后恢复绿色';
      layer.title = message; layer.setAttribute('aria-label', message);
      layer.dataset.changed = String(changed); layer.dataset.deleted = String(deleted); layer.dataset.unknown = String(unknown);
      summary.title = message;
      summary.textContent = limited ? '逐行标记受限' : unknown ? '基准未知' : changed || deleted ? '改动 ' + changed + (deleted ? ' · 删除 ' + deleted : '') : !sourceMode && isDirty() ? '源码有改动' : '逐行已同步';
    }
    function labelFor(state) { return state === 'clean' ? '未改动' : state === 'unknown' ? '保存基准未知' : '未保存的改动'; }
    let resizeObserver = null;
    function connect() {
      const root = currentRoot();
      if (root && connectedRoot !== root) {
        if (connectedRoot) {
          observer?.disconnect();
          resizeObserver?.disconnect();
          connectedRoot.removeEventListener('scroll', schedule);
          connectedRoot.removeEventListener('load', schedule, true);
        }
        liveUnits = null; richText = null; cache = null; liveVersion++; resetTopBlockCache(true);
        connectedRoot = root;
        observer = new MutationObserver(records => {
          // Syntax highlighting/math/diagram preview HTML is not Markdown. It
          // can finish after appReady; invalidating source caches here would put
          // a full serialization directly in front of the first user action.
          // Still schedule geometry, since the rendered block height may change.
          let changed = false;
          for (let i = 0; i < records.length; i++) {
            const record = records[i];
            // The root's contenteditable lock/style is outside root.innerHTML,
            // which is what Vditor serializes; its children remain untrusted.
            if (record.type === 'attributes' && record.target === root) continue;
            // Vditor reassigns identical heading id attributes across the whole
            // document after each edit; heading ids do not affect Markdown output.
            if (record.type === 'attributes' && record.attributeName === 'id' && /^H[1-6]$/.test(record.target.tagName)) continue;
            const targetEl = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            if (targetEl?.closest('.vditor-ir__preview')) continue;
            changed = true;
            if (record.type === 'childList' && record.target === root) {
              for (const added of record.addedNodes) {
                if (added.nodeType === 1) topBlockUnits.delete(added);
                else if (added.nodeType === 3 && added.nodeValue) dirtyAllTopBlocks = true;
              }
            } else {
              if (!targetEl || !root.contains(targetEl)) continue;
              let top = targetEl;
              while (top && top !== root && top.parentElement !== root) top = top.parentElement;
              if (top && top.parentElement === root) topBlockUnits.delete(top);
              else dirtyAllTopBlocks = true;
            }
          }
          if (changed) {
            liveUnits = null; richText = null; liveVersion++;
          }
          schedule();
        });
        observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true });
        resizeObserver = new ResizeObserver(schedule);
        resizeObserver.observe(root);
        root.addEventListener('scroll', schedule, { passive: true });
        root.addEventListener('load', schedule, true);
      }
      schedule();
    }
    source.addEventListener('scroll', schedule, { passive: true });
    source.addEventListener('input', schedule);
    window.addEventListener('resize', schedule);
    new ResizeObserver(schedule).observe(area);
    document.fonts.ready.then(schedule);
    return { remember, pause, schedule, connect, forget: owner => savedCache.forget(owner), get savedCacheStats() { return savedCache.stats; } };
  }
  window.MdDocLineStatus = { create, withinSourceBudget };
})();
