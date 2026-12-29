'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const TEST_OUTPUT = path.join(ROOT, 'test-output');
const LOCK_NAMES = ['build.lock', 'update-windows.lock', 'pack.lock'];

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function assertEnvironment() {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    fail('npm run verify 需要 Windows x64；当前为 ' + process.platform + ' ' + process.arch + '。');
    return false;
  }
  if (!fs.existsSync(path.join(ROOT, 'node_modules', 'electron', 'package.json'))) {
    fail('未找到 node_modules/electron，请先运行 npm ci。');
    return false;
  }
  for (const name of LOCK_NAMES) {
    const file = path.join(TEST_OUTPUT, name);
    if (fs.existsSync(file)) {
      fail('检测到 ' + file + '。请先确认没有 pack/build-update 在运行；不要直接删除锁。');
      return false;
    }
  }
  return true;
}

function unitFiles() {
  return fs.readdirSync(path.join(ROOT, 'test'))
    .filter(name => name.endsWith('.test.js'))
    .sort()
    .map(name => path.join('test', name));
}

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

function runCommand(label, command, args, env) {
  console.log('\n[' + label + ']');
  const result = spawnSync(command, args, { cwd: ROOT, env, stdio: 'inherit', windowsHide: true });
  if (result.error) {
    console.error('无法执行：' + result.error.message);
    return false;
  }
  if (result.status !== 0) {
    console.error(label + ' 失败，退出码 ' + result.status + '。');
    return false;
  }
  return true;
}

function run(label, args, env) {
  return runCommand(label, process.execPath, args, env);
}

function main() {
  if (!assertEnvironment()) return;
  const env = withCargoPath({ ...process.env, MDDOC_TEST_HIDDEN: '1' });
  for (const name of ['MDDOC_EXECUTABLE', 'MDDOC_TEST_DATA', 'ELECTRON_RUN_AS_NODE', 'MDDOC_BUILD_LOCK_TOKEN']) delete env[name];
  const hasRust = fs.existsSync(path.join(ROOT, 'src-tauri', 'Cargo.toml'));
  const total = hasRust ? 6 : 5;
  let step = 0;
  const nextLabel = title => `${++step}/${total} ${title}`;

  if (!run(nextLabel('发布文档与跨壳版本一致性'), [path.join('scripts', 'release-consistency-check.js')], env)) {
    process.exitCode = 1;
    return;
  }
  if (!run(nextLabel('离线资源构建'), [path.join('scripts', 'build.js')], env)) {
    process.exitCode = 1;
    return;
  }
  if (!run(nextLabel('Node 单元测试'), ['--test', '--test-concurrency=4', '--test-timeout=90000', ...unitFiles()], env)) {
    process.exitCode = 1;
    return;
  }
  if (hasRust) {
    if (!runCommand(nextLabel('Rust 桌面壳单元测试'), 'cargo', ['test', '--manifest-path', path.join('src-tauri', 'Cargo.toml'), '--lib', '--locked'], env)) {
      process.exitCode = 1;
      return;
    }
  }
  if (!run(nextLabel('Electron 集成测试'), [path.join('scripts', 'integration.js')], env)) {
    process.exitCode = 1;
    return;
  }
  if (!run(nextLabel('确定性性能预算'), [path.join('test', 'performance-budget.electron.js')], env)) {
    process.exitCode = 1;
    return;
  }
  console.log('\nverify 通过：发布文档、构建、Node/Rust 单元、集成和性能预算均成功。');
}

module.exports = { assertEnvironment, unitFiles, withCargoPath, main };

if (require.main === module) main();
