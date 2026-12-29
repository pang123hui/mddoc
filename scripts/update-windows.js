'use strict';
// Dependency-free entry point: safe to run before node_modules exists.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function withCargoPath(baseEnv) {
  const env = { ...baseEnv };
  const userProfile = env.USERPROFILE || env.HOME || '';
  const cargoHome = env.CARGO_HOME || (userProfile ? path.join(userProfile, '.cargo') : '');
  const cargoBin = cargoHome ? path.join(cargoHome, 'bin') : '';
  if (cargoBin && fs.existsSync(cargoBin) && !(env.PATH || '').toLowerCase().includes(cargoBin.toLowerCase())) {
    env.PATH = cargoBin + path.delimiter + (env.PATH || '');
  }
  return env;
}
function checkRustToolchain(root, env) {
  if (!fs.existsSync(path.join(root, 'src-tauri', 'Cargo.toml'))) return;
  const cargo = spawnSync('cargo', ['--version'], { cwd: root, env, encoding: 'utf8', windowsHide: true });
  if (cargo.error || cargo.status !== 0) {
    throw new Error('Rust stable MSVC toolchain (cargo) is required for the default 0.5.x single-file build. Install from https://rustup.rs/ (or run `npm run pack:electron` manually for the Electron fallback).');
  }
}
function checkRuntime(platform, arch, nodeVersion, npmVersion) {
  if (platform !== 'win32' || arch !== 'x64') throw new Error('Windows x64 and x64 Node.js are required.');
  const node = /^(\d+)\.(\d+)\.(\d+)$/.exec(nodeVersion);
  if (!node || Number(node[1]) < 22 || (Number(node[1]) === 22 && Number(node[2]) < 12)) {
    throw new Error('Node.js 22.12.0 or newer is required by the locked Electron dependencies. Install Node.js 24 LTS x64 from https://nodejs.org/.');
  }
  const npm = /^(\d+)\.\d+\.\d+$/.exec(npmVersion);
  if (!npm || Number(npm[1]) < 10) throw new Error('npm 10 or newer is required. Use npm bundled with Node.js 24 LTS.');
}
function checkLock(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  if (lock.lockfileVersion !== 3 || lock.name !== pkg.name || lock.version !== pkg.version) {
    throw new Error('package-lock.json is missing or inconsistent. Pull the matching source and lock file; do not use npm install to repair it.');
  }
  for (const key of ['dependencies', 'devDependencies']) {
    if (JSON.stringify(lock.packages?.['']?.[key]) !== JSON.stringify(pkg[key])) {
      throw new Error('package.json and package-lock.json dependencies differ. Pull the matching lock file.');
    }
  }
}
function execute(args, root, env, capture = false) {
  // All command arguments are fixed by this script, not paths or user input.
  const result = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm.cmd ' + args.join(' ')],
    { cwd: root, env, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error('npm ' + args.join(' ') + ' failed (exit ' + result.status + '). Stop and check the error above.');
    error.exitCode = Number.isInteger(result.status) && result.status > 0 ? result.status : 1;
    throw error;
  }
  return (result.stdout || '').trim();
}
function main() {
  const root = path.resolve(__dirname, '..');
  let env = { ...process.env, MDDOC_TEST_HIDDEN: '1' };
  delete env.MDDOC_EXECUTABLE;
  delete env.MDDOC_TEST_DATA;
  // Electron's postinstall must not be skipped or redirected to an unofficial mirror.
  if (env.ELECTRON_SKIP_BINARY_DOWNLOAD || env.ELECTRON_MIRROR || env.npm_config_electron_mirror ||
      env.ELECTRON_CUSTOM_DIR || env.ELECTRON_CUSTOM_FILENAME || env.ELECTRON_BUILDER_BINARIES_MIRROR) {
    throw new Error('Electron download overrides are set. Remove them in this terminal and retry using the official download sources.');
  }
  checkRuntime(process.platform, process.arch, process.versions.node, execute(['--version'], root, env, true));
  const git = spawnSync('git', ['--version'], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (git.error || git.status !== 0) throw new Error('Git is required by the distribution safety tests. Install Git for Windows from https://git-scm.com/.');
  checkLock(root);
  const { assertNotRunning, assertPlainAncestors } = require('./pack');
  assertPlainAncestors(root);
  assertPlainAncestors(path.join(root, 'test-output'));
  assertPlainAncestors(path.join(root, 'node_modules'));
  assertPlainAncestors(path.join(root, 'src', 'ui', 'vendor'));
  assertPlainAncestors(path.join(root, 'src-tauri', 'gen'));
  assertNotRunning(path.join(root, 'dist'), root);
  const { acquireBuildLock, releaseBuildLock } = require('./build-lock');
  const lock = acquireBuildLock(root, 'update', env);
  let failure;
  try {
    env = withCargoPath(env);
    checkRustToolchain(root, env);
    const { configureProxyEnvironment } = require('./prepare-electron');
    env = configureProxyEnvironment(env, {
      proxy: execute(['config', 'get', 'proxy'], root, env, true),
      httpsProxy: execute(['config', 'get', 'https-proxy'], root, env, true),
      noProxy: execute(['config', 'get', 'noproxy'], root, env, true),
    });
    console.log('MdDoc local build/update. Close MdDoc first. Git pull is a separate step.');
    console.log('Installing locked dependencies. Internet may be needed for npm, Electron and electron-builder (official npm/GitHub downloads).');
    console.log('Installation replaces generated node_modules only. Never store personal files there.');
    execute(['ci', '--include=dev', '--include=optional', '--ignore-scripts=false', '--engine-strict', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org'], root, env);
    const prepared = spawnSync(process.execPath, [path.join(root, 'scripts', 'prepare-electron.js')],
      { cwd: root, env, stdio: 'inherit', windowsHide: true });
    if (prepared.error) throw prepared.error;
    if (prepared.status !== 0) throw new Error('Electron preparation failed. See the detailed download/extraction error above; the existing application was not replaced.');
    const electron = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
    if (!fs.existsSync(electron)) throw new Error('Electron runtime is missing. Check network/proxy settings, then rerun this BAT.');
    execute(['run', 'build'], root, env);
    execute(['test'], root, env);
    if (fs.existsSync(path.join(root, 'src-tauri', 'Cargo.toml'))) {
      const rustTest = spawnSync('cargo', ['test', '--manifest-path', path.join('src-tauri', 'Cargo.toml'), '--lib', '--locked'],
        { cwd: root, env, stdio: 'inherit', windowsHide: true });
      if (rustTest.error) throw rustTest.error;
      if (rustTest.status !== 0) throw new Error('Rust desktop shell unit tests failed (exit ' + rustTest.status + ').');
    }
    execute(['run', 'test:integration'], root, env);
    // Share ownership only with the one intended nested pack, not npm ci or tests.
    execute(['run', 'pack'], root, { ...env, MDDOC_BUILD_LOCK_TOKEN: lock.env.MDDOC_BUILD_LOCK_TOKEN });
    console.log('SUCCESS: dist\\win-unpacked\\MdDoc.exe is ready. Existing data and extra user files were preserved.');
    console.log('The ZIP contains runtime files only. This script does not pull, commit, push, launch MdDoc or upload files.');
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    releaseBuildLock(lock, failure);
  }
}
module.exports = { checkRuntime, checkLock, withCargoPath, checkRustToolchain };
if (require.main === module) {
  try { main(); } catch (error) {
    console.error('ERROR: ' + error.message);
    console.error('If a download failed, check the network/proxy and access to registry.npmjs.org and GitHub, then retry. Do not disable TLS or use unknown mirrors.');
    console.error('Build/test failures do not replace the old application. See any retained staging/backup path if final replacement was interrupted.');
    process.exitCode = error.exitCode || 1;
  }
}