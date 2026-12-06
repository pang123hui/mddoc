'use strict';
// Packaged raw-text performance + correctness matrix. All documents/profiles are synthetic.
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const crypto = require('node:crypto'), os = require('node:os'), { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'raw-performance-matrix-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const exe = path.resolve(process.env.MDDOC_EXECUTABLE || path.join(root, 'dist/win-unpacked/MdDoc.exe'));
const bundle = path.join(path.dirname(exe), 'resources/app.asar');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const version = JSON.parse(require('@electron/asar').extractFile(bundle, 'package.json')).version;
const cases = [];
for (const logicalBytes of [65536, 1048576]) for (const width of [14, 4096]) for (const eol of ['LF', 'CRLF']) {
  const unit = 'a'.repeat(width) + '\n';
  const text = unit.repeat(Math.ceil(logicalBytes / unit.length)).slice(0, logicalBytes);
  cases.push({ id: `${logicalBytes}-${width}-${eol}`, logicalBytes, width, eol, text, lines: text.split('\n').length });
}
const report = {
  createdAt: new Date().toISOString(), version, executable: exe, asarSha256: hash(bundle),
  environment: { node: process.version, cpu: os.cpus()[0]?.model, totalMemoryBytes: os.totalmem() },
  method: 'Three rotated rounds, same packaged EXE, direct file opening, visible fresh isolated profiles. 64 KiB/1 MiB normalized ASCII text, physical line widths 14/4096, LF/CRLF. CRLF files intentionally have more encoded bytes; not equal-size physical files. Natural GC, no OS cache purge. Timing is automated launch/CDP press/save, not native keyboard, IME, clipboard, cold-cache speed, or universal thresholds. Private bytes are private commit; summed working set can double-count shared pages. Undo/redo exact-text checks occur after initial memory samples; saved1 includes this inspection workload. AppReady/geometry timings are not a paint-completion guarantee. Fail only correctness/integrity; timings are observations.',
  runs: []
};
const saveReport = () => fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
let app;
async function sample(page) {
  return { at: new Date().toISOString(), memory: await app.evaluate(({ app, BrowserWindow }) => {
    const rendererPid = BrowserWindow.getAllWindows()[0].webContents.getOSProcessId();
    const processes = app.getAppMetrics();
    if (processes.some(p => !Number.isFinite(p.memory?.privateBytes) || !Number.isFinite(p.memory?.workingSetSize))) throw Error('Missing memory metrics');
    return { processes, rendererPid, privateKiB: processes.reduce((n, p) => n + p.memory.privateBytes, 0), workingSetKiB: processes.reduce((n, p) => n + p.memory.workingSetSize, 0) };
  }), ui: await page.evaluate(() => ({ sourceMode, kind: documentState.kind, dirty: documentState.dirty, textLength: session.history.text.length })) };
}
(async () => {
  for (let round = 0; round < 3; round++) for (let offset = 0; offset < cases.length; offset++) {
    const c = cases[(round * 3 + offset) % cases.length];
    const folder = path.join(out, `${round + 1}-${c.id}`); fs.mkdirSync(folder);
    const file = path.join(folder, 'fixture.txt'), data = path.join(folder, 'data');
    const encode = text => Buffer.from(c.eol === 'CRLF' ? text.replace(/\n/g, '\r\n') : text);
    const original = encode(c.text); fs.writeFileSync(file, original);
    const run = { round: round + 1, case: c.id, logicalBytes: c.logicalBytes, physicalLineWidth: c.width, eol: c.eol, physicalBytes: original.length, lines: c.lines, samples: {}, stage: 'launch' };
    report.runs.push(run); saveReport();
    const launchStarted = performance.now();
    app = await electron.launch({ executablePath: exe, args: [file], env: { ...process.env, MDDOC_TEST_DATA: data, MDDOC_TEST_HIDDEN: '' }, timeout: 120000 });
    const page = await app.firstWindow({ timeout: 120000 }); await page.waitForFunction(() => window.appReady);
    run.automatedAppReadyMs = performance.now() - launchStarted;
    run.runtime = await app.evaluate(({ app, BrowserWindow }) => ({ version: app.getVersion(), exe: process.execPath, userData: app.getPath('userData'), sessionData: app.getPath('sessionData'), visible: BrowserWindow.getAllWindows()[0].isVisible(), electron: process.versions.electron, chrome: process.versions.chrome }));
    assert.equal(run.runtime.version, version); assert.equal(path.resolve(run.runtime.exe).toLowerCase(), exe.toLowerCase());
    assert.equal(path.resolve(run.runtime.userData).toLowerCase(), data.toLowerCase());
    assert.equal(path.resolve(run.runtime.sessionData).toLowerCase(), path.join(data, 'session').toLowerCase()); assert.equal(run.runtime.visible, true);
    assert.equal(await page.evaluate(() => documentState.path), file);
    const observed = await page.evaluate(() => { const e = document.querySelector('#source'); const s = getComputedStyle(e); return { kind: documentState.kind, length: e.value.length, lines: e.value.split('\n').length, eol: documentState.eol, width: e.clientWidth, height: e.clientHeight, scrollHeight: e.scrollHeight, font: s.font, historyLength: session.history.text.length }; });
    assert.equal(observed.kind, 'txt'); assert.equal(observed.length, c.logicalBytes); assert.equal(observed.historyLength, c.logicalBytes); assert.equal(observed.lines, c.lines); assert.equal(observed.eol, c.eol);
    run.layout = observed; run.automatedGeometryReadyMs = performance.now() - launchStarted; // Not a screenshot/paint completion guarantee.
    const settled = performance.now(); await page.waitForTimeout(1000); run.samples.open1 = { elapsedMs: performance.now() - settled, ...await sample(page) };
    await page.waitForTimeout(2000); run.samples.open3 = { elapsedMs: performance.now() - settled, ...await sample(page) };
    const focusStarted = performance.now();
    await page.evaluate(() => { const e = document.querySelector('#source'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
    run.automatedFocusEndMs = performance.now() - focusStarted;
    const keyStarted = performance.now(); await page.keyboard.press('x');
    await page.waitForFunction(n => session.history.text.length === n + 1 && session.history.text.endsWith('x') && documentState.dirty, c.logicalBytes);
    run.cdpPressAndStateMs = performance.now() - keyStarted;
    await page.evaluate(() => command('undo'));
    assert.equal(await page.locator('#source').inputValue(), c.text);
    assert.equal(await page.evaluate(() => session.history.text === cleanText && !documentState.dirty && session.history.canRedo), true);
    await page.evaluate(() => command('redo'));
    assert.equal(await page.locator('#source').inputValue(), c.text + 'x');
    assert.equal(await page.evaluate(() => documentState.dirty), true);
    assert(fs.readFileSync(file).equals(original), 'Editing/undo/redo must not silently save');
    const saveStarted = performance.now(); await page.evaluate(() => command('save')); run.automatedSaveMs = performance.now() - saveStarted;
    assert(fs.readFileSync(file).equals(encode(c.text + 'x')), 'Saved bytes differ from exact expected EOL/text');
    assert.equal(await page.evaluate(() => documentState.dirty), false);
    await page.waitForTimeout(1000); run.samples.saved1 = await sample(page);
    run.stage = 'complete'; run.passed = true; saveReport(); console.log('PASS', run.round, run.case, Math.round(run.automatedAppReadyMs), Math.round(run.cdpPressAndStateMs), Math.round(run.automatedSaveMs));
    await app.evaluate(({ app }) => app.exit(0)); await app.close(); app = null;
  }
  assert.equal(hash(bundle), report.asarSha256); report.passed = true; saveReport(); console.log('OUTPUT', out);
})().catch(async error => { report.error = String(error.stack || error); saveReport(); console.error(error); if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {}); process.exitCode = 1; });
