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

function run(label, args, env) {
  console.log('\n[' + label + ']');
  const result = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: 'inherit', windowsHide: true });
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

function main() {
  if (!assertEnvironment()) return;
  const env = { ...process.env, MDDOC_TEST_HIDDEN: '1' };
  for (const name of ['MDDOC_EXECUTABLE', 'MDDOC_TEST_DATA', 'ELECTRON_RUN_AS_NODE', 'MDDOC_BUILD_LOCK_TOKEN']) delete env[name];
  const steps = [
    ['1/5 发布文档一致性', [path.join('scripts', 'release-consistency-check.js')]],
    ['2/5 离线资源构建', [path.join('scripts', 'build.js')]],
    ['3/5 单元测试', ['--test', '--test-concurrency=4', '--test-timeout=90000', ...unitFiles()]],
    ['4/5 Electron 集成测试', [path.join('scripts', 'integration.js')]],
    ['5/5 确定性性能预算', [path.join('test', 'performance-budget.electron.js')]],
  ];
  for (const [label, args] of steps) {
    if (!run(label, args, env)) {
      process.exitCode = 1;
      return;
    }
  }
  console.log('\nverify 通过：发布文档、构建、单元、集成和性能预算均成功。');
}

module.exports = { assertEnvironment, unitFiles, main };

if (require.main === module) main();
