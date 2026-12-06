'use strict';
const waitForCleanup = require('./webview2-manual-lifecycle');
// User alone operates clipboard and native menus. This harness only prepares and observes synthetic editor state.
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { launch, root, sleep } = require('./webview2-benchmark');
(async () => {
  if (!process.argv.includes('--run')) return console.log('Prepared only: user-operated native menu rejection tests; no window launched.');
  const out = path.join(root, 'test-output', 'webview2-office-manual-menu-' + Date.now());
  const profile = path.join(out, 'profile'), file = path.join(out, 'synthetic.md');
  const disk = 'A\u{1f600}B remainder\n';
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(file, disk);
  fs.writeFileSync(path.join(out, 'sentinel.txt'), 'MDDOC SYNTHETIC CLIPBOARD PROBE');
  let app;
  const report = { machine: 'Office-PC', checks: [], clipboardAccessByAgent: false,
    scope: 'User-operated native Paste text source/search half-surrogate rejection; no agent raw clipboard verification',
    priorFailedEvidence: 'test-output/webview2-office-manual-menu-1794273039697/report.json',
    fixtureProtocol: 'Copy first; coordinator confirms user readiness; wait for actual document focus; prepare and verify half-surrogate selection; observe native prepare/canPaste/commit without altering their outcomes.' };
  const save = () => fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  const wait = async (fn, label) => { const start = Date.now(); while (Date.now() - start < 1800000) { if (await fn()) return; await sleep(100); } throw Error('User step timeout: ' + label); };
  const pending = (stage, step, extra = {}) => { fs.writeFileSync(path.join(out, 'pending.json'), JSON.stringify({ pid: app.child.pid, stage, step, ...extra }, null, 2)); console.log('MANUAL_STEP', JSON.stringify({ out, stage, step })); };
  const approved = file => { if (!fs.existsSync(file)) return false; return JSON.parse(fs.readFileSync(file, 'utf8')); };
  const isSplit = s => !!s && s.start === 1 && s.end === 2 && s.direction === 'backward' && s.codeUnits[1] === 0xd83d && s.codeUnits[2] === 0xde00;
  try {
    app = await launch('webview2', process.env.MDDOC_WEBVIEW_EXECUTABLE, file, profile, { preserveWindowOnFailure: true });
    const p = app.page;
    await p.evaluate(() => {
      window.__manualMenu = [];
      window.__manualSelection = () => {
        const e = document.activeElement;
        if (!e || !('selectionStart' in e)) return { target: e?.id, hasFocus: document.hasFocus() };
        return { target: e.id, start: e.selectionStart, end: e.selectionEnd, direction: e.selectionDirection,
          value: e.value, codeUnits: Array.from({ length: e.value.length }, (_, i) => e.value.charCodeAt(i)), hasFocus: document.hasFocus() };
      };
      const api = prototypeSelectAll;
      window.prototypeSelectAll = Object.freeze({ ...api, ...Object.fromEntries(['prepare', 'canPaste', 'commitPaste'].map(name => [name, function (...args) {
        // Do not inspect args[1]: it is the clipboard payload. Observe only synthetic editor selection and the outcome.
        const record = { name, token: args[0], before: window.__manualSelection() };
        try { const result = api[name](...args); record.accepted = result === true; return result; }
        catch (error) { record.error = error.message; throw error; }
        finally { record.after = window.__manualSelection(); window.__manualMenu.push(record); }
      }])) });
    });
    const state = () => p.evaluate(() => ({ text: session.history.text, stats: session.history.stats, search: document.querySelector('#document-search-query').value }));
    for (const stage of ['source', 'search']) {
      const readyPath = path.join(out, stage + '-ready.json');
      report.current = { stage };
      save();
      pending(stage, 'user-copy-before-selection', { gate: readyPath, copyFile: path.join(out, 'sentinel.txt'),
        instructions: 'User copies sentinel text themselves. Coordinator creates readiness gate only after user confirms copying and agrees to this stage. User then returns to prototype. Harness waits for document focus before preparing half-emoji selection. Wait for readiness message before choosing Edit > Paste text. Do not click the editor after readiness.' });
      await wait(() => approved(readyPath)?.userCopiedAndReady === true, 'user confirmed copy and stage readiness');
      await wait(() => p.evaluate(() => document.hasFocus()), 'user returned to prototype');
      await p.evaluate(async stage => {
        await toggleSource(true);
        if (stage === 'search') {
          await command('find');
          const e = document.querySelector('#document-search-query');
          e.value = 'A\u{1f600}B';
          e.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }, stage);
      await sleep(500);
      await wait(() => p.evaluate(() => document.hasFocus()), 'prototype focus after fixture setup');
      const prepared = await p.evaluate(stage => {
        if (!document.hasFocus()) throw Error('Fixture precondition failed: prototype lost focus before selection setup.');
        const e = document.querySelector(stage === 'source' ? '#source' : '#document-search-query');
        e.focus(); e.setSelectionRange(1, 2, 'backward'); window.__manualMenu = [];
        return window.__manualSelection();
      }, stage);
      report.current.prepared = prepared;
      report.current.before = await state();
      save();
      assert(isSplit(prepared), 'Fixture precondition failed: expected half-emoji selection [1,2] backward');
      await p.evaluate(() => window.toast?.('测试选区已准备好。请通过“编辑”菜单选择“粘贴文本”，不要点击编辑区。', false));
      pending(stage, 'user-native-paste-menu', { prepared, instructions: 'Selection is ready. User chooses native Edit > Paste text without clicking the editor. Expect invalid Unicode message, dismiss it and report the result.' });
      await wait(async () => (await p.evaluate(() => window.__manualMenu.some(x => x.name === 'commitPaste'))), 'native menu commit attempt');
      const trace = await p.evaluate(() => window.__manualMenu);
      report.current.trace = trace;
      report.current.afterAttempt = await state();
      save();
      const commit = trace.find(x => x.name === 'commitPaste');
      const prepare = trace.find(x => x.name === 'prepare' && x.token === commit.token);
      if (!prepare || !isSplit(prepare.before) || !isSplit(commit.before) || prepare.before.target !== prepared.target || commit.before.target !== prepared.target) {
        report.current.failureKind = 'fixture-selection-moved'; save();
        throw Error('Fixture precondition failed: selection moved before native menu commit; this is NOT evidence that Unicode rejection passed or failed.');
      }
      report.current.failureKind = 'product-validation'; save();
      assert(commit.error && /粘贴选区会截断 Unicode 字符或保留无效文本，未粘贴任何内容。/.test(commit.error), 'Expected full-next Unicode rejection for verified half-emoji selection');
      assert(!commit.accepted);
      const ackPath = path.join(out, stage + '-user-ack.json');
      pending(stage, 'user-dismiss-error-and-confirm', { ackPath, error: commit.error });
      await wait(() => approved(ackPath)?.userPerformedMenu && approved(ackPath)?.errorDismissed, 'user dismissed error and confirmed native menu action');
      assert.deepEqual(await state(), report.current.before);
      assert.equal(fs.readFileSync(file, 'utf8'), disk);
      delete report.current.failureKind;
      report.checks.push({ ...report.current, passed: true, userEvidence: approved(ackPath) });
      delete report.current; save(); pending(stage, 'passed');
    }
    report.completed = true;
  } catch (error) { report.failure = error.stack; process.exitCode = 1; }
  finally { if (app) await waitForCleanup(app, out, report); save(); console.log('REPORT', out); }
})();
