'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkRuntime, checkLock } = require('../scripts/update-windows');
const { copyPortableExtras, replaceRelease, assertPlainAncestors } = require('../scripts/pack');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-update-test-'));

test('build prerequisites reject unsupported Node, npm, OS and architecture', () => {
  for (const version of ['20.19.0', '22.11.9', 'garbage']) assert.throws(() => checkRuntime('win32', 'x64', version, '10.0.0'), /Node/);
  for (const version of ['9.9.0', 'garbage']) assert.throws(() => checkRuntime('win32', 'x64', '24.15.0', version), /npm/);
  assert.throws(() => checkRuntime('linux', 'x64', '24.15.0', '11.12.1'), /Windows x64/);
  assert.throws(() => checkRuntime('win32', 'arm64', '24.15.0', '11.12.1'), /Windows x64/);
  for (const version of ['22.12.0', '24.15.0']) assert.doesNotThrow(() => checkRuntime('win32', 'x64', version, '10.0.0'));
});

test('lock validation checks the matching package and pinned dependency definitions', () => {
  const root = temp(), pkg = { name: 'test', version: '1.0.0', dependencies: { a: '1.0.0' }, devDependencies: { b: '2.0.0' } };
  const lock = { name: pkg.name, version: pkg.version, lockfileVersion: 3, packages: { '': { ...pkg } } };
  const save = () => { fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg)); fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify(lock)); };
  save(); assert.doesNotThrow(() => checkLock(root));
  lock.packages[''].dependencies = { a: '2.0.0' }; save(); assert.throws(() => checkLock(root), /dependencies differ/);
  lock.version = '2.0.0'; save(); assert.throws(() => checkLock(root), /inconsistent/);
});

test('extra user files survive while new runtime files stay new', () => {
  const root = temp(), previous = path.join(root, 'previous'), next = path.join(root, 'next');
  fs.mkdirSync(path.join(previous, 'notes'), { recursive: true });
  fs.mkdirSync(path.join(previous, 'data'));
  fs.writeFileSync(path.join(previous, 'notes', '私人.md'), 'unchanged');
  fs.writeFileSync(path.join(previous, 'MdDoc.exe'), 'old');
  fs.writeFileSync(path.join(previous, 'data', 'recovery.json'), 'private');
  fs.mkdirSync(next);
  fs.writeFileSync(path.join(next, 'MdDoc.exe'), 'new');
  copyPortableExtras(previous, next);
  assert.equal(fs.readFileSync(path.join(next, 'MdDoc.exe'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(next, 'notes', '私人.md'), 'utf8'), 'unchanged');
  assert.equal(fs.existsSync(path.join(next, 'data')), false, 'data is handled separately');
  assert.equal(fs.readFileSync(path.join(previous, 'notes', '私人.md'), 'utf8'), 'unchanged');
});

test('a user directory conflicting with a runtime file blocks replacement', () => {
  const root = temp(), previous = path.join(root, 'previous'), next = path.join(root, 'next');
  fs.mkdirSync(path.join(previous, 'MdDoc.exe'), { recursive: true }); fs.mkdirSync(next);
  fs.writeFileSync(path.join(next, 'MdDoc.exe'), 'new');
  assert.throws(() => copyPortableExtras(previous, next), /conflict/);
});

function releaseFixture() {
  const root = temp(), dist = path.join(root, 'dist'), staging = path.join(root, 'stage');
  fs.mkdirSync(dist); fs.mkdirSync(staging);
  const names = ['win-unpacked', 'MdDoc-1.0.0-Windows-x64.zip'];
  for (const [dir, content] of [[dist, 'old'], [staging, 'new']]) {
    fs.mkdirSync(path.join(dir, names[0]));
    fs.writeFileSync(path.join(dir, names[0], 'MdDoc.exe'), content);
    fs.writeFileSync(path.join(dir, names[1]), content);
  }
  fs.writeFileSync(path.join(dist, 'unrelated.txt'), 'private');
  return { dist, staging, names };
}
test('release replacement preserves a recoverable backup and unrelated dist files', () => {
  const { dist, staging, names } = releaseFixture();
  const backup = replaceRelease(staging, dist, names, names);
  assert.equal(fs.readFileSync(path.join(dist, names[0], 'MdDoc.exe'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(backup, names[0], 'MdDoc.exe'), 'utf8'), 'old');
  assert.equal(fs.readFileSync(path.join(dist, 'unrelated.txt'), 'utf8'), 'private');
});
for (let failure = 1; failure <= 4; failure++) {
  test('replacement rollback restores old release when rename ' + failure + ' fails', () => {
    const { dist, staging, names } = releaseFixture(); let count = 0;
    assert.throws(() => replaceRelease(staging, dist, names, names, (a, b) => {
      if (++count === failure) throw new Error('simulated locked file');
      fs.renameSync(a, b);
    }), /previous release restored/);
    for (const [dir, expected] of [[dist, 'old'], [staging, 'new']]) {
      assert.equal(fs.readFileSync(path.join(dir, names[0], 'MdDoc.exe'), 'utf8'), expected);
      assert.equal(fs.readFileSync(path.join(dir, names[1]), 'utf8'), expected);
    }
  });
}
test('linked ancestors are rejected before any build writes', { skip: process.platform !== 'win32' }, () => {
  const root = temp(), target = path.join(root, 'target'), link = path.join(root, 'link');
  fs.mkdirSync(target); fs.symlinkSync(target, link, 'junction');
  assert.throws(() => assertPlainAncestors(path.join(link, 'absent')), /linked build path/);
  assert.doesNotThrow(() => assertPlainAncestors(path.join(target, 'absent')));
});
test('BAT launched outside the repository reports missing Node and returns failure', { skip: process.platform !== 'win32' }, () => {
  const { spawnSync } = require('node:child_process');
  const root = path.resolve(__dirname, '..'), cwd = temp();
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key];
  env.Path = path.join(process.env.SystemRoot, 'System32');
  const result = spawnSync(process.env.ComSpec, ['/d', '/c', 'call "' + path.join(root, 'build-update.bat') + '" --no-pause'],
    { cwd, env, encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /Install Node.js 24 LTS x64/);
});

test('BAT stops on an inconsistent lock and leaves the existing runtime untouched', { skip: process.platform !== 'win32' }, () => {
  const { spawnSync } = require('node:child_process');
  const root = temp(), runtime = path.join(root, 'dist', 'win-unpacked');
  fs.mkdirSync(path.join(root, 'scripts')); fs.mkdirSync(runtime, { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'build-update.bat'), path.join(root, 'build-update.bat'));
  fs.copyFileSync(path.join(__dirname, '..', 'scripts', 'update-windows.js'), path.join(root, 'scripts', 'update-windows.js'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'synthetic', version: '1.0.0' }));
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ name: 'other', version: '2.0.0' }));
  fs.writeFileSync(path.join(runtime, 'MdDoc.exe'), 'old runtime sentinel');
  const result = spawnSync(process.env.ComSpec, ['/d', '/c', 'build-update.bat --no-pause'],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /inconsistent/);
  assert.equal(fs.readFileSync(path.join(runtime, 'MdDoc.exe'), 'utf8'), 'old runtime sentinel');
  assert.equal(fs.existsSync(path.join(root, 'node_modules')), false);
});
for (const lockName of ['update-windows.lock', 'pack.lock', 'build.lock']) test('a pre-existing '+lockName+' is not removed and blocks dependency installation', { skip: process.platform !== 'win32' }, () => {
  const { spawnSync } = require('node:child_process');
  const root = temp(), pkg = { name: 'synthetic', version: '1.0.0', dependencies: {}, devDependencies: {} };
  fs.mkdirSync(path.join(root, 'scripts')); fs.mkdirSync(path.join(root, 'test-output'));
  for (const name of ['update-windows.js', 'pack.js', 'build-lock.js']) fs.copyFileSync(path.join(__dirname, '..', 'scripts', name), path.join(root, 'scripts', name));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg));
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ ...pkg, lockfileVersion: 3, packages: { '': pkg } }));
  const lock = path.join(root, 'test-output', lockName);
  fs.writeFileSync(lock, 'another build sentinel');
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'update-windows.js')],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /Another update or pack may be running/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'another build sentinel');
  assert.equal(fs.existsSync(path.join(root, 'node_modules')), false);
});