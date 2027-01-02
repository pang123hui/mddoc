'use strict';
const isRaw = state => ['txt', 'c', 'h', 'json'].includes(state?.kind);
const rawLabel = state => ({ txt: 'TXT 纯文本', c: 'C 原文', h: 'H 原文', json: 'JSON 原文' }[state?.kind] || '原文');
const $ = s => document.querySelector(s), VENDOR_CDN = new URL('vendor', window.location.href).href;
const bootPromise = desktop.bootstrap();

let editor, documentState, cleanText = '', sourceMode = false, loading = false, changedTimer, toastTimer;
let preferences = {}, operation = false, search, palette, editRevision = 0, outlineItems = [], outlineTopLevel = true;
let help, documentSwitcher, commandItems, toolbarLayout, outlineController, sourceNav, mermaidView;
const sessions = new Map();
let tabs = [], session = null, visibleTabId = null;
let composition = null;
const externalPending = new Map(), externalNotices = new Map(), changeRequests = new Set();
const externalRetained = new Map();
let externalUncertain = false;

const lineStatus = {
  changedCount: 0,
  publishSummary({ status: kind, changed = 0, deleted = 0 }) {
    this.changedCount = changed + deleted;
    const summaryEl = $('#line-status-summary');
    const areaEl = $('#editor-area');
    if (areaEl) areaEl.dataset.changed = String(this.changedCount);
    if (!summaryEl) return;
    if (kind === 'dirty' && (changed > 0 || deleted > 0)) {
      const parts = [];
      if (changed > 0) parts.push(`${changed} 行已改`);
      if (deleted > 0) parts.push(`${deleted} 处删除`);
      summaryEl.textContent = parts.join(' · ');
    } else {
      summaryEl.textContent = '';
    }
  },
  remember(savedText) {
    editor?.setLineStatusSaved?.(savedText === undefined ? null : savedText);
  },
  schedule() {},
  pause() {},
  connect() {},
  forget() {},
};

const externalSync = MdDocExternalSync.create({
  $,
  doc: document,
  getEditor: () => editor,
  getSession: () => session,
  getSessions: () => sessions,
  getTabs: () => tabs,
  getDocumentState: () => documentState,
  setDocumentState: next => { documentState = next; },
  setTabs: next => { tabs = next; },
  getCleanText: () => cleanText,
  getSourceMode: () => sourceMode,
  getLoading: () => loading,
  setLoading: v => { loading = v; },
  getOperation: () => operation,
  setOperation: v => { operation = v; },
  getComposition: () => composition,
  setUncertain: v => { externalUncertain = v; },
  clearPendingTimers: () => { clearTimeout(changedTimer); },
  changeRequests,
  setEditLocked,
  captureEdit,
  syncCommitted,
  captureSelection,
  applyExternalDocument,
  restoreExternalSnapshot,
  restoreExternalView,
  renderTabs,
  toast,
  desktop,
  pending: externalPending,
  notices: externalNotices,
  retained: externalRetained,
});

const queueExternalChange = event => externalSync.queueExternalChange(event);
const scheduleExternalChanges = () => externalSync.scheduleExternalChanges();
const retainExternalVersion = () => externalSync.retainExternalVersion();
const renderExternalNotice = () => externalSync.renderExternalNotice();
const drainExternalChanges = () => externalSync.drainExternalChanges();
const reloadExternal = (event, discard) => externalSync.reloadExternal(event, discard);
desktop.onExternalChange(queueExternalChange);

function applyExternalDocument(state, owner, view, focused) {
  const active = owner === session;
  const text = state.text.replace(/\r\n?/g, '\n');
  owner.state = { ...state };
  owner.history = MdDocHistory.create(text, { maxBytes: 2 * 1024 * 1024 });
  owner.cleanText = text;
  owner.view = view;
  if (!active) return;
  loading = true;
  editRevision++;
  clearTimeout(changedTimer);
  search?.cancelPending?.();
  statistics.cancel();
  documentState = owner.state;
  cleanText = text;
  sourceMode = isRaw(state) || sourceMode;
  editor.setRawMode(isRaw(state), state.kind);
  editor.setSourceMode(sourceMode);
  editor.setImageBase(isRaw(state) ? '' : state.imageBase);
  editor.setValue(text);
  $('#filename').textContent = state.name;
  $('#filepath').textContent = state.path || '';
  $('#filepath').title = state.path || '';
  $('#eol').textContent = state.eol;
  outlineController?.clearKey();
  updateMode();
  loading = false;
  status(text);
  outline();
  historyIcons();
  search?.refresh();
  lineStatus.remember(cleanText);
  restoreExternalView(view, focused);
  sourceNav?.updateCursor();
}

function restoreExternalView(view, focused) {
  if (focused?.closest('#editor-area') && editor?.element?.contains(focused)) {
    restoreSelection(view);
    return;
  }
  if (editor?.scrollDOM && typeof view?.scroll === 'number') {
    editor.scrollDOM.scrollTop = view.scroll;
  }
}

function restoreExternalSnapshot(old, focused) {
  const owner = old.owner;
  Object.assign(owner, {
    state: old.state,
    history: old.history,
    cleanText: old.cleanText,
    view: old.view,
    mode: old.mode,
  });
  if (owner === session) {
    documentState = old.state;
    cleanText = old.cleanText;
    sourceMode = old.mode;
    loading = true;
    editRevision++;
    editor.setRawMode(isRaw(old.state), old.state.kind);
    editor.setSourceMode(sourceMode);
    editor.setImageBase(isRaw(old.state) ? '' : old.state.imageBase);
    editor.setValue(old.history.text);
    updateMode();
    $('#filename').textContent = old.state.name;
    $('#eol').textContent = old.state.eol;
    loading = false;
    status(old.history.text);
    outline();
    historyIcons();
    search?.refresh();
    lineStatus.remember(cleanText);
    restoreExternalView(old.view, focused);
  }
}

function captureSelection() {
  if (!editor) return { start: 0, end: 0, anchor: 0, head: 0, direction: 'forward', scroll: 0 };
  return editor.getSelection();
}

function restoreSelection(view) {
  if (!view || !editor) return;
  const anchor = view.anchor ?? view.start ?? 0;
  const head = view.head ?? view.end ?? anchor;
  editor.setSelection(anchor, head, typeof view.scroll === 'number' ? view.scroll : null);
  editor.focus(true);
  sourceNav?.updateCursor();
}

function historyIcons() {
  toolbarLayout?.setHistoryState?.({
    canUndo: !!session?.history.canUndo,
    canRedo: !!session?.history.canRedo,
  });
}

function captureEdit(value, group = false, delta = null) {
  if (!session || loading || composition || documentState?.readOnly) return;
  const text = typeof value === 'string' ? value : current();
  session.history.record(text, captureSelection(), group, delta);
  documentState.dirty = cleanText === null || session.history.text !== cleanText;
  historyIcons();
}

function renderTabs(reveal = false) {
  renderExternalNotice();
  if (externalPending.size) scheduleExternalChanges();
  const bar = $('#document-tabs');
  const rows = [...bar.querySelectorAll('.document-tab')];
  const sameOrder =
    !!bar.querySelector('.tab-new') &&
    rows.length === tabs.length &&
    rows.every((row, i) => row.dataset.documentId === tabs[i].id);
  if (sameOrder) {
    rows.forEach((row, i) => {
      const tab = tabs[i];
      const state = sessions.get(tab.id)?.state || tab;
      const active = tab.id === documentState.id;
      const b = row.querySelector('.tab-select');
      const close = row.querySelector('.tab-close');
      const label = (state.dirty ? '● ' : '') + state.name;
      row.classList.toggle('active', active);
      if (b) {
        b.setAttribute('aria-selected', String(active));
        if (b.textContent !== label) b.textContent = label;
        const tip = state.path || state.name;
        if (b.title !== tip) b.title = tip;
      }
      if (close) {
        const cTitle = '关闭 ' + state.name;
        if (close.title !== cTitle) {
          close.title = cTitle;
          close.setAttribute('aria-label', cTitle);
        }
      }
    });
  } else {
    bar.replaceChildren();
    for (const tab of tabs) {
      const state = sessions.get(tab.id)?.state || tab;
      const row = document.createElement('div');
      row.className = 'document-tab';
      row.dataset.documentId = tab.id;
      row.classList.toggle('active', tab.id === documentState.id);
      row.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
      row.addEventListener('auxclick', e => { if (e.button === 1) { e.preventDefault(); closeTab(tab.id); } });
      row.addEventListener('contextmenu', e => {
        if (composition && !composition.ended) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        desktop.showTabMenu?.(tab.id).catch(err => toast(err.message, true));
      });
      const b = document.createElement('button');
      b.className = 'tab-select';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(tab.id === documentState.id));
      b.textContent = (state.dirty ? '● ' : '') + state.name;
      b.title = state.path || state.name;
      b.onclick = () => switchTab(tab.id);
      const close = document.createElement('button');
      close.className = 'tab-close';
      close.textContent = '×';
      close.title = '关闭 ' + state.name;
      close.setAttribute('aria-label', close.title);
      close.onclick = () => closeTab(tab.id);
      row.append(b, close);
      bar.append(row);
    }
    const add = document.createElement('button');
    add.className = 'tab-new';
    add.textContent = '+';
    add.title = '新建文档 Ctrl+N';
    add.onclick = () => command('new');
    bar.append(add);
  }
  if (reveal || visibleTabId !== documentState.id) {
    bar.querySelector('.document-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  visibleTabId = documentState.id;
  documentSwitcher?.setCommands(
    tabs.map(tab => ({
      id: tab.id,
      label: (tab.dirty ? '● ' : '') + tab.name,
      keywords: tab.path || '',
      run: () => switchTab(tab.id),
    }))
  );
}

function setEditLocked(locked) {
  if (locked) {
    hideLinkHint();
    if (typeof mermaidView !== 'undefined') mermaidView?.hideOverlay?.();
  }
  const ro = locked || !!documentState?.readOnly;
  editor?.setReadOnly?.(ro);
  toolbarLayout?.setLocked?.(ro);
  $('#editor-area').toggleAttribute('data-busy', locked);
  $('#editor-area').setAttribute('aria-busy', String(locked));
}

function rememberSession() {
  if (!session) return;
  session.state = { ...documentState };
  session.mode = sourceMode;
  session.view = captureSelection();
  session.cleanText = cleanText;
  session.history.boundary();
}

async function switchTab(id) {
  if (id === documentState.id) return;
  await run(async () => {
    await flush();
    rememberSession();
    await loadDocument(await desktop.activate(id));
  });
}

async function closeTab(id = documentState.id) {
  await run(async () => {
    await flush();
    rememberSession();
    const result = await desktop.closeDocument(id);
    if (!result || result.busy) return;
    tabs = result.tabs;
    if (result.canceled) { renderTabs(); return; }
    sessions.delete(id);
    externalSync.forgetDocument(id);
    await loadDocument(result);
  });
}

async function closeOtherTabs(keepId = documentState.id) {
  await run(async () => {
    await flush();
    rememberSession();
    const result = await desktop.closeOtherDocuments(keepId);
    if (!result || result.busy) return;
    tabs = result.tabs;
    for (const closedId of result.closedIds || []) {
      sessions.delete(closedId);
      externalSync.forgetDocument(closedId);
    }
    if (result.closedIds?.length) {
      if (documentState.id !== result.id) await loadDocument(result);
      else {
        documentState = { ...result };
        session.state = documentState;
        renderTabs();
      }
    } else {
      renderTabs();
    }
  });
}

async function historyStep(direction) {
  if (loading || operation || !session || documentState?.readOnly || (composition && !composition.ended)) return;
  if (composition) await settleComposition();
  captureEdit();
  session.history.boundary();
  const result = session.history[direction]();
  if (!result) return;
  loading = true;
  editRevision++;
  editor.setValue(result.text);
  loading = false;
  restoreSelection(result.selection);
  documentState.dirty = cleanText === null || session.history.text !== cleanText;
  historyIcons();
  status(session.history.text);
  outline();
  search?.refresh();
  await flush();
}

const compositionGuard = MdDocCompositionGuard.create({
  doc: document,
  getComposition: () => composition,
  setComposition: v => { composition = v; },
  getSession: () => session,
  getLoading: () => loading,
  getSourceMode: () => sourceMode,
  getDocumentState: () => documentState,
  captureEdit,
  captureSelection,
  syncCommitted,
  onInput,
  clearChangedTimer: () => clearTimeout(changedTimer),
  toast,
});
function finishComposition(pending) { compositionGuard.finish(pending); }
function startComposition(e) { compositionGuard.start(e); }
function endComposition(e) { compositionGuard.end(e); }
function settleComposition() { return compositionGuard.settle(); }
function guardCompositionControl(e) { compositionGuard.guardControl(e); }
function historyAction(direction) { return historyStep(direction).catch(error => toast(error.message || String(error), true)); }

function installHistory() {
  for (const type of ['pointerdown', 'mousedown', 'click', 'contextmenu']) {
    document.addEventListener(type, guardCompositionControl, true);
  }
  document.addEventListener('compositionstart', startComposition, true);
  document.addEventListener('compositionend', endComposition, true);
  document.addEventListener('beforeinput', e => {
    if (!e.target.closest('#editor-area')) return;
    if (documentState?.readOnly) { e.preventDefault(); return; }
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
      e.preventDefault();
      historyAction(e.inputType === 'historyUndo' ? 'undo' : 'redo');
    } else {
      if (composition?.ended && !e.isComposing && !/Composition/.test(e.inputType || '')) {
        finishComposition(composition);
      }
      if (!composition) session?.history.select(captureSelection());
    }
  }, true);
}

function toast(message, error = false) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').style.background = error ? '#8a493c' : '';
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, error ? 6500 : 3200);
}

function current() {
  return editor ? editor.getValue() : '';
}

async function flush() {
  if (!documentState || loading) return;
  if (composition) await settleComposition();
  clearTimeout(changedTimer);
  if (documentState.readOnly) {
    await syncCommitted();
    return;
  }
  const live = current();
  captureEdit(live);
  await syncCommitted(live);
}

async function syncCommitted(live = session.history.text) {
  const state = documentState;
  const revision = editRevision;
  const text = session.history.text;
  const dirty = state.readOnly ? state.dirty : cleanText === null || text !== cleanText;
  const request = desktop.change(state.id, state.readOnly ? state.text : dirty ? text : state.text, dirty, state.generation || 0);
  changeRequests.add(request);
  let accepted;
  try {
    accepted = await request;
  } finally {
    changeRequests.delete(request);
  }
  if (!accepted) throw Error('文档标签已关闭，无法同步草稿。');
  if (documentState.id !== state.id) return;
  if (editRevision === revision) {
    documentState.dirty = dirty;
    status(live);
  }
}

const rawAssist = MdDocRawAssist.create({
  getState: () => documentState,
  getText: () => current(),
  onError: e => toast(e.message, true),
  onJumpError: loc => sourceNav?.jumpTo(loc),
});

const statistics = MdDocStatistics.create({
  publish(chars, owner) {
    if (owner !== documentState?.id) return;
    $('#count').textContent = chars.toLocaleString() + ' 字符';
    $('#reading-time').textContent = Math.max(1, Math.ceil(chars / 500)) + ' 分钟阅读';
  },
});

window.addEventListener('pagehide', () => {
  statistics.cancel();
  rawAssist.dispose();
  externalSync.dispose();
  chromeLayout.dispose();
  outlineController?.dispose();
  sourceNav?.dispose();
  mermaidView?.dispose();
  editor?.destroy?.();
  clearTimeout(launchTimer);
  clearTimeout(recentCollapseTimer);
});

function status(text = current()) {
  if (session) session.state = documentState;
  const tab = tabs.find(t => t.id === documentState.id);
  if (tab && tab.dirty !== documentState.dirty) {
    tab.dirty = documentState.dirty;
    renderTabs();
  }
  $('#dirty-dot').hidden = !documentState.dirty;
  $('#save-state').textContent = documentState.dirty
    ? '有未保存的修改'
    : documentState.path ? '已保存到本地' : '本地文档 · 尚未保存';
  statistics.update(text, documentState.id);
  rawAssist.update(documentState, text);
  sourceNav?.updateCursor();
}

function onInput(value, delta = null) {
  if (loading || composition) return;
  if (documentState?.readOnly) {
    editor.setValue(session.history.text);
    return;
  }
  editRevision++;
  const text = typeof value === 'string' ? value : current();
  captureEdit(text, true, delta);
  status(text);
  search?.refresh();
  clearTimeout(changedTimer);
  changedTimer = setTimeout(() => {
    flush().catch(e => toast(e.message, true));
    outline();
  }, 250);
}

outlineController = MdDocOutline.create({
  nav: $('#outline'),
  filterWrap: $('#outline-filter-wrap'),
  filterInput: $('#outline-filter'),
  filterClear: $('#outline-filter-clear'),
  getEditor: () => editor,
  getText: () => current(),
  isSource: () => sourceMode,
  isRaw: () => isRaw(documentState),
  getRawLabel: () => rawLabel(documentState),
  getDocumentId: () => documentState?.id || '',
  getDocumentKind: () => documentState?.kind || 'markdown',
  revealSourceRange: (start, end) => revealSourceRange(start, end),
  focusEditor: ({ preventScroll = false } = {}) => { editor?.focus(preventScroll); },
  onStateChange: state => {
    const itemsChanged = state.items !== outlineItems;
    outlineItems = state.items;
    outlineTopLevel = state.topLevel;
    if (itemsChanged) editor?.setTocHeadings?.(state.items);
  },
});
function outline() { outlineController.refresh(); }
function setActiveOutline(index) { outlineController.setActive(index); }
function updateActiveOutline(fromScroll) { outlineController.updateActive(fromScroll === true); }

function selectedSearchQuery() {
  if (!editor || document.activeElement?.closest('#document-search')) return null;
  const sel = editor.getSelection();
  if (sel.start === sel.end) return null;
  const text = current().slice(sel.start, sel.end);
  return text && text.length <= 200 && !/[\r\n]/.test(text) ? text : null;
}

function captureSearchCloseState() {
  if (loading || operation || composition || !session || !editor) return null;
  return { id: documentState.id, revision: editRevision, sel: captureSelection() };
}

function focusAfterSearch(state, previous) {
  if (previous?.isConnected && previous !== document.body && !previous.closest('#editor-area')) return;
  if (
    !loading &&
    !operation &&
    !composition &&
    state?.id === documentState.id &&
    (typeof editor?.isSelectionVisible !== 'function' || editor.isSelectionVisible())
  ) {
    editor?.focus(true);
    return false;
  }
  $('[data-action=find]')?.focus({ preventScroll: true });
  return false;
}

function revealSourceRange(start, end) {
  if (!editor) return;
  editor.revealRange(start, end, { select: true, align: 'center' });
  updateActiveOutline();
}

async function revealMatch(match, context) {
  if (context && !context.isCurrent()) return;
  const focused = document.activeElement;
  editor.revealRange(match.start, match.end, { select: true, align: 'center' });
  if (focused?.closest('#document-search')) focused.focus({ preventScroll: true });
}

async function applyTextEdit(nextText, options = {}) {
  if (documentState?.readOnly) throw Error(documentState.readOnlyReason || '此文档为只读。');
  if (loading || operation) throw Error('请等待当前操作完成。');
  if (composition) throw Error('请先完成当前输入，再执行替换。');
  if (options.isCurrent && !options.isCurrent()) return false;
  captureEdit();
  if (session.history.text === nextText) return;
  const owner = session, id = documentState.id, generation = documentState.generation || 0;
  const revision = editRevision, before = current();
  await desktop.preflightEdit(id, nextText, generation);
  if (
    (options.isCurrent && !options.isCurrent()) ||
    session !== owner ||
    documentState.id !== id ||
    (documentState.generation || 0) !== generation ||
    editRevision !== revision ||
    loading || operation || composition || documentState.readOnly ||
    current() !== before
  ) {
    throw Error('文档状态已变化，未执行替换。请重试。');
  }
  session.history.boundary();
  session.history.select(captureSelection());
  loading = true;
  editRevision++;
  editor.setValue(nextText);
  editor.setSelection(options.selectionStart || 0, options.selectionEnd || 0);
  loading = false;
  captureEdit(nextText);
  status(session.history.text);
  outline();
  search?.refresh();
  await flush();
  session.history.boundary();
}

async function acceptSavedDocument(state) {
  if (state.id !== documentState.id) return;
  if (typeof externalSync !== 'undefined' && typeof externalSync.forgetDocument === 'function') {
    externalSync.forgetDocument(state.id);
  } else {
    externalNotices.delete(state.id);
    externalPending.delete(state.id);
    externalRetained.delete(state.id);
  }
  documentState = { ...state };
  tabs = state.tabs || tabs;
  cleanText = state.text.replace(/\r\n?/g, '\n');
  session.cleanText = cleanText;
  session.history.boundary();
  if (!isRaw(state)) editor.setImageBase(state.imageBase);
  $('#filename').textContent = state.name;
  $('#filepath').textContent = state.path || '';
  $('#filepath').title = state.path || '';
  $('#eol').textContent = state.eol;
  updateMode();
  lineStatus.remember(cleanText);
  await flush();
  preferences = await desktop.refreshPreferences();
  if (typeof syncPdfPrefInputs === 'function') syncPdfPrefInputs();
  renderRecent();
  renderTabs();
}

async function loadDocument(state) {
  if (!state || state.busy || state.canceled) return;
  search?.cancelPending?.();
  if (typeof sourceNav !== 'undefined') sourceNav?.closeDialog?.(false);
  if (state.id === documentState?.id && session) {
    tabs = state.tabs || tabs;
    documentState = { ...state };
    session.state = documentState;
    updateMode();
    renderTabs();
    return;
  }
  if (session) rememberSession();
  if (typeof outlineController !== 'undefined') {
    outlineController?.resetFilter();
    outlineController?.clearKey();
  }
  statistics.cancel();
  loading = true;
  editRevision++;
  clearTimeout(changedTimer);
  documentState = { ...state };
  tabs = state.tabs || tabs;
  const existing = sessions.get(state.id);
  if (existing) {
    session = existing;
  } else {
    const normalized = state.text.replace(/\r\n?/g, '\n');
    session = {
      history: MdDocHistory.create(normalized, { maxBytes: 2 * 1024 * 1024 }),
      state: documentState,
      cleanText: state.dirty ? null : normalized,
      mode: isRaw(state),
    };
  }
  sessions.set(state.id, session);
  session.state = documentState;
  const text = session.history.text;
  sourceMode = isRaw(state) || (existing ? !!session.mode : false);
  cleanText = session.cleanText;

  editor.setRawMode(isRaw(state), state.kind);
  editor.setSourceMode(sourceMode);
  editor.setImageBase(isRaw(state) ? '' : state.imageBase);
  editor.setValue(text);
  lineStatus.remember(cleanText);

  updateMode();
  $('#filename').textContent = state.name;
  $('#filepath').textContent = state.path || '开始一份新文档';
  $('#filepath').title = state.path || '';
  $('#eol').textContent = state.eol;
  loading = false;
  status(session.history.text);
  outline();
  applyReadingPreferences();
  renderRecent();
  renderTabs();
  historyIcons();
  search?.refresh();
  if (existing && session.view) restoreSelection(session.view);
  if (typeof sourceNav !== 'undefined') sourceNav?.updateCursor();
  if (state.openWarning) toast(state.openWarning, true);
}

function updateMode() {
  hideLinkHint();
  if (typeof mermaidView !== 'undefined') mermaidView?.hideOverlay?.();
  const txt = isRaw(documentState);
  const readOnly = !!documentState?.readOnly;
  $('#rich-mode').hidden = txt;
  $('#rich-mode').disabled = txt;
  $('#source-mode').textContent = txt ? rawLabel(documentState) : 'Markdown 源码';
  $('#rich-mode').classList.toggle('active', !sourceMode);
  $('#source-mode').classList.toggle('active', sourceMode);
  $('#mode-label').textContent = txt
    ? rawLabel(documentState) + (readOnly ? ' · 只读' : '')
    : sourceMode ? 'Markdown 源码' : '即时渲染';
  $('#rich-mode').setAttribute('aria-pressed', String(!sourceMode));
  $('#source-mode').setAttribute('aria-pressed', String(sourceMode));
  $('#export-toggle').disabled = txt;
  $('#export-toggle').closest('.export-wrap').hidden = txt;
  if (txt) $('#export-menu').hidden = true;
  const notice = $('#document-readonly');
  notice.hidden = !readOnly;
  notice.textContent = readOnly
    ? documentState.readOnlyReason || '为保留原始字节，此原文文档仅供查看、查找、复制和保存。'
    : '';
  toolbarLayout?.setPlainText(txt);
  toolbarLayout?.setSource(sourceMode);
  setEditLocked(operation);
  if (typeof sourceNav !== 'undefined') sourceNav?.updateCursor();
}

const chromeLayout = MdDocChromeLayout.create({
  $,
  doc: document,
  win: window,
  getPreferences: () => preferences,
  savePreferences: patch => desktop.preferences(patch),
  scheduleLineStatus: () => {},
  onLayoutChange: () => toolbarLayout?.refresh(),
  onError: e => toast(e.message, true),
  hideLinkHint,
});
function applyReadingPreferences() { chromeLayout.applyReadingPreferences(); }
function applyChromePreferences() { chromeLayout.applyChromePreferences(); }
function updateSidebarToggleState() { chromeLayout.updateSidebarToggleState(); }
function toggleSidebar(force) { return chromeLayout.toggleSidebar(force); }
function toggleHeaderCollapsed(force) { return chromeLayout.toggleHeaderCollapsed(force); }
function installSidebarResizer() { chromeLayout.installSidebarResizer(); }
function changeReading(changes) { return chromeLayout.changeReading(changes); }

let recentExpanded = false, recentHovered = false, recentCollapseTimer = null;
function syncRecentPanel() {
  const section = $('#recent-section'), toggle = $('#recent-toggle'), list = $('#recent'), clearBtn = $('#clear-recent');
  const hasItems = (preferences.recent || []).slice(0, 10).length > 0;
  if (section) section.dataset.expanded = String(recentExpanded);
  if (toggle) {
    toggle.setAttribute('aria-expanded', String(recentExpanded));
    toggle.title = recentExpanded ? '点击折叠最近打开' : '点击展开最近打开';
  }
  if (list) list.hidden = !recentExpanded;
  if (clearBtn) clearBtn.hidden = !recentExpanded || !hasItems;
}
function setRecentExpanded(next) {
  clearTimeout(recentCollapseTimer);
  recentCollapseTimer = null;
  recentExpanded = !!next;
  if (!recentExpanded) recentHovered = false;
  syncRecentPanel();
}
function scheduleRecentCollapse() {
  clearTimeout(recentCollapseTimer);
  if (!recentExpanded) return;
  recentCollapseTimer = setTimeout(() => {
    recentCollapseTimer = null;
    if (!recentHovered) setRecentExpanded(false);
  }, 120);
}
function renderRecent() {
  const container = $('#recent'), recent = (preferences.recent || []).slice(0, 10);
  container.replaceChildren();
  if (!recent.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = '暂无最近打开记录。';
    container.append(empty);
  }
  recent.forEach((file, i) => {
    const b = document.createElement('button');
    b.textContent = '↗  ' + file.split(/[\\/]/).pop();
    b.title = file;
    b.onclick = () =>
      run(async () => {
        setRecentExpanded(false);
        await flush();
        const result = await desktop.open(i);
        if (result?.missingRecent) {
          if (result.preferences) {
            preferences = result.preferences;
            if (typeof syncPdfPrefInputs === 'function') syncPdfPrefInputs();
          }
          renderRecent();
          toast('原文件已不存在，已从最近打开列表移除。', true);
          return;
        }
        await loadDocument(result);
      });
    container.append(b);
  });
  syncRecentPanel();
}

async function toggleSource(force) {
  if (loading || operation || isRaw(documentState)) return;
  const next = typeof force === 'boolean' ? force : !sourceMode;
  if (next === sourceMode) return;
  operation = true;
  let locked = false;
  try {
    if (composition) await settleComposition();
    setEditLocked(true);
    locked = true;
    await flush();
    session.history.boundary();
    const sel = captureSelection();
    sourceMode = next;
    session.mode = next;
    editor.setSourceMode(next);
    if (typeof outlineController !== 'undefined') outlineController?.clearKey();
    updateMode();
    search?.cancelPending();
    search?.refresh();
    restoreSelection(sel);
    outline();
    status(session.history.text);
    historyIcons();
  } finally {
    operation = false;
    if (locked) {
      setEditLocked(false);
      editor?.focus(true);
    }
  }
}

function captureOperationView() {
  const active = document.activeElement;
  return session && active?.closest('#editor-area')
    ? { owner: session, mode: sourceMode, text: session.history.text, view: captureSelection() }
    : null;
}

function restoreOperationView(origin) {
  if (origin && session === origin.owner && sourceMode === origin.mode && session.history.text === origin.text) {
    restoreSelection(origin.view);
  }
}

async function run(action) {
  if (operation) {
    toast(
      externalUncertain
        ? '加载确认尚未完成，当前操作未执行。请先点击“重试恢复”。'
        : '正在处理上一个操作，当前操作未执行。请稍后重试。',
      true
    );
    return;
  }
  operation = true;
  let origin, locked = false;
  try {
    if (composition) await settleComposition();
    origin = captureOperationView();
    setEditLocked(true);
    locked = true;
    await action();
  } catch (e) {
    toast(e.message || String(e), true);
  } finally {
    operation = false;
    if (locked) setEditLocked(false);
    restoreOperationView(origin);
  }
}

async function insert(markdown, internal = false) {
  if (isRaw(documentState) || documentState?.readOnly || composition) return;
  if (loading || (operation && !internal)) return;
  session.history.boundary();
  session.history.select(captureSelection());
  editor.insertValue(markdown, { internal });
  editor.focus();
  if (current() !== session.history.text) onInput();
}

function insertDiagram() {
  if (loading || operation || composition || isRaw(documentState) || documentState?.readOnly) return;
  captureEdit();
  session.history.boundary();
  session.history.select(captureSelection());
  const markdown = '\n```mermaid\nflowchart LR\n    A[开始] --> B{条件}\n    B -->|满足| C[执行]\n    B -->|不满足| D[等待]\n```\n';
  const sel = captureSelection();
  const plan = MdDocEditorTools.blockInsertion(current(), sel.start, sel.end, markdown);
  loading = true;
  editRevision++;
  editor.setValue(plan.text);
  editor.setSelection(plan.start, plan.end);
  loading = false;
  editor.focus();
  onInput(plan.text);
  session.history.boundary();
}

async function imageFiles(files) {
  if (isRaw(documentState)) throw Error('原文文档不支持插入图片。');
  if (!documentState.path) {
    toast('请先保存文档，再粘贴或插入图片。', true);
    return;
  }
  const items = [];
  for (const file of [...files].slice(0, 20)) {
    if (!file.type.startsWith('image/')) continue;
    if (file.size > 24 * 1024 * 1024) throw Error('单张图片不能超过 24 MB。');
    items.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  }
  if (!items.length) return;
  const results = await desktop.importImages(items, documentState.id);
  if (results?.busy) throw Error('正在处理文档，请稍后重试。');
  if (Array.isArray(results) && results.length) {
    await insert(results.map(r => '\n' + r.markdown + '\n').join(''), true);
    toast('图片已归档到文档旁的 .assets 文件夹');
  }
}

function theme(value) {
  const dark = value === 'dark';
  document.body.classList.toggle('dark', dark);
  preferences.theme = value;
  editor?.setDark?.(dark);
}

const exportPipeline = MdDocExport.create({
  cdn: VENDOR_CDN,
  getDocumentState: () => documentState,
  getCurrentText: () => current(),
  isRaw,
  invokeCssForExport: (...args) => cssForExport(...args),
});
async function cssForExport(includeMath = false) { return exportPipeline.cssForExport(includeMath); }
async function prepareExport() {
  if (isRaw(documentState)) throw Error('原文文档不支持 Markdown 导出。');
  return exportPipeline.prepareExport();
}

let linkHint, hintedLink;
function hideLinkHint() {
  hintedLink = null;
  if (linkHint) linkHint.hidden = true;
}
function installLinkHint() {
  const area = $('#editor-area');
  const findLink = target => target?.closest?.('#editor [data-mddoc-href], #editor a[href]');
  area.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch' || sourceMode || loading || operation) return;
    const link = findLink(event.target);
    if (!link || link === hintedLink) return;
    hideLinkHint();
    const href = link.getAttribute('data-mddoc-href') ?? link.getAttribute('href');
    if (!href || href.startsWith('#')) return;
    let relative;
    try { relative = decodeURIComponent(href); } catch { return; }
    const web = /^https?:\/\//i.test(href);
    const local = !!documentState?.path && !/^[\\/]|[\\:?#]/.test(href) && /\.(?:md|markdown|mdown|html?)$/i.test(relative);
    if (!web && !local) return;
    if (!linkHint) {
      linkHint = document.createElement('div');
      linkHint.id = 'link-open-hint';
      linkHint.setAttribute('aria-hidden', 'true');
      linkHint.textContent = 'Ctrl + 单击打开';
      document.body.append(linkHint);
    }
    hintedLink = link;
    linkHint.style.left = Math.max(6, Math.min(event.clientX + 12, window.innerWidth - 146)) + 'px';
    linkHint.style.top = Math.max(6, Math.min(event.clientY + 20, window.innerHeight - 38)) + 'px';
    linkHint.hidden = false;
  }, true);
  area.addEventListener('pointerout', event => {
    if (hintedLink && findLink(event.target) === hintedLink && findLink(event.relatedTarget) !== hintedLink) hideLinkHint();
  }, true);
  area.addEventListener('pointerleave', hideLinkHint);
  area.addEventListener('scroll', hideLinkHint, { capture: true, passive: true });
  window.addEventListener('blur', hideLinkHint);
  window.addEventListener('resize', hideLinkHint);
}

// Native launch requests wait for the same edit/transition lock as in-app opening.
let launchPending = false, launchDraining = false, launchTimer = null;
function scheduleLaunchOpen() {
  launchPending = true;
  if (launchTimer !== null || launchDraining) return;
  launchTimer = setTimeout(drainLaunchOpen, 100);
}
async function drainLaunchOpen() {
  launchTimer = null;
  if (!launchPending || launchDraining) return;
  if (!window.appReady || !session || operation || loading || composition || externalUncertain) {
    scheduleLaunchOpen();
    return;
  }
  launchDraining = true;
  let entered = false, failed = false, again = false;
  if (typeof desktop.hasPendingLaunch === 'function') {
    launchPending = false;
    let pending;
    try { pending = await desktop.hasPendingLaunch(); }
    catch (error) { launchDraining = false; launchPending = true; toast(error.message || String(error), true); return; }
    if (!pending || operation || loading || composition || externalUncertain) {
      launchDraining = false;
      if (pending || launchPending) scheduleLaunchOpen();
      return;
    }
  }
  await run(async () => {
    entered = true;
    launchPending = false;
    try {
      await flush();
      rememberSession();
      const result = await desktop.openLaunch();
      if (result?.busy) { again = true; return; }
      if (result?.document) await loadDocument(result.document);
      if (result?.errors?.length) toast(result.errors.join('\n'), true);
      again = !!result?.pending;
    } catch (error) {
      failed = true;
      launchPending = true;
      throw error;
    }
  });
  launchDraining = false;
  if (!failed && (!entered || again || launchPending)) scheduleLaunchOpen();
}
// End native launch requests.

let themeSeq = 0, confirmedTheme = null, confirmedThemeSeq = 0;
async function command(id) {
  if (id === 'open-launch') { scheduleLaunchOpen(); return; }
  if (isRaw(documentState) && (id === 'copy-document' || id.startsWith('export-'))) {
    throw Error('原文文档不支持此 Markdown 功能。');
  }
  if (id === 'flush') { await flush(); return; }
  if (id === 'close-flush') {
    let handedOff = false;
    await run(async () => {
      if (session && !loading) { await flush(); rememberSession(); }
      const result = await desktop.closeReady();
      if (!result?.busy) handedOff = true;
      if (result?.tabs && session) {
        tabs = result.tabs;
        for (const saved of result.documents || []) {
          const cached = sessions.get(saved.id);
          if (cached && !saved.dirty) {
            externalSync.forgetDocument(saved.id);
            cached.cleanText = saved.text.replace(/\r\n?/g, '\n');
            cached.state = saved;
            if (saved.id === documentState.id) {
              documentState = saved;
              cleanText = cached.cleanText;
              $('#filename').textContent = saved.name;
              $('#filepath').textContent = saved.path || '';
              $('#filepath').title = saved.path || '';
              $('#eol').textContent = saved.eol;
            }
          }
        }
        lineStatus.remember(cleanText);
        renderTabs();
        status(session.history.text);
      }
      if (result?.error) toast(result.error, true);
    });
    if (!handedOff) await desktop.closeCancel?.().catch(() => {});
    return;
  }
  if (id === 'recovery-error') { toast('草稿写入失败。请立即保存文档并检查磁盘空间。', true); return; }
  if (id === 'drop-unsupported') {
    toast('仅支持拖入本地 Markdown / TXT / C / H / JSON 文档或常用栅格图片。', true);
    return;
  }
  if (id === 'fullscreen') {
    await desktop.toggleFullscreen?.();
    return;
  }
  if (id === 'undo' || id === 'redo') {
    if (document.activeElement?.closest('dialog,#document-search')) { document.execCommand(id); return; }
    await historyStep(id);
    return;
  }
  if (id === 'close-tab') { if (session) await closeTab(); return; }
  if (id === 'close-other-tabs') { if (session) await closeOtherTabs(); return; }
  if (id === 'next-tab' || id === 'previous-tab') {
    if (!tabs.length) return;
    const index = tabs.findIndex(t => t.id === documentState?.id);
    await switchTab(tabs[(Math.max(0, index) + (id === 'next-tab' ? 1 : tabs.length - 1)) % tabs.length].id);
    return;
  }
  if (id === 'switch-document') { documentSwitcher?.open(); return; }
  if (id === 'jump-heading') {
    if (!palette || !session) return;
    if (isRaw(documentState)) { toast(rawLabel(documentState) + '不生成 Markdown 大纲。', true); return; }
    outline();
    const items = typeof outlineController !== 'undefined' ? outlineController.jumpCommands() : [];
    if (!items.length) { toast('当前文档没有标题。'); return; }
    palette.setCommands(items);
    palette.open({
      title: '跳转到标题',
      placeholder: '搜索标题关键词或层级（如 H2）…',
      ariaLabel: '搜索标题',
      listLabel: '文档标题',
      unitLabel: '个匹配标题',
      emptyText: '没有匹配的标题',
    });
    return;
  }
  if (id === 'goto-line') {
    if (typeof sourceNav === 'undefined' || !sourceNav || !session) return;
    if (!sourceMode) { await toggleSource(true); if (!sourceMode) return; }
    sourceNav.openGotoLine();
    return;
  }
  if (id === 'focus') { document.body.classList.toggle('focus'); return; }
  if (id === 'toggle-sidebar') { await toggleSidebar(); return; }
  if (id === 'toggle-header') { await toggleHeaderCollapsed(); return; }
  if (id === 'find' || id === 'replace') {
    if (!search) return;
    const initialQuery = typeof selectedSearchQuery === 'function' ? selectedSearchQuery() : null;
    search.open({ replace: id === 'replace' && !documentState?.readOnly, initialQuery });
    return;
  }
  if (id === 'palette') {
    if (!palette || !commandItems) return;
    palette.setCommands(
      commandItems.filter(
        item =>
          !(isRaw(documentState) && (item.id === 'source' || item.id === 'copy-document' || item.id === 'jump-heading' || item.id.startsWith('export-'))) &&
          !(documentState?.readOnly && ['replace', 'undo', 'redo'].includes(item.id))
      )
    );
    palette.open();
    return;
  }
  if (id.startsWith('help-')) { if (help) await help.open(id.slice(5)); return; }
  if (id === 'source') { if (session) await toggleSource(); return; }
  if (id === 'theme') {
    if (!editor) return;
    if (confirmedTheme === null) confirmedTheme = preferences.theme === 'dark' ? 'dark' : 'light';
    const next = preferences.theme === 'dark' ? 'light' : 'dark';
    const seq = ++themeSeq;
    theme(next);
    try {
      const saved = await desktop.preferences({ theme: next });
      const val = saved?.theme === 'dark' || saved?.theme === 'light' ? saved.theme : next;
      if (seq > confirmedThemeSeq) { confirmedTheme = val; confirmedThemeSeq = seq; }
      if (seq === themeSeq && preferences.theme !== val) theme(val);
    } catch (err) {
      if (seq === themeSeq) theme(confirmedTheme);
      toast(err.message, true);
    }
    return;
  }
  await run(async () => {
    await flush();
    if (id === 'new') await loadDocument(await desktop.newDocument());
    if (id === 'open') await loadDocument(await desktop.open());
    if (id === 'save' || id === 'save-as') {
      session.history.boundary();
      const state = await desktop.save(id === 'save-as', documentState.id);
      if (state && !state.busy) {
        await acceptSavedDocument(state);
        toast(state.saveWarning || '已保存到本地', !!state.saveWarning);
      }
    }
    if (id === 'copy-document') {
      const result = await desktop.copyDocument(documentState.id);
      if (result?.busy) throw Error('正在处理文档，请稍后重试。');
      if (result) {
        toast(
          '已复制文档和 ' + result.imageCount + ' 张本地图片到：' + result.directory +
          (result.remoteCount ? '；另有 ' + result.remoteCount + ' 个远程图片链接保持原样，未下载。' : '')
        );
      }
    }
    if (id.startsWith('export-')) {
      const kind = id.slice(7);
      toast('正在准备 ' + kind.toUpperCase() + '…');
      const file = await desktop.exportFile(kind, kind === 'docx' ? null : await prepareExport(), documentState.id);
      if (file && !file.busy) toast('已导出：' + file);
    }
  });
}

let syncPdfPrefInputs = () => {};

(async () => {
  const boot = await bootPromise;
  preferences = boot.preferences;
  documentState = boot.document;
  $('.version').textContent = 'v' + boot.version;
  const initialDark = preferences.theme === 'dark';
  preferences.theme = initialDark ? 'dark' : 'light';
  document.body.classList.toggle('dark', initialDark);
  applyReadingPreferences();
  applyChromePreferences();
  installSidebarResizer();

  const pdfLandscapeEl = $('#export-pdf-landscape');
  const pdfPageNumbersEl = $('#export-pdf-page-numbers');
  const pdfPrefState = {
    pdfLandscape: { seq: 0, confirmed: preferences.pdfLandscape === true, confirmedSeq: 0 },
    pdfPageNumbers: { seq: 0, confirmed: preferences.pdfPageNumbers === true, confirmedSeq: 0 },
  };
  syncPdfPrefInputs = () => {
    if (pdfLandscapeEl) pdfLandscapeEl.checked = preferences.pdfLandscape === true;
    if (pdfPageNumbersEl) pdfPageNumbersEl.checked = preferences.pdfPageNumbers === true;
  };
  syncPdfPrefInputs();
  const bindPdfPref = (el, key) =>
    el?.addEventListener('change', async () => {
      const st = pdfPrefState[key];
      const next = el.checked === true, seq = ++st.seq;
      preferences[key] = next;
      syncPdfPrefInputs();
      try {
        const saved = await desktop.preferences({ [key]: next });
        const val = saved && typeof saved[key] === 'boolean' ? saved[key] : next;
        if (seq > st.confirmedSeq) { st.confirmed = val; st.confirmedSeq = seq; }
        if (seq === st.seq) { preferences[key] = val; syncPdfPrefInputs(); }
      } catch (err) {
        if (seq === st.seq) { preferences[key] = st.confirmed; syncPdfPrefInputs(); }
        toast(err.message, true);
      }
    });
  bindPdfPref(pdfLandscapeEl, 'pdfLandscape');
  bindPdfPref(pdfPageNumbersEl, 'pdfPageNumbers');

  editor = MdDocCM6.create($('#editor'), {
    initialText: '',
    dark: initialDark,
    sourceMode: false,
    readOnly: false,
    imageBase: boot.document.imageBase,
    onInput,
    onSelectionChange: () => {
      if (!loading) {
        sourceNav?.updateCursor();
        if (sourceMode) updateActiveOutline(false);
        if (!composition) session?.history.select(captureSelection());
      }
    },
    onScroll: () => {
      updateActiveOutline(true);
    },
    onLineStatusSummary: info => lineStatus.publishSummary(info),
    onUndo: () => historyAction('undo'),
    onRedo: () => historyAction('redo'),
  });
  window.mdEditor = editor;

  toolbarLayout = MdDocToolbar.create({
    onFormat: (type, arg) => {
      if (isRaw(documentState) || documentState?.readOnly || loading || operation || composition) return;
      editor.focus();
      editor.execFormat(type, arg);
    },
    onHistory: dir => historyAction(dir),
    captureSelection,
    restoreSelection,
  });

  installHistory();
  mermaidView = MdDocMermaidView.observe($('#editor'), {
    getTheme: () => (preferences.theme === 'dark' ? 'dark' : 'light'),
    isBusy: () => operation,
    canShowOverlay: () => !sourceMode && !loading && !operation && !composition,
    purify: () => DOMPurify,
  });

  sourceNav = MdDocSourceNav.create({
    getEditor: () => editor,
    statusEl: $('#cursor-pos'),
    isSource: () => sourceMode,
    getRevision: () => (composition ? null : editRevision),
    revealSourceRange: (start, end) => revealSourceRange(start, end),
  });

  help = MdDocHelp.create({ desktop });

  search = MdDocSearch.createController({
    canEdit: () => !documentState?.readOnly,
    getKind: () => documentState?.kind,
    isRendered: () => !sourceMode,
    getText: () => current(),
    onMatches: (matches, index) => editor.setSearchHighlights(matches, index),
    applyTextEdit,
    revealMatch,
    onError: e => toast(e.message, true),
    captureCloseState: captureSearchCloseState,
    onClose: focusAfterSearch,
  });

  palette = MdDocCommandPalette.create({
    commands: (commandItems = [
      ['jump-heading', '跳转到标题', 'Ctrl+Shift+O'],
      ['goto-line', '跳转到行', 'Ctrl+G'],
      ['switch-document', '快速切换文档', 'Ctrl+Alt+O'],
      ['next-tab', '下一个文档标签', 'Ctrl+Tab'],
      ['previous-tab', '上一个文档标签', 'Ctrl+Shift+Tab'],
      ['close-tab', '关闭当前标签', 'Ctrl+W'],
      ['close-other-tabs', '关闭其他标签', ''],
      ['undo', '撤销编辑', 'Ctrl+Z'],
      ['redo', '重做编辑', 'Ctrl+Shift+Z'],
      ['new', '新建文档', 'Ctrl+N'],
      ['open', '打开文档', 'Ctrl+O'],
      ['save', '保存文档', 'Ctrl+S'],
      ['save-as', '另存为', 'Ctrl+Shift+S'],
      ['copy-document', '复制文档和图片', ''],
      ['find', '查找文档', 'Ctrl+F'],
      ['replace', '查找替换', 'Ctrl+Alt+F'],
      ['source', '切换源码 / 即时渲染', 'Ctrl+/'],
      ['focus', '切换专注模式', 'F8'],
      ['fullscreen', '切换全屏', 'F11'],
      ['toggle-sidebar', '显示 / 隐藏侧边栏', 'Ctrl+Alt+B'],
      ['toggle-header', '折叠 / 展开顶部栏', 'Ctrl+Alt+H'],
      ['theme', '切换浅色 / 深色主题', ''],
      ['export-pdf', '导出 PDF', 'Ctrl+P'],
      ['export-docx', '导出 Word', ''],
      ['export-html', '导出 HTML', ''],
      ['export-png', '导出 PNG', ''],
      ['help-changelog', '帮助：升级记录', ''],
      ['help-licenses', '帮助：开源许可', ''],
      ['help-about', '关于 MdDoc', ''],
    ].map(([id, label, shortcut]) => ({ id, label, shortcut, run: () => command(id) }))),
    onError: e => toast(e.message, true),
  });

  documentSwitcher = {
    items: [],
    setCommands(next) { this.items = next; },
    open() {
      palette.setCommands(this.items);
      palette.open({
        title: '快速切换文档',
        placeholder: '搜索已打开文档…',
        ariaLabel: '搜索已打开文档',
        listLabel: '已打开文档',
        unitLabel: '个打开的文档',
        emptyText: '没有匹配的文档',
      });
    },
  };

  $('#external-retry').onclick = () => externalSync.retryUncertain();
  $('#external-keep').onclick = retainExternalVersion;
  $('#external-reload').onclick = () => {
    const event = externalNotices.get(documentState.id);
    if (event) reloadExternal(event, true);
  };
  $('#external-save-as').onclick = () => command('save-as');
  desktop.onCommand(id => command(id).catch(e => toast(e.message, true)));
  desktop.onTabAction?.(payload => {
    if (!payload?.id) return;
    if (payload.action === 'close') closeTab(payload.id).catch(e => toast(e.message, true));
    else if (payload.action === 'close-others') closeOtherTabs(payload.id).catch(e => toast(e.message, true));
  });
  desktop.rendererReady?.().catch(() => {});
  if (desktop.onRenderedLink) installLinkHint();
  desktop.onRenderedLink?.(token => {
    hideLinkHint();
    if (sourceMode || !session || loading || operation) return;
    run(async () => {
      await flush();
      rememberSession();
      const result = await desktop.openRenderedLink(token, documentState.id, documentState.generation || 0);
      if (result?.busy) throw Error('正在处理文档，请稍后重新点击链接。');
      if (result) await loadDocument(result);
    });
  });
  desktop.onDocumentDrop(token => {
    if (operation || loading || !session) { toast('正在处理文档，请稍后重新拖入。', true); return; }
    run(async () => {
      await flush();
      rememberSession();
      const result = await desktop.openDropped(token);
      if (result?.busy) { toast('正在处理文档，请稍后重新拖入。', true); return; }
      if (result?.document) await loadDocument(result.document);
      if (result?.errors?.length) toast(result.errors.join('\n'), true);
    });
  });
  if (typeof desktop.onImageDrop === 'function' && typeof desktop.importDroppedImages === 'function') {
    desktop.onImageDrop(token => {
      if (operation || loading || !session) { toast('正在处理文档，请稍后重新拖入。', true); return; }
      run(async () => {
        const results = await desktop.importDroppedImages(token, documentState.id);
        if (results?.busy) throw Error('正在处理文档，请稍后重新拖入。');
        if (Array.isArray(results) && results.length) {
          await insert(results.map(r => '\n' + r.markdown + '\n').join(''), true);
          toast(`已插入 ${results.length} 张图片`);
        }
      });
    });
  }

  document.querySelectorAll('[data-action]').forEach(b =>
    b.addEventListener('click', () => {
      $('#export-menu').hidden = true;
      command(b.dataset.action).catch(e => toast(e.message, true));
    })
  );
  $('#rich-mode').onclick = () => toggleSource(false);
  $('#source-mode').onclick = () => toggleSource(true);
  $('#toggle-sidebar').onclick = () => toggleSidebar();
  $('#toggle-sidebar-compact').onclick = () => toggleSidebar();
  $('#toggle-header').onclick = () => toggleHeaderCollapsed();
  $('#export-toggle').onclick = () => { $('#export-menu').hidden = !$('#export-menu').hidden; };
  $('#document-tabs').addEventListener('wheel', e => {
    const el = e.currentTarget;
    if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  }, { passive: false });
  $('#clear-recent')?.addEventListener('click', () =>
    run(async () => {
      preferences = await desktop.clearRecent();
      syncPdfPrefInputs();
      renderRecent();
      toast('已清空最近打开记录');
    })
  );
  $('#recent-toggle')?.addEventListener('click', () => setRecentExpanded(!recentExpanded));
  $('#recent-section')?.addEventListener('pointerenter', e => {
    if (e.pointerType !== 'mouse') return;
    recentHovered = true;
    clearTimeout(recentCollapseTimer);
    recentCollapseTimer = null;
  });
  $('#recent-section')?.addEventListener('pointerleave', () => {
    recentHovered = false;
    scheduleRecentCollapse();
  });
  $('#recent-section')?.addEventListener('focusout', e => {
    if (recentExpanded && !recentHovered && !$('#recent-section')?.contains(e.relatedTarget)) {
      setRecentExpanded(false);
    }
  });
  $('#recent-section')?.addEventListener('keydown', e => {
    if (e.key === 'Escape' && recentExpanded) {
      e.preventDefault();
      e.stopPropagation();
      const inside = $('#recent-section')?.contains(document.activeElement);
      setRecentExpanded(false);
      if (inside) $('#recent-toggle')?.focus({ preventScroll: true });
    }
  });
  window.addEventListener('blur', () => {
    recentHovered = false;
    clearTimeout(recentCollapseTimer);
    recentCollapseTimer = null;
  });

  $('#font-smaller').onclick = () => changeReading({ fontSize: preferences.fontSize - 1 });
  $('#font-larger').onclick = () => changeReading({ fontSize: preferences.fontSize + 1 });
  $('#font-size-value').onclick = () => changeReading({ fontSize: 18 });
  $('#page-width').onclick = () => changeReading({ pageWidth: preferences.pageWidth === 'wide' ? 'reading' : 'wide' });

  $('#insert-image').onclick = () =>
    run(async () => {
      if (isRaw(documentState)) throw Error('原文文档不支持插入图片。');
      const images = await desktop.chooseImages(documentState.id);
      if (images?.busy) throw Error('正在处理文档，请稍后重试。');
      if (Array.isArray(images) && images.length) {
        await insert(images.map(img => '\n' + img.markdown + '\n').join(''), true);
      }
    });
  $('#insert-diagram').onclick = insertDiagram;
  $('#insert-math').onclick = () => insert('\n$$\nx_{k+1} = A x_k + B u_k\n$$\n');
  $('#insert-toc').onclick = () => insert('\n[TOC]\n');

  document.addEventListener('click', e => {
    const a = e.target.closest('a');
    if (a) {
      e.preventDefault();
      const rawHref = a.getAttribute('href') || '';
      if (rawHref.startsWith('#')) {
        if (rawHref.length > 1) document.getElementById(rawHref.slice(1))?.scrollIntoView();
        return;
      }
      // Only forward explicit http(s) literal hrefs to openLink so relative links inside widgets
      // are never resolved against internal pseudo-hosts (e.g. http://tauri.localhost/...).
      if (/^https?:\/\//i.test(rawHref)) {
        desktop.openLink(a.href).catch(err => toast(err.message, true));
      }
    }
    if (!e.target.closest('.export-wrap')) $('#export-menu').hidden = true;
  });
  document.addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.some(f => f.type.startsWith('image/'))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      run(() => imageFiles(files));
    }
  }, true);
  $('#editor-area').addEventListener('dragover', e => {
    if ([...e.dataTransfer.types].includes('Files')) e.preventDefault();
  });
  $('#editor-area').addEventListener('drop', e => {
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      e.stopImmediatePropagation();
      run(() => imageFiles(e.dataTransfer.files));
    }
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      hideLinkHint();
      document.body.classList.remove('focus');
      $('#export-menu').hidden = true;
    }
  });

  await loadDocument(boot.document);
  window.appReady = true;
  if (typeof desktop.openLaunch === 'function') scheduleLaunchOpen();
})().catch(e => toast('初始化失败：' + e.message, true));
