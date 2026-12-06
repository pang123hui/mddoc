'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const { configureProxyEnvironment, errorDetails, retryable, withRetries, assertOfficialConfiguration } = require('../scripts/prepare-electron');

test('existing HTTP proxy is enabled for Electron and inherited by HTTPS without hardcoded endpoints', () => {
  const original = { http_proxy: 'http://localhost:12345', KEEP: 'yes' };
  const env = configureProxyEnvironment(original);
  assert.equal(env.HTTP_PROXY, original.http_proxy);
  assert.equal(env.HTTPS_PROXY, original.http_proxy);
  assert.equal(env.http_proxy, undefined);
  assert.equal(env.ELECTRON_GET_USE_PROXY, 'true');
  assert.equal(env.KEEP, 'yes');
  assert.equal(original.HTTP_PROXY, undefined);
});
test('existing environment proxy and exclusions take precedence over npm settings', () => {
  const env = configureProxyEnvironment({ HTTPS_PROXY: 'http://localhost:23456', NO_PROXY: 'localhost' },
    { proxy: 'http://localhost:12345', httpsProxy: 'http://localhost:34567', noProxy: '*.invalid' });
  assert.equal(env.HTTPS_PROXY, 'http://localhost:23456');
  assert.equal(env.HTTP_PROXY, 'http://localhost:12345');
  assert.equal(env.NO_PROXY, 'localhost');
});
test('existing npm proxy and noproxy can supply missing environment values', () => {
  const env = configureProxyEnvironment({}, { httpsProxy: 'https://proxy.example.invalid:443', noProxy: 'localhost,127.0.0.1' });
  assert.equal(env.HTTPS_PROXY, 'https://proxy.example.invalid:443');
  assert.equal(env.NO_PROXY, 'localhost,127.0.0.1');
  assert.equal(env.HTTP_PROXY, undefined);
  assert.equal(env.ELECTRON_GET_USE_PROXY, 'true');
});
test('a machine without configured proxies stays direct', () => {
  assert.deepEqual(configureProxyEnvironment({ KEEP: 'yes' }, { proxy: 'null', httpsProxy: 'undefined', noProxy: '' }), { KEEP: 'yes' });
});
test('malformed and SOCKS-only endpoints fail without exposing credentials', () => {
  for (const value of ['not a proxy', 'socks5://user:secret@localhost:12345']) {
    assert.throws(() => configureProxyEnvironment({ HTTPS_PROXY: value }), error => !error.message.includes('secret') && /proxy/i.test(error.message));
  }
});
test('nested network causes are visible while URL credentials and queries are removed', () => {
  const error = new TypeError('fetch failed', { cause: Object.assign(new Error('https://user:secret@proxy.invalid/connect?token=private'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) });
  const detail = errorDetails(error);
  assert.match(detail, /UND_ERR_CONNECT_TIMEOUT/);
  assert.match(detail, /proxy.invalid/);
  assert(!detail.includes('secret')); assert(!detail.includes('private')); assert(!detail.includes('user:'));
});
test('official artifact overrides are refused but existing proxy and cache paths are allowed', () => {
  for (const name of ['ELECTRON_MIRROR', 'npm_config_electron_custom_version', 'ELECTRON_OVERRIDE_DIST_PATH', 'ELECTRON_INSTALL_ARCH']) {
    assert.throws(() => assertOfficialConfiguration({ [name]: 'override' }), /overrides/);
  }
  assert.doesNotThrow(() => assertOfficialConfiguration({ HTTP_PROXY: 'http://localhost:12345', electron_config_cache: 'local-cache' }));
});
test('transient connection errors retry and then return the successful result', async () => {
  let calls = 0; const waits = [], reports = [];
  const result = await withRetries(async () => {
    if (++calls < 2) throw new TypeError('fetch failed', { cause: Object.assign(new Error('timed out'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) });
    return 'verified archive';
  }, { sleep: async ms => waits.push(ms), report: s => reports.push(s) });
  assert.equal(result, 'verified archive'); assert.equal(calls, 2);
  assert.deepEqual(waits, [2000]); assert.match(reports[0], /UND_ERR_CONNECT_TIMEOUT/);
});
test('retry count is bounded for repeated transient server failures', async () => {
  let calls = 0; const waits = [];
  await assert.rejects(() => withRetries(async () => {
    calls++; throw Object.assign(new Error('service unavailable'), { response: { status: 503 } });
  }, { sleep: async ms => waits.push(ms), report: () => {} }), /service unavailable/);
  assert.equal(calls, 3); assert.deepEqual(waits, [2000, 4000]);
});
test('certificate errors, access denials and checksum failures are not retried', async () => {
  for (const error of [
    Object.assign(new Error('certificate'), { code: 'SELF_SIGNED_CERT_IN_CHAIN' }),
    Object.assign(new Error('forbidden'), { response: { status: 403 } }),
    new Error('checksum mismatch'),
  ]) {
    assert.equal(retryable(error), false); let calls = 0;
    await assert.rejects(() => withRetries(async () => { calls++; throw error; }, { sleep: async () => assert.fail('must not retry'), report: () => {} }));
    assert.equal(calls, 1);
  }
});
test('real preparation entry reports a download cause and does not change old runtime or data', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-electron-failure-'));
  for (const relative of ['scripts', 'node_modules/electron', 'node_modules/@electron/get', 'dist/win-unpacked/data']) fs.mkdirSync(path.join(root, relative), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '../scripts/prepare-electron.js'), path.join(root, 'scripts/prepare-electron.js'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ devDependencies: { electron: '45.2.3' } }));
  fs.writeFileSync(path.join(root, 'node_modules/electron/package.json'), JSON.stringify({ version: '45.2.3' }));
  fs.writeFileSync(path.join(root, 'node_modules/electron/checksums.json'), JSON.stringify({ 'electron-v45.2.3-win32-x64.zip': 'a'.repeat(64) }));
  fs.writeFileSync(path.join(root, 'node_modules/@electron/get/package.json'), JSON.stringify({ type: 'module', exports: './index.js' }));
  fs.writeFileSync(path.join(root, 'node_modules/@electron/get/index.js'), 'export async function downloadArtifact(){ throw new TypeError("fetch failed", {cause:Object.assign(new Error("certificate check failed"),{code:"SELF_SIGNED_CERT_IN_CHAIN"})}); }');
  fs.writeFileSync(path.join(root, 'dist/win-unpacked/MdDoc.exe'), 'old runtime');
  fs.writeFileSync(path.join(root, 'dist/win-unpacked/data/recovery.json'), 'draft sentinel');
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/proxy/i.test(key) || /electron/i.test(key)) delete env[key];
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/prepare-electron.js')], { cwd: root, env, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /SELF_SIGNED_CERT_IN_CHAIN/);
  assert.equal(fs.readFileSync(path.join(root, 'dist/win-unpacked/MdDoc.exe'), 'utf8'), 'old runtime');
  assert.equal(fs.readFileSync(path.join(root, 'dist/win-unpacked/data/recovery.json'), 'utf8'), 'draft sentinel');
  assert(!result.stdout.includes('is ready'));
});