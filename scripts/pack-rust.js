'use strict';
// Rust + Tauri 2 single-file portable packager for Windows x64.
// Reuses scripts/pack.js safety guards: plain ancestors, running-process guard,
// exclusive build-lock, atomic staging replacement with rollback, Recycle Bin cleanup,
// and preservation of existing portable data/ (while excluding legacy Electron runtime files).
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const packCommon = require('./pack');

const LEGACY_ELECTRON_TOP_FILES = new Set([
  'chrome_100_percent.pak',
  'chrome_200_percent.pak',
  'd3dcompiler_47.dll',
  'dxcompiler.dll',
  'dxil.dll',
  'electron_wer.dll',
  'ffmpeg.dll',
  'icudtl.dat',
  'libegl.dll',
  'libglesv2.dll',
  'license.electron.txt',
  'licenses.chromium.html',
  'resources.pak',
  'snapshot_blob.bin',
  'v8_context_snapshot.bin',
  'vk_swiftshader.dll',
  'vk_swiftshader_icd.json',
  'vulkan-1.dll',
]);

const LEGACY_ELECTRON_TOP_DIRS = new Set(['locales', 'resources', 'swiftshader']);
const DOC_FILES = ['README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.txt', 'CHANGELOG.md'];
const CHROMIUM_SESSION_MARKERS = new Set([
  'code cache',
  'gpucache',
  'gpupersistentcache',
  'grshadercache',
  'local storage',
  'network',
  'session storage',
  'shadercache',
]);
const USER_DOC_EXT_RE = /\.(?:md|markdown|mdown|txt|c|h|html|htm|bak|zip|csv|xlsx|docx|pdf|png|jpg|jpeg|webp|gif|bmp)$/i;

function isOrphanDataTempFile(name) {
  return /^(?:preferences|recovery)\.json\.[0-9a-f]{12}\.tmp$/i.test(name);
}

function treeContainsUserDocument(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (treeContainsUserDocument(full)) return true;
    } else if (entry.isFile() && USER_DOC_EXT_RE.test(entry.name)) {
      return true;
    }
  }
  return false;
}

function isLegacyElectronSessionCacheDir(sessionDir) {
  if (!fs.existsSync(sessionDir) || !fs.lstatSync(sessionDir).isDirectory()) return false;
  const children = fs.readdirSync(sessionDir);
  const hasMarker = children.some(name => CHROMIUM_SESSION_MARKERS.has(name.toLowerCase()));
  if (!hasMarker) return false;
  return !treeContainsUserDocument(sessionDir);
}

function copyPortableRustData(previousRuntime, nextRuntime) {
  const source = path.join(previousRuntime, 'data');
  if (!fs.existsSync(source)) return;
  packCommon.assertNoLinks(source);
  const destination = path.join(nextRuntime, 'data');
  if (fs.existsSync(destination)) throw new Error('New build unexpectedly contains data.');
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (entry.isFile() && isOrphanDataTempFile(entry.name)) continue;
    if (
      entry.isDirectory() &&
      entry.name.toLowerCase() === 'session' &&
      isLegacyElectronSessionCacheDir(path.join(source, entry.name))
    ) {
      continue;
    }
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
  }
}

function cargoEnv(root) {
  const env = { ...process.env };
  const userProfile = process.env.USERPROFILE || '';
  const cargoHome = process.env.CARGO_HOME || (userProfile ? path.join(userProfile, '.cargo') : '');
  const cargoBin = cargoHome ? path.join(cargoHome, 'bin') : '';
  if (cargoBin && fs.existsSync(cargoBin) && !(env.PATH || '').toLowerCase().includes(cargoBin.toLowerCase())) {
    env.PATH = cargoBin + path.delimiter + (env.PATH || '');
  }
  // Remap all local host/user/workspace paths out of compiled release binary panic & debug strings.
  const remaps = [];
  const addRemap = (from, to) => {
    if (!from) return;
    const resolved = path.resolve(from);
    const variants = new Set([
      resolved,
      resolved.replace(/^[a-z]:/, m => m.toUpperCase()),
      resolved.replace(/^[A-Z]:/, m => m.toLowerCase()),
    ]);
    for (const v of variants) {
      remaps.push('--remap-path-prefix=' + v + '=' + to);
    }
  };
  addRemap(cargoHome, '/cargo');
  addRemap(userProfile, '/user');
  addRemap(root, '/mddoc');
  const existing = env.CARGO_ENCODED_RUSTFLAGS ? env.CARGO_ENCODED_RUSTFLAGS.split('\x1f') : [];
  env.CARGO_ENCODED_RUSTFLAGS = [...existing, ...remaps].join('\x1f');
  return env;
}

function runChecked(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(path.basename(command) + ' failed (' + result.status + ').');
}

function sha256File(filePath) {
  const h = createHash('sha256');
  h.update(fs.readFileSync(filePath));
  return h.digest('hex').toUpperCase();
}

function isLegacyElectronRuntimeEntry(name, isDir) {
  const low = name.toLowerCase();
  if (isDir) return LEGACY_ELECTRON_TOP_DIRS.has(low);
  return LEGACY_ELECTRON_TOP_FILES.has(low);
}

function copyUserExtrasFromPrevious(oldRuntime, newRuntime) {
  if (!fs.existsSync(oldRuntime)) return;
  for (const entry of fs.readdirSync(oldRuntime, { withFileTypes: true })) {
    const low = entry.name.toLowerCase();
    if (low === 'data') continue;
    if (isLegacyElectronRuntimeEntry(entry.name, entry.isDirectory())) continue;
    const from = path.join(oldRuntime, entry.name);
    packCommon.assertNoLinks(from);
    const to = path.join(newRuntime, entry.name);
    if (!fs.existsSync(to)) {
      fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    }
  }
}

function createPortableZip(sourceDir, zipPath, root) {
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const q = v => "'" + v.replace(/'/g, "''") + "'";
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `if (Test-Path -LiteralPath ${q(zipPath)}) { Remove-Item -LiteralPath ${q(zipPath)} -Force }`,
    `[System.IO.Compression.ZipFile]::CreateFromDirectory(${q(sourceDir)}, ${q(zipPath)}, [System.IO.Compression.CompressionLevel]::Optimal, $false)`,
  ].join('; ');
  runChecked(ps, ['-NoProfile', '-NonInteractive', '-Command', script], root);
}

function verifyZipContainsExe(zipPath, root) {
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const q = v => "'" + v.replace(/'/g, "''") + "'";
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `$z = [System.IO.Compression.ZipFile]::OpenRead(${q(zipPath)})`,
    'try {',
    '  $names = @($z.Entries | ForEach-Object { $_.FullName })',
    '  if (-not ($names -contains "MdDoc.exe")) { throw "ZIP missing MdDoc.exe" }',
    '  if ($names | Where-Object { $_ -match "^data/" }) { throw "ZIP unexpectedly contains data/" }',
    '} finally { $z.Dispose() }',
  ].join('; ');
  runChecked(ps, ['-NoProfile', '-NonInteractive', '-Command', script], root);
}

async function packRust(root, pkg, deps = {}) {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('Windows x64 Rust packaging requires Windows x64 Node.js.');
  }
  const dist = path.join(root, 'dist');
  const guard = deps.guard || packCommon.assertNotRunning;
  packCommon.assertPlainAncestors(path.join(root, 'test-output'));
  packCommon.assertPlainAncestors(path.join(root, 'src', 'ui', 'vendor'));
  packCommon.assertPlainAncestors(path.join(root, 'src-tauri', 'gen'));
  packCommon.assertPlainAncestors(dist);
  guard(dist, root);

  const env = cargoEnv(root);
  const tauriDir = path.join(root, 'src-tauri');
  const zipName = `MdDoc-${pkg.version}-Windows-x64.zip`;

  // 1. Rebuild offline CM6 / KaTeX / Mermaid / highlight.js / help assets embedded into Rust binary
  runChecked(process.execPath, [path.join(root, 'scripts', 'build.js')], root, env);

  // 2. Run locked Rust unit tests (populates ~/.cargo/registry/src on fresh machines),
  //    refresh Rust license texts from populated Cargo cache, then compile release single-file EXE
  runChecked('cargo', ['test', '--lib', '--locked'], tauriDir, env);
  runChecked(process.execPath, [path.join(root, 'scripts', 'build.js'), '--rust-help-only'], root, env);
  runChecked('cargo', ['build', '--release', '--locked'], tauriDir, env);

  const builtExe = path.join(tauriDir, 'target', 'release', 'mddoc.exe');
  if (!fs.existsSync(builtExe)) {
    throw new Error('Compiled Rust executable not found: ' + builtExe);
  }

  // 3. Stage clean runtime in test-output before touching dist/
  const staging = path.join(root, 'test-output', 'pack-rust-' + randomUUID());
  const newRuntime = path.join(staging, 'win-unpacked');
  fs.mkdirSync(newRuntime, { recursive: true });

  const stagedExe = path.join(newRuntime, 'MdDoc.exe');
  fs.copyFileSync(builtExe, stagedExe);
  for (const doc of DOC_FILES) {
    const src = path.join(root, doc);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(newRuntime, doc));
    }
  }

  // 4. Smoke-test staged single-file MdDoc.exe in an isolated hidden session before creating ZIP or touching dist/
  if (process.env.MDDOC_SKIP_TAURI_SMOKE !== '1' && !deps.skipSmoke) {
    runChecked(process.execPath, [path.join(root, 'scripts', 'tauri-smoke.js'), '--exe', stagedExe], root, env);
  }

  // 5. Create clean portable ZIP (runtime only, zero user data)
  const stagedZip = path.join(staging, zipName);
  createPortableZip(newRuntime, stagedZip, root);
  verifyZipContainsExe(stagedZip, root);

  // 5. Verify no symlinks in existing dist entries BEFORE copying portable data/ and user extras
  guard(dist, root);
  const previous = packCommon.releaseEntries(dist);
  for (const name of previous) packCommon.assertNoLinks(path.join(dist, name));
  const oldRuntime = path.join(dist, 'win-unpacked');
  copyPortableRustData(oldRuntime, newRuntime);
  copyUserExtrasFromPrevious(oldRuntime, newRuntime);

  // 6. Atomically replace dist/ and send previous release to Recycle Bin
  const names = ['win-unpacked', zipName];
  fs.mkdirSync(dist, { recursive: true });
  const backup = (deps.replace || packCommon.replaceRelease)(staging, dist, names, previous);

  const finalExe = path.join(dist, 'win-unpacked', 'MdDoc.exe');
  const finalZip = path.join(dist, zipName);
  if (!fs.existsSync(finalExe) || !fs.existsSync(finalZip)) {
    throw new Error('Post-install verification failed: MdDoc.exe or ZIP missing in dist/.');
  }

  try {
    const targets = previous.map(n => path.join(backup, n));
    if (targets.length) {
      (deps.recycle || packCommon.recycle)(targets, backup, root);
      console.log('Previous release sent to Recycle Bin.');
    }
  } catch (error) {
    console.warn('New release installed, but some old files could not be recycled. Retained backup: ' + backup + '. ' + error.message);
  }

  const exeMiB = (fs.statSync(finalExe).size / 1024 / 1024).toFixed(2);
  const zipMiB = (fs.statSync(finalZip).size / 1024 / 1024).toFixed(2);
  const zipHash = sha256File(finalZip);
  console.log(`Latest Rust/Tauri 2 release: ${finalZip} (${zipMiB} MiB, SHA-256 ${zipHash})`);
  console.log(`Portable executable: ${finalExe} (${exeMiB} MiB). Existing data preserved.`);
  return { staging, backup, finalExe, finalZip, zipHash };
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const { acquireBuildLock, releaseBuildLock } = require('./build-lock');
  const lock = acquireBuildLock(root, 'pack');
  let failure;
  try {
    return await packRust(root, pkg);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    releaseBuildLock(lock, failure);
  }
}

module.exports = {
  packRust,
  isLegacyElectronRuntimeEntry,
  isLegacyElectronSessionCacheDir,
  isOrphanDataTempFile,
  copyPortableRustData,
  copyUserExtrasFromPrevious,
};
if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
