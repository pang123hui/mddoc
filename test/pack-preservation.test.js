'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { capturePreservation, copyPreservation, verifyPreservation, verifyPreservedOutput, verifyPreviousRelease } = require('../scripts/pack-preservation');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-preserve-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const previous = path.join(root, 'previous'), next = path.join(root, 'next');
  for (const base of [previous, next]) {
    fs.mkdirSync(path.join(base, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(base, 'MdDoc.exe'), base === previous ? 'old runtime' : 'new runtime');
    fs.writeFileSync(path.join(base, 'resources', 'app.asar'), base === previous ? 'old app' : 'new app');
  }
  fs.mkdirSync(path.join(previous, 'data', 'recovery'), { recursive: true });
  fs.writeFileSync(path.join(previous, 'data', 'recovery', 'draft.json'), 'synthetic draft');
  fs.writeFileSync(path.join(previous, 'resources', 'extra.txt'), 'synthetic extra');
  fs.mkdirSync(path.join(previous, 'empty'));
  return { root, previous, next, draft: path.join(previous, 'data', 'recovery', 'draft.json') };
}
test('fresh snapshot preserves data, nested extras and empty directories without replacing runtime', t => {
  const f = fixture(t), s = capturePreservation(f.previous, f.next);
  copyPreservation(s, f.previous, f.next);
  assert.equal(verifyPreservation(s, f.previous, f.next), true);
  assert.equal(fs.readFileSync(path.join(f.next, 'MdDoc.exe'), 'utf8'), 'new runtime');
  assert.equal(fs.readFileSync(path.join(f.next, 'resources', 'extra.txt'), 'utf8'), 'synthetic extra');
  assert.equal(fs.readFileSync(path.join(f.next, 'data', 'recovery', 'draft.json'), 'utf8'), 'synthetic draft');
  assert.ok(fs.statSync(path.join(f.next, 'empty')).isDirectory());
});
test('ignored removed runtime locales are not preserved as user extras', t => {
  const f = fixture(t);
  for (const base of [f.previous, f.next]) fs.mkdirSync(path.join(base, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(f.previous, 'locales', 'fr.pak'), 'old fr');
  fs.writeFileSync(path.join(f.previous, 'locales', 'en-US.pak'), 'old en');
  fs.writeFileSync(path.join(f.next, 'locales', 'en-US.pak'), 'new en');
  const s = capturePreservation(f.previous, f.next, { ignore: relative => /^locales\/[^/]+\.pak$/i.test(relative) });
  copyPreservation(s, f.previous, f.next);
  assert.equal(fs.existsSync(path.join(f.next, 'locales', 'fr.pak')), false);
  assert.equal(fs.readFileSync(path.join(f.next, 'locales', 'en-US.pak'), 'utf8'), 'new en');
  assert.equal(verifyPreservation(s, f.previous, f.next), true);
});
for (const mutation of ['modify', 'add', 'delete', 'replace']) test('source ' + mutation + ' after capture fails before copying', t => {
  const f = fixture(t), s = capturePreservation(f.previous, f.next);
  if (mutation === 'modify') fs.writeFileSync(f.draft, 'changed contents');
  if (mutation === 'add') fs.writeFileSync(path.join(f.previous, 'new.txt'), 'new extra');
  if (mutation === 'delete') fs.unlinkSync(f.draft);
  if (mutation === 'replace') { fs.renameSync(f.draft, f.draft + '.old'); fs.writeFileSync(f.draft, 'synthetic draft'); }
  assert.throws(() => copyPreservation(s, f.previous, f.next), /changed/);
  assert.equal(fs.existsSync(path.join(f.next, 'data')), false);
});
test('changes during copy are detected and both source and copied evidence retained', t => {
  const f = fixture(t), s = capturePreservation(f.previous, f.next), original = fs.copyFileSync;
  t.mock.method(fs, 'copyFileSync', function (...args) { original(...args); fs.writeFileSync(f.draft, 'concurrent change'); });
  assert.throws(() => copyPreservation(s, f.previous, f.next), /changed/);
  assert.equal(fs.readFileSync(f.draft, 'utf8'), 'concurrent change');
  assert.ok(fs.existsSync(path.join(f.next, 'data')));
});
test('last verification detects application restart writes and new or removed data', t => {
  for (const action of ['modify', 'add', 'delete']) {
    const f = fixture(t), s = capturePreservation(f.previous, f.next);
    copyPreservation(s, f.previous, f.next);
    if (action === 'modify') fs.writeFileSync(f.draft, 'restart');
    if (action === 'add') fs.writeFileSync(path.join(f.previous, 'data', 'restart.json'), '{}');
    if (action === 'delete') fs.unlinkSync(f.draft);
    assert.throws(() => verifyPreservation(s, f.previous, f.next), /changed/);
  }
});
test('destination changes, missing extras and unexpected entries fail verification', t => {
  for (const action of ['runtime', 'extra', 'unknown']) {
    const f = fixture(t), s = capturePreservation(f.previous, f.next);
    copyPreservation(s, f.previous, f.next);
    if (action === 'runtime') fs.writeFileSync(path.join(f.next, 'MdDoc.exe'), 'tampered');
    if (action === 'extra') fs.unlinkSync(path.join(f.next, 'resources', 'extra.txt'));
    if (action === 'unknown') fs.writeFileSync(path.join(f.next, 'unknown.txt'), 'unexpected');
    assert.throws(() => verifyPreservation(s, f.previous, f.next), /changed/);
  }
});
test('retry with a clean candidate takes current data instead of stale snapshot', t => {
  const f = fixture(t), stale = capturePreservation(f.previous, f.next);
  fs.writeFileSync(f.draft, 'latest');
  assert.throws(() => copyPreservation(stale, f.previous, f.next), /changed/);
  copyPreservation(capturePreservation(f.previous, f.next), f.previous, f.next);
  assert.equal(fs.readFileSync(path.join(f.next, 'data', 'recovery', 'draft.json'), 'utf8'), 'latest');
});
test('data in candidate and runtime/extra type conflicts are refused', t => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.next, 'DATA'));
  assert.throws(() => capturePreservation(f.previous, f.next), /contains data/);
  fs.rmdirSync(path.join(f.next, 'DATA'));
  fs.mkdirSync(path.join(f.next, 'resources', 'extra.txt'));
  assert.throws(() => capturePreservation(f.previous, f.next), /type conflict/);
});
test('missing old release remains missing and snapshot cannot target another directory', t => {
  const f = fixture(t), missing = path.join(f.root, 'absent');
  const s = capturePreservation(missing, f.next);
  copyPreservation(s, missing, f.next);
  assert.equal(fs.existsSync(missing), false);
  assert.throws(() => verifyPreservation(s, f.previous, f.next), /different paths/);
  assert.throws(() => capturePreservation(f.next, f.next), /separate/);
});
test('junctions in source and ancestors fail without touching target', { skip: process.platform !== 'win32' }, t => {
  const f = fixture(t), link = path.join(f.previous, 'linked');
  fs.symlinkSync(f.next, link, 'junction');
  assert.throws(() => capturePreservation(f.previous, f.next), /Linked/);
  fs.unlinkSync(link);
  fs.symlinkSync(f.previous, path.join(f.root, 'alias'), 'junction');
  assert.throws(() => capturePreservation(path.join(f.root, 'alias'), f.next), /Linked/);
});
test('read/share-lock failure is not accepted as an empty source', { skip: process.platform !== 'win32', timeout: 15000 }, async t => {
  const f = fixture(t);
  const script = `$f=[System.IO.File]::Open('${f.draft.replace(/'/g, "''")}','Open','ReadWrite','None'); Write-Output 'LOCKED'; Start-Sleep -Seconds 3; $f.Dispose()`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const exited = new Promise(resolve => child.once('exit', resolve));

  await new Promise((resolve, reject) => {
    child.once('error', reject); child.once('exit', () => reject(new Error('Lock fixture exited early')));
    child.stdout.on('data', chunk => { if (chunk.toString().includes('LOCKED')) resolve(); });
  });
  try { assert.throws(() => capturePreservation(f.previous, f.next), /EPERM|EACCES|EBUSY|permission|operation not permitted/i); } finally { await exited; }
});

test('post-rename verification checks installed bytes without old source identity', t => {
  const f = fixture(t), s = capturePreservation(f.previous, f.next);
  copyPreservation(s, f.previous, f.next);
  const installed = path.join(f.root, 'installed'), backup = path.join(f.root, 'backup');
  fs.renameSync(f.previous, backup);
  fs.renameSync(f.next, installed);
  assert.equal(verifyPreservedOutput(s, installed), true);
  assert.throws(() => verifyPreservation(s, backup, installed), /different paths/);
});
for (const mutation of ['runtime', 'data', 'extra', 'added', 'deleted']) test('post-rename verification refuses ' + mutation + ' tampering', t => {
  const f = fixture(t), s = capturePreservation(f.previous, f.next);
  copyPreservation(s, f.previous, f.next);
  const installed = path.join(f.root, 'installed');
  fs.renameSync(f.next, installed);
  if (mutation === 'runtime') fs.writeFileSync(path.join(installed, 'MdDoc.exe'), 'tampered runtime');
  if (mutation === 'data') fs.writeFileSync(path.join(installed, 'data', 'recovery', 'draft.json'), 'tampered data');
  if (mutation === 'extra') fs.writeFileSync(path.join(installed, 'resources', 'extra.txt'), 'tampered extra');
  if (mutation === 'added') fs.writeFileSync(path.join(installed, 'unexpected.txt'), 'added');
  if (mutation === 'deleted') fs.unlinkSync(path.join(installed, 'resources', 'extra.txt'));
  assert.throws(() => verifyPreservedOutput(s, installed), /changed/);
  assert.equal(fs.readFileSync(f.draft, 'utf8'), 'synthetic draft');
});

for (const mutation of ['growing', 'short']) test('hashing refuses ' + mutation + ' read without unbounded EOF scanning', t => {
  const f = fixture(t), open = fs.openSync, read = fs.readSync;
  let watched, requests = [], changed = false;
  const initialSize = fs.statSync(f.draft).size;
  t.mock.method(fs, 'openSync', function (file, ...args) {
    const fd = open(file, ...args);
    if (file === f.draft) watched = fd;
    return fd;
  });
  t.mock.method(fs, 'readSync', function (fd, buffer, offset, length, position) {
    if (fd !== watched) return read(fd, buffer, offset, length, position);
    requests.push(length);
    if (mutation === 'short') return 0;
    const count = read(fd, buffer, offset, length, position);
    if (!changed) { changed = true; fs.appendFileSync(f.draft, 'growing source'); }
    return count;
  });
  assert.throws(() => capturePreservation(f.previous, f.next), /changed/);
  assert.deepEqual(requests, mutation === 'short' ? [initialSize] : [initialSize, 1]);
});

test('relocated previous release verifies content independently of rename metadata',t=>{
  const f=fixture(t), snapshot=capturePreservation(f.previous,f.next), backup=path.join(f.root,'backup');
  fs.renameSync(f.previous,backup);
  assert.equal(verifyPreviousRelease(snapshot,backup),true);
  fs.writeFileSync(path.join(backup,'data/recovery/draft.json'),'late backup change');
  assert.throws(()=>verifyPreviousRelease(snapshot,backup),/changed/);
});
test('absent previous runtime verifies as empty and rejects unexpected backup entries',t=>{
  const f=fixture(t), missing=path.join(f.root,'missing'), snapshot=capturePreservation(missing,f.next), backup=path.join(f.root,'backup');
  assert.equal(verifyPreviousRelease(snapshot,backup),true);
  fs.mkdirSync(backup);
  assert.throws(()=>verifyPreviousRelease(snapshot,backup),/changed/);
});