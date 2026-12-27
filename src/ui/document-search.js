/* Document-only literal search. Offsets use JavaScript/textarea UTF-16 indices. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MdDocSearch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const word = /[\p{L}\p{N}\p{M}_]/u;
  function codePointBefore(text, index) {
    if (!index) return '';
    const last = text.charCodeAt(index - 1);
    return text.slice(index - (last >= 0xDC00 && last <= 0xDFFF && index > 1 ? 2 : 1), index);
  }
  function compilePattern(query, options = {}) {
    if (!query) return null;
    if (options.regex) {
      try {
        return new RegExp(query, options.matchCase ? 'gum' : 'gium');
      } catch {
        throw new Error('正则表达式语法无效，请检查括号或转义。');
      }
    }
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(escaped, options.matchCase ? 'gu' : 'giu');
  }
  function advancePastEmpty(text, index) {
    if (index >= text.length) return index + 1;
    const code = text.charCodeAt(index);
    const next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
    return index + (code >= 0xd800 && code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff ? 2 : 1);
  }
  function findMatches(text, query, options = {}) {
    if (!query) return [];
    const matches = [];
    for (const match of replacementMatches(text, query, options)) {
      matches.push({ start: match.start, end: match.end });
    }
    return matches;
  }
  // Compact UI index: bounded 8 KiB pages, trimmed tail, no retained match objects.
  // Offsets remain UTF-16 indices, as in findMatches and textarea selection APIs.
  function createMatchIndex(text, query, options = {}) {
    const pageSize = 1024, pages = []; let length = 0, page;
    for (const match of replacementMatches(text, query, options)) {
      const slot = length % pageSize;
      if (!slot) { page = new Uint32Array(pageSize * 2); pages.push(page); }
      page[slot * 2] = match.start; page[slot * 2 + 1] = match.end; length++;
    }
    if (length % pageSize) pages[pages.length - 1] = page.slice(0, (length % pageSize) * 2);
    page = null;
    const startAt = index => pages[Math.floor(index / pageSize)][(index % pageSize) * 2];
    return {
      length,
      get(index) {
        if (!Number.isInteger(index) || index < 0 || index >= length) return undefined;
        const page = pages[Math.floor(index / pageSize)], offset = (index % pageSize) * 2;
        return { start: page[offset], end: page[offset + 1] };
      },
      firstAtOrAfter(start) {
        let low = 0, high = length;
        while (low < high) { const mid = Math.floor((low + high) / 2); if (startAt(mid) < start) low = mid + 1; else high = mid; }
        return low < length ? low : -1;
      }
    };
  }
  function nextIndex(matches, current, direction = 1) {
    if (!matches.length) return -1;
    if (current < 0) return direction < 0 ? matches.length - 1 : 0;
    return (current + (direction < 0 ? -1 : 1) + matches.length) % matches.length;
  }
  // Planning uses a streaming iterator; the UI's existing findMatches API is unchanged.
  function* replacementMatches(text, query, options = {}) {
    const re = compilePattern(query, options);
    if (!re) return;
    const isRegex = !!options.regex;
    const maxScanMs = isRegex ? (options.maxScanMs ?? 1500) : Infinity;
    const now = typeof performance !== 'undefined' && typeof performance.now === 'function' ? () => performance.now() : () => Date.now();
    const started = isRegex ? now() : 0;
    let steps = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      if (isRegex && (++steps & 15) === 0 && now() - started > maxScanMs) {
        throw new Error('正则匹配耗时过长，请简化表达式。');
      }
      const start = match.index, end = start + match[0].length;
      if (end === start) re.lastIndex = advancePastEmpty(text, start);
      if (options.wholeWord && end > start && (word.test(codePointBefore(text, start)) || word.test(String.fromCodePoint(text.codePointAt(end) || 32)))) continue;
      if (isRegex) yield { start, end, match };
      else yield { start, end };
    }
  }
  function feedReplacement(replacement, entry, text, regexMode, emit) {
    if (!regexMode || !replacement.includes('$')) {
      emit(replacement, 0, replacement.length);
      return replacement.length;
    }
    const match = entry.match;
    const groupCount = match ? match.length - 1 : 0;
    let written = 0, literalStart = 0, i = 0;
    const flushLiteral = end => {
      if (end > literalStart) {
        emit(replacement, literalStart, end);
        written += end - literalStart;
      }
    };
    while (i < replacement.length) {
      if (replacement.charCodeAt(i) !== 36 || i + 1 >= replacement.length) { i++; continue; }
      const next = replacement.charCodeAt(i + 1);
      if (next === 36) { // $$
        flushLiteral(i);
        emit('$', 0, 1); written += 1;
        i += 2; literalStart = i;
      } else if (next === 38) { // $&
        flushLiteral(i);
        emit(text, entry.start, entry.end); written += entry.end - entry.start;
        i += 2; literalStart = i;
      } else if (next === 96) { // $`
        flushLiteral(i);
        emit(text, 0, entry.start); written += entry.start;
        i += 2; literalStart = i;
      } else if (next === 39) { // $'
        flushLiteral(i);
        emit(text, entry.end, text.length); written += text.length - entry.end;
        i += 2; literalStart = i;
      } else if (next === 60 && match?.groups) { // $<name>
        const close = replacement.indexOf('>', i + 2);
        if (close > i + 2) {
          flushLiteral(i);
          const name = replacement.substring(i + 2, close);
          if (Object.prototype.hasOwnProperty.call(match.groups, name)) {
            const val = match.groups[name] ?? '';
            if (val.length) { emit(val, 0, val.length); written += val.length; }
          }
          i = close + 1; literalStart = i;
        } else i++;
      } else if (next >= 48 && next <= 57 && groupCount > 0) { // $n or $nn
        const d1 = next - 48;
        const next2 = i + 2 < replacement.length ? replacement.charCodeAt(i + 2) : -1;
        let idx = -1, step = 0;
        if (next2 >= 48 && next2 <= 57) {
          const two = d1 * 10 + (next2 - 48);
          if (two >= 1 && two <= groupCount) { idx = two; step = 3; }
        }
        if (idx < 0 && d1 >= 1 && d1 <= groupCount) { idx = d1; step = 2; }
        if (idx > 0) {
          flushLiteral(i);
          const val = match[idx] ?? '';
          if (val.length) { emit(val, 0, val.length); written += val.length; }
          i += step; literalStart = i;
        } else i++;
      } else {
        i++;
      }
    }
    flushLiteral(replacement.length);
    return written;
  }
  function replacementBudget(options) {
    const budget = options.budget || {}, fallback = 12 * 1024 * 1024;
    const maxTextBytes = budget.maxTextBytes ?? fallback, maxEncodedBytes = budget.maxEncodedBytes ?? fallback;
    const bom = budget.bom ?? false, eol = budget.eol ?? '\n';
    if (![maxTextBytes, maxEncodedBytes].every(n => Number.isSafeInteger(n) && n >= 0) || typeof bom !== 'boolean' || !['\n', '\r\n'].includes(eol)) throw new Error('替换容量限制无效。');
    let bytes = 0, lf = 0, crlf = 0, previousCR = false, high = false;
    function check(final = false) {
      // Carry high surrogates across segment boundaries: a following low surrogate
      // creates a four-byte scalar, not two three-byte replacement characters.
      const textBytes = bytes + (final && high ? 3 : 0);
      const encodedBytes = textBytes + (eol === '\r\n' ? lf : 0) - crlf + (bom ? 3 : 0);
      if (textBytes > maxTextBytes || encodedBytes > maxEncodedBytes) throw new Error('替换后的文档超过容量限制，未执行替换。请减少替换内容或分批处理。');
    }
    function add(text, start = 0, end = text.length) {
      for (let i = start; i < end; i++) {
        const c = text.charCodeAt(i);
        if (c === 10) { lf++; if (previousCR) crlf++; }
        previousCR = c === 13;
        if (high) { high = false; if (c >= 0xdc00 && c <= 0xdfff) { bytes += 4; check(); continue; } bytes += 3; }
        if (c >= 0xd800 && c <= 0xdbff) high = true;
        else bytes += c <= 0x7f ? 1 : c <= 0x7ff ? 2 : 3;
        check();
      }
    }
    return { add, finish: () => check(true) };
  }
  function replaceOne(text, query, replacement, index = 0, options = {}) {
    // Preserve the old array-index contract, including numeric strings.
    const ordinal = Number(index);
    if (!Number.isInteger(ordinal) || ordinal < 0 || String(ordinal) !== String(index)) return { text, count: 0, selectionStart: 0, selectionEnd: 0 };
    let match, at = 0;
    for (const candidate of replacementMatches(text, query, options)) { if (at++ === ordinal) { match = candidate; break; } }
    if (!match) return { text, count: 0, selectionStart: 0, selectionEnd: 0 };
    const regexMode = !!options.regex;
    const budget = replacementBudget(options);
    budget.add(text, 0, match.start);
    feedReplacement(replacement, match, text, regexMode, (str, s, e) => budget.add(str, s, e));
    budget.add(text, match.end);
    budget.finish();
    let inserted = replacement;
    if (regexMode && replacement.includes('$')) {
      const out = [];
      feedReplacement(replacement, match, text, true, (str, s, e) => out.push(s === 0 && e === str.length ? str : str.slice(s, e)));
      inserted = out.join('');
    }
    return { text: text.slice(0, match.start) + inserted + text.slice(match.end), count: 1,
      selectionStart: match.start, selectionEnd: match.start + inserted.length };
  }
  function replaceAll(text, query, replacement, options = {}) {
    const regexMode = !!options.regex;
    const budget = replacementBudget(options);
    let cursor = 0, count = 0, delta = 0, end = 0;
    // First pass: reject oversized output before allocating parts or an output string.
    for (const match of replacementMatches(text, query, options)) {
      budget.add(text, cursor, match.start);
      const insertedLen = feedReplacement(replacement, match, text, regexMode, (str, s, e) => budget.add(str, s, e));
      end = match.start + delta + insertedLen;
      delta += insertedLen - (match.end - match.start); cursor = match.end; count++;
    }
    if (!count) return { text, count: 0, selectionStart: 0, selectionEnd: 0 };
    budget.add(text, cursor); budget.finish();
    // Bound the temporary fragment list even for millions of short matches.
    const chunks = []; let parts = [];
    const append = value => { if (!value) return; parts.push(value); if (parts.length === 1024) { chunks.push(parts.join('')); parts = []; } };
    cursor = 0;
    for (const match of replacementMatches(text, query, options)) {
      append(text.slice(cursor, match.start));
      feedReplacement(replacement, match, text, regexMode, (str, s, e) => append(s === 0 && e === str.length ? str : str.slice(s, e)));
      cursor = match.end;
    }
    append(text.slice(cursor)); if (parts.length) chunks.push(parts.join(''));
    return { text: chunks.join(''), count, selectionStart: end, selectionEnd: end };
  }
  /* applyTextEdit must commit a single undoable edit, rejecting if it cannot apply.
     Async revealMatch receives {signal,isCurrent}; check it after awaiting a mode
     transition and before selecting. Call cancelPending() before loading a document. */
  function createController({ canEdit = () => true, getKind = () => 'markdown', getText, isRendered = () => false, onMatches = () => {}, applyTextEdit, revealMatch = () => {}, captureCloseState = () => null, onClose = () => {}, onError = () => {}, document: doc = document }) {
    const panel = doc.createElement('section');
    panel.id = 'document-search'; panel.className = 'document-search'; panel.hidden = true;
    panel.setAttribute('role', 'search'); panel.setAttribute('aria-label', '\u6587\u6863\u67e5\u627e\u66ff\u6362');
    // Static UI only: user content is never interpolated into HTML.
    panel.innerHTML = '<div class="document-search-row"><input id="document-search-query" aria-label="\u67e5\u627e\u5185\u5bb9" placeholder="\u5728\u6587\u6863\u4e2d\u67e5\u627e" autocomplete="off"><span id="document-search-count" role="status" aria-live="polite"></span><button type="button" data-search="previous" title="\u4e0a\u4e00\u5904 (Shift+Enter)">\u2191</button><button type="button" data-search="next" title="\u4e0b\u4e00\u5904 (Enter)">\u2193</button><button type="button" data-search="close" aria-label="\u5173\u95ed\u67e5\u627e">\u00d7</button></div><div class="document-search-options"><label><input type="checkbox" id="document-search-case">\u533a\u5206\u5927\u5c0f\u5199</label><label><input type="checkbox" id="document-search-word">\u5168\u5b57\u5339\u914d</label><label><input type="checkbox" id="document-search-regex">\u6b63\u5219</label><button type="button" data-search="toggle" aria-expanded="false">\u66ff\u6362</button></div><p id="document-search-error" class="document-search-error" role="alert" hidden></p><div class="document-search-row" id="document-search-replace-row" hidden><input id="document-search-replacement" aria-label="\u66ff\u6362\u4e3a" placeholder="\u66ff\u6362\u4e3a" autocomplete="off"><button type="button" data-search="replace">\u66ff\u6362</button><button type="button" data-search="all">\u5168\u90e8\u66ff\u6362</button></div>';
    const note = doc.createElement('p'); note.className = 'document-search-note';
    note.textContent = '\u641c\u7d22 Markdown \u6e90\u6587\uff08\u542b\u6807\u8bb0\uff09'; panel.prepend(note);
    doc.body.append(panel);
    const $ = selector => panel.querySelector(selector);
    const query = $('#document-search-query'), replacement = $('#document-search-replacement'), errorNote = $('#document-search-error');
    let matches = createMatchIndex('', ''), index = -1, snapshot = null, busy = false, destroyed = false, priorFocus = null, closeState = null, patternError = '';
    let generation = 0, revealVersion = 0, revealAbort = null, pendingReveal = Promise.resolve(), inputTimer = null;
    function clearInputTimer() {
      if (inputTimer !== null) { clearTimeout(inputTimer); inputTimer = null; }
    }
    function cancelPending() {
      clearInputTimer();
      generation++; revealVersion++;
      revealAbort?.abort(); revealAbort = null;
      patternError = '';
      matches = createMatchIndex('', ''); index = -1; snapshot = null; onMatches(matches, index); // Release old document/index on close, destroy or switch.
    }
    function queueReveal(match, focus = doc.activeElement) {
      revealAbort?.abort();
      const abort = new AbortController(); revealAbort = abort;
      const version = ++revealVersion, expected = getText();
      const savedFocus = focus === query || focus === replacement ? focus : null;
      const selection = savedFocus ? [savedFocus.selectionStart, savedFocus.selectionEnd] : null;
      const isCurrent = () => !abort.signal.aborted && version === revealVersion && !destroyed && !panel.hidden && getText() === expected;
      pendingReveal = pendingReveal.then(async () => {
        if (!isCurrent()) return;
        try {
          await revealMatch(match, { signal: abort.signal, isCurrent });
          if (isCurrent() && savedFocus?.isConnected && !savedFocus.disabled) {
            savedFocus.focus({ preventScroll: true }); savedFocus.setSelectionRange(...selection);
          }
        } catch (error) { if (isCurrent()) onError(error); }
      }).catch(error => { onError(error); });
      return pendingReveal;
    }
    const options = () => ({ matchCase: $('#document-search-case').checked, wholeWord: $('#document-search-word').checked, regex: $('#document-search-regex').checked });
    function render() {
      $('#document-search-count').textContent = query.value && !patternError ? `${index < 0 ? 0 : index + 1} / ${matches.length}` : '0 / 0';
      if (errorNote) { errorNote.textContent = patternError; errorNote.hidden = !patternError; }
      for (const action of ['previous', 'next', 'replace', 'all']) $(`[data-search="${action}"]`).disabled = busy || !!patternError || !matches.length;
      for (const input of panel.querySelectorAll('input')) input.disabled = busy;
      const editable = canEdit();
      for (const action of ['toggle', 'replace', 'all']) $(`[data-search="${action}"]`).disabled = !editable || busy || (action !== 'toggle' && (!!patternError || !matches.length));
      replacement.disabled = !editable || busy;
      replacement.placeholder = $('#document-search-regex').checked ? '\u66ff\u6362\u4e3a\uff08\u652f\u6301 $1\u3001$&\u3001$$\uff09' : '\u66ff\u6362\u4e3a';
      if (!editable) showReplace(false);
      note.textContent = isRendered() ? '\u641c\u7d22\u6e32\u67d3\u6b63\u6587' : ['txt','c','h','json'].includes(getKind()) ? '搜索 '+getKind().toUpperCase()+' 原文' : '\u641c\u7d22 Markdown \u6e90\u6587\uff08\u542b\u6807\u8bb0\uff09';
    }
    function refresh({ reset = false, reveal = false } = {}) {
      if (destroyed || panel.hidden) return;
      const text = getText(), oldStart = matches.get(index)?.start || 0;
      if (reset || snapshot !== text) {
        revealVersion++; revealAbort?.abort();
        patternError = '';
        try {
          matches = createMatchIndex(text, query.value, options());
          snapshot = text;
          index = matches.length ? (reset ? 0 : matches.firstAtOrAfter(oldStart)) : -1;
          if (index < 0 && matches.length) index = matches.length - 1;
        } catch (error) {
          patternError = error?.message || '\u6b63\u5219\u8868\u8fbe\u5f0f\u65e0\u6548\u3002';
          matches = createMatchIndex('', '');
          snapshot = text;
          index = -1;
        }
      }
      render(); onMatches(matches,index);
      if (reveal && index >= 0) return queueReveal(matches.get(index));
    }
    function move(direction) {
      if (busy) return;
      clearInputTimer();
      refresh(); index = nextIndex(matches, index, direction); render(); onMatches(matches,index);
      if (index >= 0) return queueReveal(matches.get(index));
    }
    function showReplace(show) {
      show = show && canEdit();
      $('#document-search-replace-row').hidden = !show;
      $('[data-search="toggle"]').setAttribute('aria-expanded', String(show));
    }
    function open({ replace = false, initialQuery = null } = {}) {
      if (destroyed) return;
      clearInputTimer();
      if (panel.hidden) { priorFocus = doc.activeElement; closeState = null; }
      rememberCloseState();
      if (typeof initialQuery === 'string' && initialQuery.length > 0 && initialQuery.length <= 200 && !/[\r\n]/.test(initialQuery)) {
        query.value = $('#document-search-regex').checked ? initialQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : initialQuery;
      }
      panel.hidden = false; showReplace(replace); query.focus(); query.select(); return refresh({ reset: true, reveal: true });
    }
    function rememberCloseState() { closeState = captureCloseState() ?? closeState; }
    function close() {
      const state = captureCloseState(true) ?? closeState, focus = priorFocus;
      closeState = priorFocus = null;
      cancelPending(); panel.hidden = true;
      if (onClose(state, focus) !== false && focus?.isConnected) focus.focus({ preventScroll: true });
    }
    async function replaceCurrent(all) {
      if (busy || panel.hidden || destroyed || !canEdit()) return;
      clearInputTimer();
      const operationGeneration = generation, focus = doc.activeElement;
      const focusSelection = focus === query || focus === replacement ? [focus.selectionStart, focus.selectionEnd] : null;
      busy = true; render();
      let replacementCount = null;
      try {
        // Mode transitions may change the source representation. Never plan an
        // edit against the text captured before the pending transition settled.
        let waited;
        do { waited = pendingReveal; await waited; } while (waited !== pendingReveal);
        if (generation !== operationGeneration || panel.hidden || destroyed || !canEdit()) return;
        clearInputTimer();
        refresh();
        if ((typeof patternError !== 'undefined' && patternError) || !matches.length) return;
        const plan = all ? replaceAll(snapshot, query.value, replacement.value, options()) : replaceOne(snapshot, query.value, replacement.value, index, options());
        if (!plan.count) return;
        if (plan.text !== snapshot) {
          const applied = await applyTextEdit(plan.text, { selectionStart: plan.selectionStart, selectionEnd: plan.selectionEnd, reason: all ? 'replace-all' : 'replace', isCurrent: () => generation === operationGeneration && !panel.hidden && !destroyed && canEdit() });
          if (applied === false) throw new Error('文档状态已变化，无法完成替换。请重试。');
        }
        if (generation !== operationGeneration || panel.hidden || destroyed || !canEdit()) return;
        snapshot = null; refresh();
        if (!all && matches.length) { index = matches.firstAtOrAfter(plan.selectionEnd); if (index < 0) index = 0; }
        onMatches(matches,index);
        if (index >= 0) await queueReveal(matches.get(index), focus);
        if (all) replacementCount = plan.count;
      } catch (error) { onError(error); }
      finally {
        busy = false;
        if (!destroyed) {
          render();
          if (generation === operationGeneration && !panel.hidden && focusSelection && focus.isConnected) { focus.focus({ preventScroll: true }); focus.setSelectionRange(...focusSelection); }
          if (replacementCount !== null && generation === operationGeneration && !panel.hidden) $('#document-search-count').textContent = '\u5df2\u66ff\u6362 ' + replacementCount + ' \u5904';
        }
      }
    }
    query.addEventListener('input', () => {
      clearInputTimer();
      if (!query.value) {
        refresh({ reset: true, reveal: false });
        return;
      }
      if (options().regex || getText().length > 100000) {
        inputTimer = setTimeout(() => {
          inputTimer = null;
          if (busy || destroyed || panel.hidden) return;
          refresh({ reset: true, reveal: true });
        }, options().regex ? 140 : 90);
        return;
      }
      refresh({ reset: true, reveal: true });
    });
    // Capture the editor selection before a search control can take focus.
    panel.addEventListener('pointerdown', rememberCloseState, true);
    for (const input of [$('#document-search-case'), $('#document-search-word'), $('#document-search-regex')]) input.addEventListener('change', () => { clearInputTimer(); refresh({ reset: true, reveal: true }); });
    panel.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      else if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); if (event.target === replacement) void replaceCurrent(false); else move(event.shiftKey ? -1 : 1); }
    });
    panel.addEventListener('click', event => {
      const action = event.target.closest('[data-search]')?.dataset.search;
      if (action === 'close') close();
      if (action === 'next') move(1);
      if (action === 'previous') move(-1);
      if (action === 'toggle') showReplace($('#document-search-replace-row').hidden);
      if (action === 'replace' || action === 'all') void replaceCurrent(action === 'all');
    });
    return { open, close, refresh, cancelPending, next: () => move(1), previous: () => move(-1),
      replaceCurrent: () => replaceCurrent(false), replaceAll: () => replaceCurrent(true),
      destroy() { cancelPending(); destroyed = true; panel.remove(); }, get isOpen() { return !panel.hidden && !destroyed; } };
  }
  return { findMatches, createMatchIndex, nextIndex, replaceOne, replaceAll, createController };
});
