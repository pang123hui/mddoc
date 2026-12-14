'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { releaseEntries, stagingEntries, copyPortableData, findBlockingProcesses, parseProcessListOutput, assertNotRunning } = require('../scripts/pack');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-pack-test-'));

test('release cleanup selects only known output names', () => {
  const dir = temp();
  for (const name of ['MdDoc-0.1.0-Windows-x64.zip', 'MdDoc-0.1.1-Windows-x64.zip', 'builder-debug.yml', 'notes.md', 'OtherApp-0.1.0-Windows-x64.zip']) fs.writeFileSync(path.join(dir, name), 'test');
  fs.mkdirSync(path.join(dir, 'win-unpacked'));
  fs.mkdirSync(path.join(dir, 'personal-folder'));
  assert.deepEqual(releaseEntries(dir).sort(), ['MdDoc-0.1.0-Windows-x64.zip', 'MdDoc-0.1.1-Windows-x64.zip', 'builder-debug.yml', 'win-unpacked'].sort());
});

test('portable preferences and recovery data survive without changing the source', () => {
  const dir = temp(), previous = path.join(dir, 'previous'), next = path.join(dir, 'next');
  fs.mkdirSync(path.join(previous, 'data', 'nested'), { recursive: true });
  const content = Buffer.from('草稿\r\n');
  fs.writeFileSync(path.join(previous, 'data', 'nested', 'recovery.json'), content);
  copyPortableData(previous, next);
  assert.deepEqual(fs.readFileSync(path.join(next, 'data', 'nested', 'recovery.json')), content);
  assert.deepEqual(fs.readFileSync(path.join(previous, 'data', 'nested', 'recovery.json')), content);
  assert.throws(() => copyPortableData(previous, next), /unexpectedly contains data/);
});

test('a fresh installation does not create a data directory in the build', () => {
  const dir = temp();
  copyPortableData(path.join(dir, 'missing'), path.join(dir, 'next'));
  assert.equal(fs.existsSync(path.join(dir, 'next', 'data')), false);
});

test('interactive electron-builder config is retained in staging, not published', () => {
  const dir = temp(), zip = 'MdDoc-0.3.11-Windows-x64.zip';
  fs.mkdirSync(path.join(dir, 'win-unpacked'));
  for (const file of [zip, 'builder-debug.yml', 'builder-effective-config.yaml']) fs.writeFileSync(path.join(dir, file), 'synthetic build output');
  assert.deepEqual(stagingEntries(dir, zip).sort(), ['win-unpacked', zip, 'builder-debug.yml'].sort());
  assert.equal(fs.readFileSync(path.join(dir, 'builder-effective-config.yaml'), 'utf8'), 'synthetic build output');
});
test('genuinely unknown staging names are reported and retained', () => {
  const dir = temp();
  fs.writeFileSync(path.join(dir, 'unexpected-note.txt'), 'do not delete');
  assert.throws(() => stagingEntries(dir, 'MdDoc-0.3.11-Windows-x64.zip'), /unexpected-note\.txt/);
  assert.equal(fs.readFileSync(path.join(dir, 'unexpected-note.txt'), 'utf8'), 'do not delete');
});
test('a diagnostic directory is not accepted as the official regular file', () => {
  const dir = temp(); fs.mkdirSync(path.join(dir, 'builder-effective-config.yaml'));
  assert.throws(() => stagingEntries(dir, 'MdDoc-0.3.11-Windows-x64.zip'), /regular file/);
});
test('an unexpected version ZIP cannot be published with the current release', () => {
  const dir = temp(); fs.writeFileSync(path.join(dir, 'MdDoc-0.1.0-Windows-x64.zip'), 'old fixture');
  assert.throws(() => stagingEntries(dir, 'MdDoc-0.3.11-Windows-x64.zip'), /MdDoc-0.1.0/);
});
test('a linked diagnostic is rejected without reading or deleting its target', { skip: process.platform !== 'win32' }, () => {
  const dir = temp(), target = temp();
  fs.writeFileSync(path.join(target, 'sentinel.txt'), 'private sentinel');
  fs.symlinkSync(target, path.join(dir, 'builder-effective-config.yaml'), 'junction');
  assert.throws(() => stagingEntries(dir, 'MdDoc-0.3.11-Windows-x64.zip'), /regular file/);
  assert.equal(fs.readFileSync(path.join(target, 'sentinel.txt'), 'utf8'), 'private sentinel');
});

test('process guard ignores terminated 0-thread 0-handle ghost stubs while failing closed on live or unknown processes', () => {
  const dist = path.join('D:', 'MdDoc', 'dist');
  const distExe = path.join(dist, 'win-unpacked', 'MdDoc.exe');
  assert.deepEqual(findBlockingProcesses([{ id: 44556, path: null, threads: 0, handles: 0 }], dist), []);
  assert.deepEqual(findBlockingProcesses([{ id: 1001, path: path.join('C:', 'Other', 'MdDoc.exe'), threads: 8, handles: 120 }], dist), []);
  assert.doesNotThrow(() => assertNotRunning(dist, dist, () => [{ id: 44556, path: null, threads: 0, handles: 0 }]));

  for (const proc of [
    { id: 1, path: null, threads: 1, handles: 0 },
    { id: 2, path: null, threads: 0, handles: 1 },
    { id: 3, path: null, threads: null, handles: null },
    { id: 4, path: distExe, threads: 12, handles: 240 },
    { id: 5, path: distExe, threads: 0, handles: 0 },
    { id: 7, path: path.join(dist, 'win-unpacked', 'sub', '..', 'MdDoc.exe'), threads: 1, handles: 10 },
  ]) {
    assert.equal(findBlockingProcesses([proc], dist).length, 1, JSON.stringify(proc));
    assert.throws(() => assertNotRunning(dist, dist, () => [proc]), /Close MdDoc before packing/);
  }
});

test('process list parser isolates framed JSON from external stdout noise and fails closed on malformed markers', () => {
  assert.deepEqual(parseProcessListOutput('MDDOC_PROCESS_JSON_BEGIN\r\n[]\r\nMDDOC_PROCESS_JSON_END\r\n'), []);
  assert.deepEqual(
    parseProcessListOutput('MDDOC_PROCESS_JSON_BEGIN\r\n{"id":42,"path":null,"threads":0,"handles":0}\r\nMDDOC_PROCESS_JSON_END\r\n'),
    [{ id: 42, path: null, threads: 0, handles: 0 }]
  );
  assert.deepEqual(
    parseProcessListOutput('noise before\r\nMDDOC_PROCESS_JSON_BEGIN\r\n[{"id":1},{"id":2}]\r\nMDDOC_PROCESS_JSON_END\r\n[0x7FFA3C125A00] ANOMALY: meaningless REX prefix used\r\n'),
    [{ id: 1 }, { id: 2 }]
  );
  assert.deepEqual(parseProcessListOutput('MDDOC_PROCESS_JSON_BEGIN\r\n\r\nMDDOC_PROCESS_JSON_END\r\n'), []);
  for (const bad of [
    '',
    '[]',
    'MDDOC_PROCESS_JSON_BEGIN\r\n[]',
    '[]\r\nMDDOC_PROCESS_JSON_END',
    'MDDOC_PROCESS_JSON_END\r\n[]\r\nMDDOC_PROCESS_JSON_BEGIN',
    'MDDOC_PROCESS_JSON_BEGIN\r\nMDDOC_PROCESS_JSON_BEGIN\r\n[]\r\nMDDOC_PROCESS_JSON_END',
    'MDDOC_PROCESS_JSON_BEGIN\r\n[]\r\nMDDOC_PROCESS_JSON_END\r\nMDDOC_PROCESS_JSON_END',
    'MDDOC_PROCESS_JSON_BEGIN\r\n[{"id":\r\nMDDOC_PROCESS_JSON_END',
    'MDDOC_PROCESS_JSON_BEGIN\r\n123\r\nMDDOC_PROCESS_JSON_END',
    'MDDOC_PROCESS_JSON_BEGIN\r\nnull\r\nMDDOC_PROCESS_JSON_END',
  ]) {
    assert.throws(() => parseProcessListOutput(bad));
  }
});