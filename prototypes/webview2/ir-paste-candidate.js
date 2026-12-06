'use strict';
// EXPERIMENT ONLY. No event handlers, commit, active DOM, Selection or shared Lute.
(function (scope) {
  const DOC = 12 * 1024 * 1024, SESSION = 24 * 1024 * 1024;
  const INPUT = 128 * 1024, IR = 2 * 1024 * 1024, NODES = 20000;
  const fail = reason => ({status: 'unsupported', reason});
  function bytes(s) {
    if (typeof s === 'string' && s.includes('\0')) throw Error('nul-character');
    if (typeof s !== 'string') throw Error('invalid-string');
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff) {
        const d = s.charCodeAt(++i);
        if (!(d >= 0xdc00 && d <= 0xdfff)) throw Error('invalid-unicode');
        n += 4;
      } else if (c >= 0xdc00 && c <= 0xdfff) throw Error('invalid-unicode');
      else n += c < 128 ? 1 : c < 2048 ? 2 : 3;
    }
    return n;
  }
  function budget(snapshot, markdown) {
    try {
      if (typeof markdown !== 'string' || markdown.length > DOC) return fail('document-budget');
      const finalBytes = bytes(markdown);
      if (finalBytes > DOC) return fail('document-budget');
      if (!Array.isArray(snapshot.tabs) || !Array.isArray(snapshot.expectedTabIds) || snapshot.tabs.length > 20 ||
          snapshot.tabs.length !== snapshot.expectedTabIds.length) return fail('incomplete-tab-manifest');
      const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 128;
      if (!validId(snapshot.activeId) || !snapshot.expectedTabIds.every(validId) || !snapshot.tabs.every(tab => tab && validId(tab.id))) return fail('invalid-tab-id');
      const ids = new Set(snapshot.expectedTabIds);
      if (ids.size !== snapshot.tabs.length || !ids.has(snapshot.activeId)) return fail('incomplete-tab-manifest');
      let total = 0;
      for (const tab of snapshot.tabs) {
        if (!ids.delete(tab.id)) return fail('incomplete-tab-manifest');
        if (typeof tab.markdown !== 'string' || tab.markdown.length > DOC) return fail('existing-document-budget');
        const oldBytes = bytes(tab.markdown);
        if (oldBytes > DOC) return fail('existing-document-budget');
        total += tab.id === snapshot.activeId ? finalBytes : oldBytes;
        if (total > SESSION) return fail('session-budget');
      }
      return {status: 'ok', documentBytes: finalBytes, sessionBytes: total};
    } catch (e) { return fail(e.message); }
  }
  function prepare(snapshot, text, Lute, document) {
    try {
      if (!Array.isArray(snapshot.formats) || snapshot.formats.length !== 1 || snapshot.formats[0] !== 'text/plain' || snapshot.fileCount !== 0) return fail('unsupported-clipboard-formats');
      if (!Number.isSafeInteger(snapshot.paragraph) || snapshot.paragraph < 0) return fail('invalid-paragraph-index');
      if (typeof text !== 'string' || text.length > INPUT || typeof snapshot.ir !== 'string' || snapshot.ir.length > IR) return fail('conversion-input-budget');
      if (bytes(text) > INPUT || bytes(snapshot.ir) > IR) return fail('conversion-input-budget');
      const initial = budget(snapshot, snapshot.markdown);
      if (initial.status !== 'ok') return initial;
      if (snapshot.tabs.find(t => t.id === snapshot.activeId).markdown !== snapshot.markdown) return fail('active-snapshot-mismatch');
      // Fresh engine, owned by this call. This subset does not cover custom renderers/options.
      const lute = Lute.New();
      lute.SetAutoSpace(false); lute.SetFixTermTypo(false); lute.SetGFMAutoLink(true);
      lute.SetJSRenderers({renderers: {Md2VditorIRDOM: {renderLinkDest(node, entering) {
        if (!entering || (node.__internal_object__.Parent.Type === 33 && node.__internal_object__.Parent.LinkType === 3)) return ['', Lute.WalkContinue];
        return ['<span class="vditor-ir__marker vditor-ir__marker--link">' + Lute.EscapeHTMLStr(node.TokensStr()) + '</span>', Lute.WalkContinue];
      }}}});
      const detached = document.implementation.createHTMLDocument('');
      function parse(html) {
        if (bytes(html) > IR) throw Error('conversion-output-budget');
        const root = detached.createElement('div'); root.innerHTML = html;
        const walk = detached.createTreeWalker(root, 0xffffffff); let count = 0;
        while (walk.nextNode()) if (++count > NODES) throw Error('node-budget');
        return root;
      }
      // Validate after every syntax-forming stage, including the join with surrounding text.
      function supportedInlineTree(block, allowMarker) {
        const tags = new Set(['P', 'SPAN', 'STRONG', 'EM', 'S']);
        if (allowMarker) tags.add('WBR');
        const types = new Set(['a', 'strong', 'em', 's', 'backslash']);
        const classes = new Set(['vditor-ir__node', 'vditor-ir__node--expand',
          'vditor-ir__marker', 'vditor-ir__marker--bi', 'vditor-ir__marker--bracket',
          'vditor-ir__marker--paren', 'vditor-ir__marker--link', 'vditor-ir__link']);
        const walk = detached.createTreeWalker(block, 0xffffffff);
        let node = block;
        do {
          // Even escaped literal '<' may serialize to raw HTML Markdown after joining.
          if (node.nodeType === 3) {
            if (node.data.includes('<')) return false;
            continue;
          }
          if (node.nodeType !== 1 || !tags.has(node.tagName)) return false;
          if (node.tagName === 'P' && node !== block) return false;
          for (const attr of node.attributes) {
            if (node.tagName === 'P' && attr.name === 'data-block' && attr.value === '0') continue;
            if (node.tagName === 'SPAN' && attr.name === 'data-type' && types.has(attr.value)) continue;
            if (node.tagName === 'SPAN' && attr.name === 'class' && attr.value.split(/\s+/).every(value => classes.has(value))) continue;
            if (['STRONG', 'EM', 'S'].includes(node.tagName) && attr.name === 'data-newline' && attr.value === '1') continue;
            return false;
          }
        } while ((node = walk.nextNode()));
        return true;
      }
      const root = parse(snapshot.ir), p = root.children[snapshot.paragraph];
      if (Array.from(root.childNodes).some(n => n.nodeType !== 1 || n.tagName !== 'P' || n.childNodes.length !== 1 || n.firstChild.nodeType !== 3 || Array.from(n.attributes).some(a => a.name !== 'data-block'))) return fail('document-not-plain-paragraphs');
      if (!p || p.tagName !== 'P' || p.getAttribute('data-block') !== '0' || p.hasAttribute('data-type') || p.childNodes.length !== 1 ||
          p.firstChild.nodeType !== 3 || root.querySelector('wbr')) return fail('selection-not-plain-paragraph');
      const {anchor, focus} = snapshot.selection || {};
      const source = p.textContent, start = Math.min(anchor, focus), end = Math.max(anchor, focus);
      if (![anchor, focus].every(n => Number.isSafeInteger(n) && n >= 0 && n <= source.length)) return fail('selection-out-of-range');
      // Reject split surrogate pairs rather than adjusting the user's selection.
      bytes(source.slice(0, start)); bytes(source.slice(start, end)); bytes(source.slice(end));
      if (lute.VditorIRDOM2Md(root.innerHTML) !== snapshot.markdown) return fail('noncanonical-snapshot');
      if (source.includes(':')) return fail('target-autolink-unproven');
      if (text.includes('<')) return fail('raw-html-unproven');
      const prefix = source.slice(0, start), suffix = source.slice(end), selected = source.slice(start, end);
      if (/^(javascript|data|vbscript):/i.test(text)) return fail('selected-link-scheme-unproven');
      if (selected && lute.IsValidLinkDest(text) && !/^https?:\/\//i.test(text)) return fail('selected-link-scheme-unproven');
      if (text.includes(':') && !(selected && lute.IsValidLinkDest(text))) return fail('autolink-unproven');
      const linkPaste = !!selected && /^https?:\/\//i.test(text) && lute.IsValidLinkDest(text);
      let fragment;
      if (text.trim() !== '') {
        const md = selected && lute.IsValidLinkDest(text) ? '[' + selected + '](' + text + ')' : text;
        const rendered = lute.Md2VditorIRDOM(md);
        if (bytes(rendered) > IR) return fail('conversion-output-budget');
        const converted = parse(Lute.Sanitize(rendered));
        const block = converted.firstElementChild;
        if (!block || block.tagName !== 'P' || block.previousSibling || block.nextSibling || converted.querySelectorAll('p').length !== 1) return fail('not-single-paragraph-input');
        if (block.querySelector('[data-type="a"]') && !linkPaste) return fail('autolink-unproven');
        // Only inline text/emphasis/strike/link markers, never HTML, images, math, code or previews.
        if (!supportedInlineTree(block, false)) return fail('unsupported-inline-markup');
        fragment = parse(block.innerHTML.trim());
        p.replaceChildren(detached.createTextNode(prefix), ...Array.from(fragment.childNodes), detached.createElement('wbr'), detached.createTextNode(suffix));
      } else {
        // Stable paste skips insertion/deletion and collapses its selection at its original start during Spin.
        p.replaceChildren(detached.createTextNode(prefix), detached.createElement('wbr'), detached.createTextNode(source.slice(start)));
      }
      const spinInput = p.outerHTML;
      const spun = parse(lute.SpinVditorIRDOM(spinInput));
      if (spun.children.length !== 1 || spun.firstElementChild.tagName !== 'P' || spun.querySelectorAll('wbr').length !== 1) return fail('spin-selection-unproven');
      if (!supportedInlineTree(spun.firstElementChild, true)) return fail('post-spin-unsupported-markup');
      if (spun.querySelectorAll('[data-type="a"]').length !== (linkPaste ? 1 : 0)) return fail('autolink-unproven');
      const marker = spun.querySelector('wbr');
      // Preserve an element boundary after inline markup, never relocate inside a marker.
      // Live detached Range + normalize accounts for text-node merging before serialization.
      const caretRange = detached.createRange();
      if (marker.previousSibling && marker.previousSibling.nodeType === 3) {
        caretRange.setStart(marker.previousSibling, marker.previousSibling.data.length);
      } else if (!marker.previousSibling && marker.nextSibling && marker.nextSibling.nodeType === 3) {
        caretRange.setStart(marker.nextSibling, 0);
      } else {
        caretRange.setStartBefore(marker);
      }
      caretRange.collapse(true);
      marker.remove();
      const finalP = spun.firstChild;
      finalP.normalize();
      const nodePath = []; let node = caretRange.startContainer;
      const offset = caretRange.startOffset;
      while (node !== finalP) { nodePath.unshift(Array.prototype.indexOf.call(node.parentNode.childNodes, node)); node = node.parentNode; }
      p.replaceWith(finalP);
      const ir = root.innerHTML;
      if (bytes(ir) > IR) return fail('conversion-output-budget');
      const markdown = lute.VditorIRDOM2Md(ir);
      if (markdown.length > DOC) return fail('document-budget');
      const checked = budget(snapshot, markdown);
      if (checked.status !== 'ok') return checked;
      const roundTrip = lute.SpinVditorIRDOM(ir);
      if (bytes(roundTrip) > IR) return fail('conversion-output-budget');
      if (lute.VditorIRDOM2Md(roundTrip) !== markdown) return fail('unstable-roundtrip');
      return {status: 'prepared', markdown, ir, spinInput, caret: {paragraph: snapshot.paragraph, nodePath, offset}, beforeSelection: {anchor, focus}, documentBytes: checked.documentBytes, sessionBytes: checked.sessionBytes};
    } catch (e) { return fail(e.message); }
  }
  const api = Object.freeze({prepare, budget, bytes, limits: Object.freeze({document: DOC, session: SESSION, input: INPUT, ir: IR, nodes: NODES})});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else scope.MdDocIRPasteCandidate = api;
})(typeof globalThis === 'object' ? globalThis : this);
