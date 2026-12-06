'use strict';
// Mechanism gate, not physical keyboard/IME acceptance or a timing budget.
// node scripts/scheme-url-export-check.js [--fixtures-only]
// MDDOC_EXECUTABLE selects the final EXE; otherwise freeze source before launch.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { fixtures, referenceEngine, referenceSha256, sha256 } = require('./scheme-url-fixtures');
const { cleanupOwnedApp, withTimeout } = require('./performance-baseline');
const root = path.resolve(__dirname, '..');
const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const bounded = (promise, label) => withTimeout(promise, label, 60000);
function killOwned(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
  else child.kill('SIGKILL');
}
function manifest(directory) {
  const rows = [];
  function visit(dir) { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) visit(file);
    else if (entry.isFile()) rows.push([path.relative(directory, file).replaceAll('\\', '/'), sha256(fs.readFileSync(file))]);
  } }
  visit(directory); return rows.sort((a, b) => a[0].localeCompare(b[0]));
}
async function main() {
  const out = fs.mkdtempSync(path.join(root, 'test-output', 'scheme-url-exports-'));
  const report = { methodology: 'Synthetic hidden-process HTML export mechanism gate. Fresh profile/session per fixture; frozen source or explicit final EXE. Durations are observations, never performance thresholds. No OS-input, network-navigation, or IME acceptance claim. Reference parser is byte-locked 0.3.13; HTML reference uses existing export sanitization, never weakens it.', referenceSha256, scriptSha256: sha256(fs.readFileSync(__filename)), helperSha256: sha256(fs.readFileSync(path.join(__dirname, 'scheme-url-fixtures.js'))), cases: [] };
  const save = () => fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log('OUTPUT', out); save();
  const render = referenceEngine(root);
  const cases = fixtures().map(fixture => ({ ...fixture, referenceHtml: render(fixture.text) }));
  for (const fixture of cases) assert(fixture.referenceHtml.startsWith('<p>'), 'Fixtures must stay single-paragraph shapes');
  if (process.argv.includes('--fixtures-only')) {
    report.cases = cases.map(({ name, bytes, sha256: hash, referenceHtml }) => ({ name, bytes, fixtureSha256: hash, referenceHtmlSha256: sha256(referenceHtml) }));
    report.fixtureChecksPassed = true; save(); console.log(JSON.stringify(report)); return;
  }
  const executable = process.env.MDDOC_EXECUTABLE && path.resolve(process.env.MDDOC_EXECUTABLE);
  const snapshot = path.join(out, 'frozen-source');
  if (executable) {
    report.executableSha256 = sha256(fs.readFileSync(executable));
    report.asarSha256 = sha256(fs.readFileSync(path.join(path.dirname(executable), 'resources', 'app.asar')));
  } else {
    fs.mkdirSync(snapshot); fs.cpSync(path.join(root, 'src'), path.join(snapshot, 'src'), { recursive: true });
    fs.copyFileSync(path.join(root, 'package.json'), path.join(snapshot, 'package.json'));
    report.sourceManifest = manifest(snapshot);
  }
  save();
  const { _electron: electron } = require('playwright');
  for (const fixture of cases) {
    const { name, text, referenceHtml } = fixture, directory = path.join(out, name);
    fs.mkdirSync(directory);
    const file = path.join(directory, 'synthetic.md'), target = path.join(directory, 'export.html'), profile = path.join(directory, 'data');
    fs.writeFileSync(file, text); fs.writeFileSync(path.join(directory, 'reference.html'), referenceHtml);
    const row = { name, bytes: fixture.bytes, utf16: text.length, fixtureSha256: fixture.sha256, referenceHtmlSha256: sha256(referenceHtml) };
    report.cases.push(row); save();
    let app, child, watchdog;
    try {
      app = await electron.launch({ ...(executable ? { executablePath: executable, args: [file] } : { args: [snapshot, file] }), env: { ...process.env, MDDOC_TEST_DATA: profile, MDDOC_TEST_HIDDEN: '1' }, timeout: 30000 });
      child = app.process(); row.ownedPid = child.pid;
      watchdog = setTimeout(() => { row.timedOut = true; save(); killOwned(child); }, 90000);
      const page = await bounded(app.firstWindow(), 'first window');
      await bounded(page.waitForFunction(() => window.appReady, {}, { timeout: 60000 }), 'ready');
      const identity = await bounded(app.evaluate(({ app, BrowserWindow }) => ({ version: app.getVersion(), packaged: app.isPackaged, userData: app.getPath('userData'), sessionData: app.getPath('sessionData'), hidden: BrowserWindow.getAllWindows().every(w => !w.isVisible()) })), 'identity');
      assert.equal(canonical(identity.userData), canonical(profile));
      assert.equal(canonical(identity.sessionData), canonical(path.join(profile, 'session')));
      assert.equal(identity.packaged, Boolean(executable)); assert(identity.hidden);
      row.identity = { version: identity.version, packaged: identity.packaged, hidden: true, isolatedUserData: true, isolatedSessionData: true };
      const initial = await bounded(page.evaluate(async () => ({ current: current(), sourceMode, document: (await desktop.bootstrap()).document })), 'initial state');
      assert.equal(initial.document.text, text); assert.equal(initial.document.dirty, false);
      row.sourceMode = initial.sourceMode; row.initialCurrentSha256 = sha256(initial.current);
      await bounded(page.evaluate(() => {
        window.__schemeStages = [];
        function wrap(object, key) {
          const original = object[key];
          object[key] = function (...args) {
            __schemeStages.push({ stage: key + ':begin', ms: performance.now() });
            const result = original.apply(this, args);
            const end = value => { __schemeStages.push({ stage: key + ':end', ms: performance.now() }); return value; };
            return result && typeof result.then === 'function' ? result.then(end) : end(result);
          };
        }
        for (const name of ['current', 'flush', 'prepareExport']) wrap(window, name);
        const originalNew = Lute.New;
        Lute.New = function (...args) { const lute = originalNew.apply(this, args); wrap(lute, 'Md2HTML'); return lute; };
      }), 'instrument');
      await bounded(app.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, target), 'export dialog');
      const start = Date.now();
      await bounded(page.evaluate(() => command('export-html')), 'export'); row.exportMs = Date.now() - start;
      row.stages = await bounded(page.evaluate(() => __schemeStages), 'stages');
      const stages = row.stages.map(x => x.stage), flushEnd = stages.indexOf('flush:end'), parseBegin = stages.indexOf('Md2HTML:begin'), parseEnd = stages.indexOf('Md2HTML:end');
      assert(stages.indexOf('flush:begin') >= 0 && flushEnd > stages.indexOf('flush:begin'));
      assert(stages.indexOf('current:end') >= 0 && stages.indexOf('current:end') < parseBegin);
      assert(parseBegin > flushEnd && parseEnd > parseBegin && stages.indexOf('prepareExport:end') > parseEnd);
      row.md2htmlMs = row.stages[parseEnd].ms - row.stages[parseBegin].ms;
      assert(fs.existsSync(target), await page.locator('#toast').textContent());
      const html = fs.readFileSync(target, 'utf8'); row.outputBytes = Buffer.byteLength(html); row.outputSha256 = sha256(html);
      const content = await bounded(page.evaluate(({ html, referenceHtml }) => {
        const read = article => ({ text: article.textContent.trim(), links: [...article.querySelectorAll('a')].map(a => ({ text: a.textContent, href: a.getAttribute('href') })) });
        const doc = new DOMParser().parseFromString(html, 'text/html');
        // Reference only gets the same already-required sanitizer, not candidate Lute.
        const expected = new DOMParser().parseFromString(DOMPurify.sanitize(referenceHtml, { FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'audio', 'video', 'style'], FORBID_ATTR: ['srcset'], ADD_ATTR: ['target'] }), 'text/html');
        return { actual: read(doc.querySelector('article')), expected: read(expected.body), csp: doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content };
      }, { html, referenceHtml }), 'verify HTML');
      assert.deepEqual(content.actual.text.match(/\S+/g), content.expected.text.match(/\S+/g), 'Every visible token must survive in exact order');
      assert.equal(content.actual.text, content.expected.text, 'Full visible text must match the locked reference, not Markdown input');
      assert.deepEqual(content.actual.links, content.expected.links, 'Anchor text, href and ordering must match the locked reference');
      assert(content.csp.includes("script-src 'none'"));
      row.visibleTextSha256 = sha256(content.actual.text); row.visibleTokenCount = content.actual.text.match(/\S+/g).length; row.links = content.actual.links.length; row.linksSha256 = sha256(JSON.stringify(content.actual.links));
      fs.writeFileSync(path.join(directory, 'content-check.json'), JSON.stringify(content, null, 2));
      const checks = await bounded(page.evaluate(async () => {
        const afterExport = current(); await flush(); const afterFlush = current();
        const dirtyAfterFlush = (await desktop.bootstrap()).document.dirty;
        await command('save');
        return { afterExport, afterFlush, afterSave: current(), dirtyAfterFlush, saved: (await desktop.bootstrap()).document, stagingNodes: document.querySelector('#export-stage').childElementCount };
      }), 'current flush save');
      assert.equal(checks.afterExport, initial.current); assert.equal(checks.afterFlush, initial.current); assert.equal(checks.afterSave, initial.current);
      assert.equal(checks.dirtyAfterFlush, false); assert.equal(checks.saved.dirty, false); assert.equal(checks.saved.text, text);
      assert.equal(fs.readFileSync(file, 'utf8'), text, 'Save/export must leave original synthetic bytes unchanged');
      assert.equal(checks.stagingNodes, 0); assert.equal(await bounded(app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 'window cleanup'), 1);
      row.currentFlushSaveUnchanged = true; row.originalSha256After = sha256(fs.readFileSync(file)); row.contentPassed = true;
    } catch (error) { row.error = error.stack; }
    finally {
      clearTimeout(watchdog); save();
      row.processCleanup = await cleanupOwnedApp(app, child, 2000);
      if (!row.processCleanup.safeToContinue) row.error ||= 'Normal owned-process cleanup unconfirmed; remaining cases stopped.';
      if (row.timedOut) row.error ||= 'Safety watchdog fired.';
      row.passed = row.contentPassed === true && !row.error;
      save(); fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(row, null, 2));
    }
    console.log(JSON.stringify({ name, passed: row.passed, exportMs: row.exportMs, error: row.error, cleanup: row.processCleanup }));
    if (!row.passed) throw Error(name + ': ' + row.error);
  }
  report.passed = true; save(); console.log('REPORT', path.join(out, 'report.json'));
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
