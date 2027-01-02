'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { _electron: electron } = require('playwright');
const { cleanupOwnedApp, verifyIdentity } = require('../scripts/performance-baseline');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'test-output'), { recursive: true });
const out = fs.mkdtempSync(path.join(root, 'test-output', 'search-close-viewport-'));
const markdown = path.join(out, 'deep.md'), plain = path.join(out, 'other.txt');
const richText = '# Search dismissal fixture\n\nOrigin editing position.\n\n' + Array.from({ length: 160 }, (_, i) =>
  'Section ' + i + ' keeps independently readable filler ' + (i === 45 || i === 115 ? 'DeepOnlyMarker ' : '') + 'and the current scroll position stable.\n\n').join('');
const plainText = Array.from({ length: 220 }, (_, i) => 'Raw line ' + i + ' filler' + (i === 38 || i === 153 ? ' RawOnlyMarker' : '') + '\n').join('');
fs.writeFileSync(markdown, richText); fs.writeFileSync(plain, plainText);
const report = { checks: [], positions: [] };
const add = label => { report.checks.push(label); console.log('PASS', label); };
let app, child, page;
const panel = '#document-search', query = panel + ' #document-search-query', closeButton = panel + ' [data-search=close]';
const nextButton = panel + ' [data-search=next]';
const checkHash = () => { assert.equal(fs.readFileSync(markdown, 'utf8'), richText); assert.equal(fs.readFileSync(plain, 'utf8'), plainText); };

async function view() {
  return page.evaluate(() => {
    const scroller = mdEditor.scrollDOM;
    const sel = captureSelection();
    const caret = [sel.start, sel.end, sel.direction];
    const hitEls = document.querySelectorAll('.cm-mddoc-search-hit, .cm-mddoc-search-current').length;
    const curEls = document.querySelectorAll('.cm-mddoc-search-current').length;
    return {
      top: scroller.scrollTop,
      left: scroller.scrollLeft,
      height: scroller.clientHeight,
      caret,
      focusedEditor: mdEditor.hasFocus(),
      focusedFind: document.activeElement === document.querySelector('[data-action=find]'),
      source: sourceMode,
      kind: documentState.kind,
      active: documentState.id,
      open: search.isOpen,
      dirty: documentState.dirty,
      canUndo: session.history.canUndo,
      hits: hitEls,
      current: curEls,
      countText: document.querySelector('#document-search-count')?.textContent || '',
    };
  });
}

async function paintHiddenFrame() {
  if (!app) return;
  await app.evaluate(async ({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w && !w.isDestroyed()) {
      await w.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true });
    }
  }).catch(() => {});
}

const settle = async () => {
  await paintHiddenFrame();
  await page.waitForTimeout(120);
  await paintHiddenFrame();
};

async function waitScrollSettled() {
  for (let i = 0; i < 8; i++) {
    await paintHiddenFrame();
    const t1 = (await view()).top;
    await page.waitForTimeout(50);
    await paintHiddenFrame();
    const t2 = (await view()).top;
    if (Math.abs(t2 - t1) <= 1) return t2;
  }
  return (await view()).top;
}

async function find(value, { second = true, fromToolbar = false, hitCount = 2 } = {}) {
  if (fromToolbar) await page.locator('[data-action=find]').click();
  else await page.evaluate(() => command('find'));
  await page.locator(query).fill('');
  await page.locator(query).fill(value);
  await paintHiddenFrame();
  await page.waitForFunction(
    n =>
      document.querySelector('#document-search-count').textContent === '1 / ' + n &&
      document.querySelectorAll('.cm-mddoc-search-current').length >= 1,
    hitCount
  );
  const firstTop = await waitScrollSettled();
  if (second) {
    await page.locator(nextButton).click();
    await paintHiddenFrame();
    await page.waitForFunction(
      firstTop =>
        document.querySelector('#document-search-count').textContent === '2 / 2' &&
        mdEditor.scrollDOM.scrollTop > firstTop + 400,
      firstTop
    );
    await waitScrollSettled();
  }
}

async function dismiss(label, action, { expectedCaret, checkCaret = true, deep = true, expectMatch = true } = {}) {
  const before = await view();
  assert(
    before.open && (!deep || before.top >= 500) && (expectMatch ? before.hits > 0 && before.current >= 1 : !before.hits && !before.current),
    label + ': expected search state is displayed (' + JSON.stringify(before) + ')'
  );
  await action();
  await settle();
  const after = await view();
  report.positions.push({ label, before, after });
  assert(!after.open && !after.hits && !after.current, 'dismiss clears panel and all CM6 highlight marks');
  assert.equal(after.active, before.active);
  assert.equal(after.dirty, before.dirty);
  assert.equal(after.canUndo, before.canUndo);
  assert(
    Math.abs(after.top - before.top) <= 2 && Math.abs(after.left - before.left) <= 2,
    label + ': closing search must keep current viewport (' + before.top + ' -> ' + after.top + ')'
  );
  if (checkCaret) assert.deepEqual(after.caret, expectedCaret ?? before.caret, label + ': editor caret/selection preserved');
  return after;
}

(async () => {
  try {
    const binary = process.env.MDDOC_EXECUTABLE;
    const profile = path.join(out, 'data');
    app = await electron.launch({
      ...(binary ? { executablePath: binary, args: [markdown, plain] } : { args: [root, markdown, plain] }),
      env: { ...process.env, MDDOC_TEST_DATA: profile, MDDOC_TEST_HIDDEN: '1' },
      timeout: 60000,
    });
    child = app.process(); page = await app.firstWindow(); page.setDefaultTimeout(10000); console.log('START hidden window ' + child.pid);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const identity = await app.evaluate(({ app, BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows(); windows[0].webContents.setBackgroundThrottling(false);
      return {
        packaged: app.isPackaged, version: app.getVersion(), binary: process.execPath,
        userData: app.getPath('userData'), sessionData: app.getPath('sessionData'), visible: windows.map(w => w.isVisible()),
      };
    });
    if (binary) report.runtime = verifyIdentity(identity, profile);
    else {
      assert(!identity.packaged); assert.deepEqual(identity.visible, [false]); assert.equal(identity.userData, profile);
      assert.equal(identity.sessionData, path.join(profile, 'session')); report.runtime = { packaged: false, version: identity.version };
    }
    await page.waitForFunction(() => window.appReady && tabs.length === 2 && !launchDraining && !launchPending && !operation && !loading);
    const ids = await page.evaluate(() => Object.fromEntries(tabs.map(t => [t.path.split(/[\\/]/).pop(), t.id])));
    await page.evaluate(id => switchTab(id), ids['deep.md']);
    await page.evaluate(() => {
      const pos = mdEditor.getValue().indexOf('Origin') + 6;
      mdEditor.focus(true);
      mdEditor.setSelection(pos, pos, 0);
    });
    await page.keyboard.press('z');
    await page.evaluate(() => flush());
    const draft = await page.evaluate(() => session.history.text);
    assert(draft.includes('Originz editing position.'));
    const origin = await view(); console.log('START deep fixture match at editing caret', origin.top);
    assert(origin.dirty && origin.canUndo && origin.focusedEditor && origin.top < 50);

    await find('DeepOnlyMarker');
    const atMatch = (await view()).top; console.log('START rich × at', atMatch);
    const first = await dismiss('rich × after next', () => page.locator(closeButton).click(), { checkCaret: false });
    assert(first.focusedEditor || first.focusedFind);
    assert(Math.abs((await view()).top - atMatch) <= 2);
    add('Rich mouse × preserves the deep viewport without jumping back to the top');

    await find('DeepOnlyMarker', { fromToolbar: true });
    await page.evaluate(() => { mdEditor.scrollDOM.scrollTop = Math.max(0, mdEditor.scrollDOM.scrollTop - 1600); });
    await settle();
    const moved = (await view()).top;
    assert(atMatch - moved > 800, 'manually scrolled away from match');
    const afterOffscreenClose = await dismiss('rich Escape after scroll', () => page.locator(query).press('Escape'), { checkCaret: false, expectMatch: false });
    assert(afterOffscreenClose.focusedFind && !afterOffscreenClose.focusedEditor);
    await page.keyboard.press('z');
    assert.equal(await page.evaluate(() => session.history.text), draft);
    await page.evaluate(() => { mdEditor.scrollDOM.scrollTop -= 200; });
    assert(Math.abs((await view()).top - (moved - 200)) <= 2, 'scroll remains free after closing');
    add('Escape keeps the displayed manually scrolled location and avoids accepting hidden offscreen edits');

    await page.evaluate(() => {
      const pos = mdEditor.getValue().indexOf('Originz') + 7;
      mdEditor.focus(true);
      mdEditor.setSelection(pos, pos, 0);
    });
    await settle();
    await find('Originz', { second: false, hitCount: 1 });
    const matchCaret = (await view()).caret;
    const resumed = await dismiss('visible rich caret ×', () => page.locator(closeButton).click(), { expectedCaret: matchCaret, deep: false });
    assert(resumed.focusedEditor);
    add('When closing search, CM6 preserves current match selection and editor focus without scroll jump');

    await find('DeepOnlyMarker', { second: false });
    await dismiss('rich × with same-task queued match', () => page.evaluate(() => {
      search.next();
      document.querySelector('#document-search [data-search=close]').click();
    }), { checkCaret: false });
    assert.equal(await page.evaluate(() => session.history.text), draft);
    add('A reveal queued just before dismissal does not corrupt draft text');

    await page.evaluate(() => toggleSource(true));
    await page.evaluate(() => mdEditor.focus(true));
    await find('DeepOnlyMarker');
    await dismiss('Markdown source ×', () => page.locator(closeButton).click());
    assert.equal(await page.evaluate(() => mdEditor.getValue()), draft);
    await find('DeepOnlyMarker');
    await page.evaluate(() => { mdEditor.scrollDOM.scrollTop = Math.max(0, mdEditor.scrollDOM.scrollTop - 1600); });
    await settle();
    const srcOffscreen = await dismiss('Markdown source × after manual scroll', () => page.locator(closeButton).click(), { expectMatch: false });
    assert(srcOffscreen.focusedFind && !srcOffscreen.focusedEditor);
    await page.keyboard.press('z');
    assert.equal(await page.evaluate(() => mdEditor.getValue()), draft);
    add('Markdown source keeps selection and draft; offscreen match dismissal never absorbs a keystroke');

    await find('DeepOnlyMarker', { second: false });
    await page.evaluate(async id => { search.next(); await switchTab(id); }, ids['other.txt']);
    const otherBeforeSearch = await view();
    assert(otherBeforeSearch.open && !otherBeforeSearch.hits && !otherBeforeSearch.current && otherBeforeSearch.kind === 'txt');
    assert(otherBeforeSearch.top < 10, 'A queued reveal must not move the destination tab');
    await page.locator(closeButton).click();
    await page.evaluate(() => mdEditor.focus(true));
    await find('RawOnlyMarker');
    const rawVisible = await dismiss('raw text Escape', () => page.locator(query).press('Escape'));
    assert(rawVisible.focusedEditor);
    await find('RawOnlyMarker');
    await page.evaluate(() => { mdEditor.scrollDOM.scrollTop = Math.max(0, mdEditor.scrollDOM.scrollTop - 1200); });
    await settle();
    const rawOffscreen = await dismiss('raw text Escape after manual scroll', () => page.locator(query).press('Escape'), { expectMatch: false });
    assert(rawOffscreen.focusedFind && !rawOffscreen.focusedEditor);
    await page.keyboard.press('z');
    assert.equal(await page.evaluate(() => mdEditor.getValue()), plainText);
    await page.evaluate(id => switchTab(id), ids['deep.md']);
    assert.equal(await page.evaluate(() => session.history.text), draft);
    assert((await view()).dirty && !(await view()).open && !(await view()).hits);
    await page.evaluate(() => command('undo'));
    assert.deepEqual(await page.evaluate(() => ({ text: session.history.text, dirty: documentState.dirty })), { text: richText, dirty: false });
    checkHash(); assert.deepEqual(errors, []);
    add('Switching tabs with a queued reveal clears stale highlights and preserves destination viewport; raw close/Undo and both disk fixtures remain exact');
  } catch (error) {
    report.error = String(error.stack || error); console.error(report.error); process.exitCode = 1;
  } finally {
    report.cleanup = await cleanupOwnedApp(app, child);
    if (!report.cleanup.safeToContinue) process.exitCode = 1;
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log('REPORT', path.join(out, 'report.json'));
  }
})();
