'use strict';
// Synthetic-only, hidden Electron regression. Each case gets its own process and
// data directory. A host watchdog ends only the PID tree launched by this case.
// PDF content verification requires an existing Python with PyMuPDF (fitz).
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const { cleanupOwnedApp } = require('./performance-baseline');
const JSZip = require('jszip');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'long-paragraph-exports-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const snapshot = path.join(out, 'frozen-source');
if (!process.env.MDDOC_EXECUTABLE) {
  fs.mkdirSync(snapshot);
  fs.cpSync(path.join(root, 'src'), path.join(snapshot, 'src'), { recursive: true });
  fs.copyFileSync(path.join(root, 'package.json'), path.join(snapshot, 'package.json'));
}
const events = path.join(out, 'events.jsonl');
function log(value) { fs.appendFileSync(events, JSON.stringify({ at: Date.now(), ...value }) + '\n'); console.log(JSON.stringify(value)); }
function killOwned(child) {
  if (child && child.exitCode === null && child.signalCode === null) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
    else child.kill('SIGKILL');
  }
}
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const canonical = value => path.resolve(value).toLowerCase();
async function run(count, shape, kind) {
  const label = `${count}-${shape}-${kind}`, directory = path.join(out, label);
  fs.mkdirSync(directory);
  const tokens = Array.from({ length: count }, (_, i) => 'TOKEN' + String(i).padStart(6, '0'));
  const text = tokens.map((token, i) => (i ? (shape === 'short' && i % 40 === 0 ? '\n\n' : ' ') : '') + token).join('') + (shape === 'colon-tail' ? ':' : '');
  // Exact pre-fix 0.3.12 packaged fixture, not a similar-size replacement.
  if (shape === 'colon-tail') {
    assert.equal(count, 5461); assert.equal(Buffer.byteLength(text), 65532);
    assert.equal(sha256(text), 'a56c634148e674fa8b64908fa48876a041379bf7e8eb996d8add89f71ea2d69d');
  }
  const file = path.join(directory, 'synthetic.md'), target = path.join(directory, 'export.' + kind);
  fs.writeFileSync(file, text);
  const profile = path.join(directory, 'data');
  const row = { label, bytes: Buffer.byteLength(text), utf16: text.length, tokens: tokens.length, fixtureSha256: sha256(text) };
  let app, child, timer;
  try {
    log({ label, stage: 'launch' });
    app = await electron.launch({
      ...(process.env.MDDOC_EXECUTABLE ? { executablePath: path.resolve(process.env.MDDOC_EXECUTABLE), args: [file] } : { args: [snapshot, file] }),
      env: { ...process.env, MDDOC_TEST_DATA: profile, MDDOC_TEST_HIDDEN: '1' }, timeout: 30000,
    });
    child = app.process();
    timer = setTimeout(() => { row.timedOut = true; log({ label, stage: 'hard-timeout', pid: child.pid }); killOwned(child); }, 60000);
    const page = await app.firstWindow();
    page.on('console', message => { if (message.text().startsWith('LONG_EXPORT:')) log({ label, stage: message.text().slice(12) }); });
    await page.waitForFunction(() => window.appReady, {}, { timeout: 30000 });
    const identity = await app.evaluate(({ app, BrowserWindow }) => ({ version: app.getVersion(), packaged: app.isPackaged, userData: app.getPath('userData'), sessionData: app.getPath('sessionData'), visible: BrowserWindow.getAllWindows().some(window => window.isVisible()) }));
    assert.equal(canonical(identity.userData), canonical(profile), 'Isolated userData required');
    assert.equal(canonical(identity.sessionData), canonical(path.join(profile, 'session')), 'Isolated sessionData required');
    assert.equal(identity.visible, false, 'Test windows must stay hidden');
    assert.equal(identity.packaged, Boolean(process.env.MDDOC_EXECUTABLE));
    row.version = identity.version;
    row.identity = { packaged: identity.packaged, isolatedUserData: true, isolatedSessionData: true, hidden: true };
    row.sourceMode = await page.evaluate(() => sourceMode);
    await page.evaluate(() => {
      window.__longExportStages = [];
      function mark(stage) { __longExportStages.push({ stage, ms: performance.now() }); console.log('LONG_EXPORT:' + stage); }
      function wrap(object, key) {
        const original = object[key];
        object[key] = function (...args) {
          mark(key + ':begin');
          const result = original.apply(this, args);
          if (result && typeof result.then === 'function') return result.then(value => { mark(key + ':end'); return value; });
          mark(key + ':end'); return result;
        };
      }
      for (const name of ['current', 'flush', 'prepareExport', 'cssForExport']) wrap(window, name);
      wrap(Vditor, 'preview');
      const originalNew = Lute.New;
      Lute.New = function (...args) { const lute = originalNew.apply(this, args); wrap(lute, 'Md2HTML'); return lute; };
    });
    await app.evaluate(({ app, dialog }, target) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
      global.__longExportChecks = [];
      app.on('browser-window-created', (_, window) => {
        const wc = window.webContents;
        if (wc.getLastWebPreferences().preload) return;
        const check = { preferences: wc.getLastWebPreferences(), closed: false };
        global.__longExportChecks.push(check);
        window.on('closed', () => { check.closed = true; });
        for (const method of ['printToPDF', 'capturePage']) {
          const original = wc[method];
          wc[method] = async function (...args) {
            check.url = wc.getURL();
            check.content = await wc.executeJavaScript(`({text:document.querySelector('article').textContent,height:document.documentElement.scrollHeight,csp:document.querySelector('meta[http-equiv="Content-Security-Policy"]').content})`);
            return original.apply(this, args);
          };
        }
      });
    }, target);
    const start = Date.now();
    await page.evaluate(kind => command('export-' + kind), kind);
    row.elapsedMs = Date.now() - start;
    row.stages = await page.evaluate(() => __longExportStages);
    const stages = row.stages.map(event => event.stage);
    const flushBegin = stages.indexOf('flush:begin'), flushEnd = stages.indexOf('flush:end');
    assert(flushBegin >= 0 && flushEnd > flushBegin, 'Export must finish flush');
    assert(stages.indexOf('current:begin') >= 0 && stages.indexOf('current:end') > stages.indexOf('current:begin'), 'Export must finish current text retrieval');
    if (kind !== 'docx') {
      const parseBegin = stages.indexOf('Md2HTML:begin'), parseEnd = stages.indexOf('Md2HTML:end');
      assert(parseBegin > flushEnd && parseEnd > parseBegin, 'Md2HTML must finish after flush');
      assert(stages.slice(0, parseBegin).includes('current:end'), 'Current text must be available before parsing');
      assert(stages.indexOf('prepareExport:end') > parseEnd, 'Export preparation must finish after parsing');
      row.md2htmlMs = row.stages[parseEnd].ms - row.stages[parseBegin].ms;
    }
    row.toast = await page.locator('#toast').textContent();
    assert.equal(await page.locator('#export-stage *').count(), 0, 'Staging DOM must be released');
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1, 'Export window must close');
    assert.equal((await page.evaluate(() => desktop.bootstrap())).document.dirty, false);
    assert.equal(fs.readFileSync(file, 'utf8'), text, 'Original synthetic file must be unchanged');
    const checks = await app.evaluate(() => global.__longExportChecks);
    for (const check of checks) {
      assert(check.closed);
      assert.equal(check.preferences.sandbox, true); assert.equal(check.preferences.contextIsolation, true);
      assert.equal(check.preferences.webSecurity, true); assert.equal(check.preferences.nodeIntegration, false);
      if (check.content) {
        assert.deepEqual(check.content.text.match(/TOKEN\d+/g), tokens);
        assert(check.content.csp.includes("script-src 'none'"));
      }
      if (check.url) assert(await app.evaluate(async ({ session }, url) => { try { return !(await session.fromPartition('export').fetch(url)).ok; } catch { return true; } }, check.url), 'Export capability must be revoked');
    }
    if (kind === 'png' && count > 1000) {
      assert(!fs.existsSync(target)); assert.match(row.toast, /16000/);
      row.result = 'expected-16000px-limit';
      // A rejected oversized PNG must release the exclusive operation for a retry.
      await page.evaluate(async () => { const result = await desktop.exportFile('html', { html: '<p>RETRY_AFTER_HEIGHT_LIMIT</p>', css: '' }); if (!result || result.busy) throw Error('Export retry did not complete'); });
      assert(fs.readFileSync(target, 'utf8').includes('RETRY_AFTER_HEIGHT_LIMIT'));
      fs.renameSync(target, path.join(directory, 'retry-after-limit.html'));
    } else {
      assert(fs.existsSync(target), row.toast);
      row.outputBytes = fs.statSync(target).size;
      row.outputSha256 = sha256(fs.readFileSync(target));
      let actual;
      if (kind === 'html') {
        const content = await page.evaluate(html => new DOMParser().parseFromString(html, 'text/html').querySelector('article').textContent, fs.readFileSync(target, 'utf8'));
        actual = content.match(/TOKEN\d+/g);
        if (shape !== 'short') { assert.equal(content.trim(), text, 'Full single-paragraph text including punctuation must survive'); row.fullTextEqual = true; }
      }
      if (kind === 'docx') actual = (await (await JSZip.loadAsync(fs.readFileSync(target))).file('word/document.xml').async('string')).match(/TOKEN\d+/g);
      if (kind === 'pdf') {
        const result = spawnSync(process.env.PYTHON || 'python', ['-c', 'import fitz,json,re,sys; d=fitz.open(sys.argv[1]); print(json.dumps({"pages":len(d),"tokens":re.findall(r"TOKEN\\d+", " ".join(p.get_text() for p in d))}))', target], { encoding: 'utf8', timeout: 20000, windowsHide: true });
        assert.equal(result.status, 0, 'PDF content extraction requires Python/PyMuPDF: ' + result.stderr);
        const lines = result.stdout.trim().split(/\r?\n/); row.pdfExtractorNotes = lines.slice(0, -1); const pdf = JSON.parse(lines.at(-1)); actual = pdf.tokens; row.pages = pdf.pages;
      }
      if (actual) { assert.deepEqual(actual, tokens, 'Every token must survive in exact order'); row.content = 'all tokens in exact order'; }
      if (kind === 'png') {
        assert.equal(checks.length, 1); assert(checks[0].content.height <= 16000);
        const bytes = fs.readFileSync(target); assert.equal(bytes.readUInt32BE(0), 0x89504e47);
        assert.equal(bytes.readUInt32BE(16), 1040); assert(bytes.readUInt32BE(20) >= checks[0].content.height);
        row.content = 'full capture DOM and dimensions verified; visual PNG review is separate';
      }
      row.result = 'passed';
    }
    row.cleanup = true; log(row);
  } catch (error) { row.error = error.stack; log(row); }
  finally {
    clearTimeout(timer);
    row.processCleanup = await cleanupOwnedApp(app, child, 2000);
    if (!row.processCleanup.safeToContinue && !row.error) row.error = 'Normal owned-process cleanup was not confirmed; stop remaining cases.';
    if (row.timedOut && !row.error) row.error = 'External test watchdog fired.';
    fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(row, null, 2));
  }
  if (row.error) throw Error(label + ': ' + row.error);
}
(async () => {
  log({ out });
  let index = 0;
  if (!process.argv.includes('--colon-only')) for (const [count, shape] of [[128, 'single'], [39424, 'short'], [39424, 'single']]) {
    for (const kind of ['html', 'docx', 'pdf', 'png']) if (index++ >= Number(process.env.MDDOC_START_CASE || 0)) await run(count, shape, kind);
  }
  if (process.argv.includes('--colon-only') || index >= Number(process.env.MDDOC_START_CASE || 0)) await run(5461, 'colon-tail', 'html');
})().catch(error => { console.error(error); process.exitCode = 1; });
