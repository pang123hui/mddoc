'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-distribution-git-'));
function git(args, input) {
  const result = spawnSync('git', args, { cwd: repo, input, encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  return result;
}
assert.equal(git(['init', '--quiet']).status, 0);
for (const name of ['.gitignore', '.gitattributes']) fs.copyFileSync(path.join(root, name), path.join(repo, name));
function ignored(files) {
  const result = git(['check-ignore', '--no-index', '-z', '--stdin'], files.join('\0') + '\0');
  assert([0, 1].includes(result.status), result.stderr);
  return result.stdout.split('\0').filter(Boolean);
}

test('Git excludes the entire generated portable runtime including new dependency names', () => {
  const files = ['MdDoc.exe', 'chrome_100_percent.pak', 'chrome_200_percent.pak',
    'd3dcompiler_47.dll', 'dxcompiler.dll', 'electron_wer.dll', 'ffmpeg.dll', 'icudtl.dat',
    'LICENSE', 'LICENSE.electron.txt', 'LICENSES.chromium.html', 'README.md', 'CHANGELOG.md',
    'THIRD-PARTY-NOTICES.txt', 'resources.pak', 'snapshot_blob.bin', 'v8_context_snapshot.bin',
    'vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll', 'locales/en-US.pak',
    'locales/zh-CN.pak', 'locales/fr.pak', 'resources/app.asar'];
  const generated = [...files, 'future-runtime.bin', 'resources/new-library.dll'].map(file => 'dist/win-unpacked/' + file);
  assert.deepEqual(ignored(generated), generated);
});

test('Git excludes user data, credentials, caches, unknown files and duplicate archives', () => {
  const files = ['data/recovery.json', 'test-output/report.json', 'node_modules/pkg/index.js',
    'dist/builder-debug.yml', 'dist/MdDoc-0.3.8-Windows-x64.zip', 'dist/old-version/MdDoc.exe',
    'dist/win-unpacked/data/recovery.json', 'dist/win-unpacked/data/preferences.json',
    'dist/win-unpacked/data/session/Cache/data_0', 'dist/win-unpacked/data/MdDoc.exe',
    'dist/win-unpacked/personal.md', 'dist/win-unpacked/.env', 'dist/win-unpacked/id_ed25519',
    'dist/win-unpacked/debug.log', 'dist/win-unpacked/document.md.bak',
    'dist/win-unpacked/resources/private.json', 'dist/win-unpacked/resources/data/recovery.json',
    'dist/win-unpacked/locales/private.md', '.env', '.ssh/id_rsa'];
  assert.deepEqual(ignored(files), files);
});

test('Git preserves every packaged byte instead of converting line endings', () => {
  const files = ['MdDoc.exe', 'ffmpeg.dll', 'resources/app.asar', 'locales/zh-CN.pak',
    'README.md', 'CHANGELOG.md', 'LICENSES.chromium.html', 'vk_swiftshader_icd.json']
    .map(file => 'dist/win-unpacked/' + file);
  const result = git(['check-attr', '-z', '--stdin', 'text', 'diff', 'merge'], files.join('\0') + '\0');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.split('\0').filter(Boolean), files.flatMap(file => ['text', 'diff', 'merge'].flatMap(attribute => [file, attribute, 'unset'])));
});

test('source build scripts remain trackable and BAT uses Windows line endings', () => {
  const files = ['build-update.bat', 'scripts/update-windows.js', 'scripts/pack.js', 'package.json', 'package-lock.json'];
  assert.deepEqual(ignored(files), []);
  const result = git(['check-attr', 'eol', '--', 'build-update.bat']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /build-update.bat: eol: crlf/);
});

test('first source-only pull removes tracked runtime but preserves untracked data and an external backup', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-migrate-test-'));
  const origin = path.join(parent, 'origin'), client = path.join(parent, 'client'), backup = path.join(parent, 'backup');
  fs.mkdirSync(origin);
  const at = (cwd, args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  at(origin, ['init', '--quiet']);
  fs.mkdirSync(path.join(origin, 'dist', 'win-unpacked'), { recursive: true });
  fs.writeFileSync(path.join(origin, 'dist', 'win-unpacked', 'MdDoc.exe'), 'synthetic old runtime');
  fs.writeFileSync(path.join(origin, '.gitignore'), 'data/\n');
  at(origin, ['add', '.']);
  const commit = cwd => at(cwd, ['-c', 'user.name=MdDoc Test', '-c', 'user.email=test@example.invalid', 'commit', '--quiet', '-m', 'Synthetic migration fixture']);
  commit(origin);
  at(parent, ['clone', '--quiet', origin, client]);
  fs.mkdirSync(path.join(client, 'dist', 'win-unpacked', 'data'));
  fs.writeFileSync(path.join(client, 'dist', 'win-unpacked', 'data', 'recovery.json'), 'synthetic private draft');
  fs.cpSync(path.join(client, 'dist'), backup, { recursive: true });
  fs.writeFileSync(path.join(origin, '.gitignore'), '/dist/\ndata/\n');
  at(origin, ['rm', '-r', '--cached', '--', 'dist']);
  assert.equal(fs.readFileSync(path.join(origin, 'dist', 'win-unpacked', 'MdDoc.exe'), 'utf8'), 'synthetic old runtime');
  at(origin, ['add', '.gitignore']); commit(origin);
  at(client, ['pull', '--ff-only']);
  assert.equal(fs.existsSync(path.join(client, 'dist', 'win-unpacked', 'MdDoc.exe')), false);
  assert.equal(fs.readFileSync(path.join(client, 'dist', 'win-unpacked', 'data', 'recovery.json'), 'utf8'), 'synthetic private draft');
  assert.equal(fs.readFileSync(path.join(backup, 'win-unpacked', 'MdDoc.exe'), 'utf8'), 'synthetic old runtime');
  assert.equal(fs.readFileSync(path.join(backup, 'win-unpacked', 'data', 'recovery.json'), 'utf8'), 'synthetic private draft');
});