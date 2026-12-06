'use strict';
// Explicit, checksum-verified Electron preparation. No mirror or security changes.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function setting(value) {
  return typeof value === 'string' && value.trim() && !['null', 'undefined'].includes(value.trim()) ? value.trim() : '';
}
function valueFor(env, name) {
  const key = Object.keys(env).find(key => key.toLowerCase() === name.toLowerCase());
  return key ? setting(env[key]) : '';
}
function configureProxyEnvironment(env, npm = {}) {
  const next = { ...env };
  const http = valueFor(env, 'HTTP_PROXY') || setting(npm.proxy);
  const https = valueFor(env, 'HTTPS_PROXY') || setting(npm.httpsProxy) || http;
  for (const [name, value] of [['HTTP_PROXY', http], ['HTTPS_PROXY', https]]) {
    if (!value) continue;
    let parsed;
    try { parsed = new URL(value); } catch { throw new Error('Invalid configured proxy URL. Use an existing http:// or https:// proxy; credentials are not logged.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
      throw new Error('Electron download requires an HTTP(S) proxy endpoint. A SOCKS-only proxy URL is not supported here.');
    }
    // Normalize case so npm, Node and Electron use the same existing endpoint.
    for (const key of Object.keys(next)) if (key.toLowerCase() === name.toLowerCase()) delete next[key];
    next[name] = value;
  }
  if (http || https) {
    next.ELECTRON_GET_USE_PROXY = 'true';
    if (!valueFor(env, 'NO_PROXY') && setting(npm.noProxy)) next.NO_PROXY = setting(npm.noProxy);
  }
  return next;
}
function sanitize(message) {
  return String(message).replace(/https?:\/\/[^\s"'<>]+/gi, raw => {
    try {
      const url = new URL(raw);
      url.username = ''; url.password = ''; url.search = ''; url.hash = '';
      return url.toString();
    } catch { return '[URL omitted]'; }
  });
}
function errorDetails(error) {
  const parts = [], seen = new Set();
  for (let current = error; current && !seen.has(current) && parts.length < 6; current = current.cause) {
    seen.add(current);
    parts.push((current.name || 'Error') + (current.code ? ' [' + current.code + ']' : '') + ': ' + sanitize(current.message || current));
  }
  return parts.join('\n  caused by ');
}
function retryable(error) {
  const status = error.response?.status;
  if (status) return status === 429 || status >= 500;
  const seen = new Set();
  for (let e = error; e && !seen.has(e); e = e.cause) {
    seen.add(e);
    if (['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET',
      'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND'].includes(e.code) || e.name === 'TimeoutError') return true;
  }
  return false;
}
async function withRetries(operation, { attempts = 3, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), report = console.error } = {}) {
  for (let attempt = 1; ; attempt++) {
    try { return await operation(attempt); } catch (error) {
      report('Electron download attempt ' + attempt + '/' + attempts + ' failed:\n  ' + errorDetails(error));
      if (attempt >= attempts || !retryable(error)) throw error;
      await sleep(attempt * 2000);
    }
  }
}
function assertOfficialConfiguration(env) {
  for (const [key, value] of Object.entries(env)) {
    if (!value) continue;
    if (/^(?:(?:npm_config|npm_package_config)_)?electron_(?:.*mirror|custom.*|override_dist_path|install_(?:arch|platform)|use_remote_checksums)$/i.test(key)) {
      throw new Error('Electron download/version overrides are set. This build uses the locked official Windows x64 artifact and its bundled checksum.');
    }
  }
}
async function prepareElectron(root) {
  assertOfficialConfiguration(process.env);
  const directory = path.join(root, 'node_modules', 'electron');
  const pkg = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  const expected = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).devDependencies.electron;
  if (pkg.version !== expected || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version)) throw new Error('Installed Electron does not match the pinned package version.');
  const filename = 'electron-v' + pkg.version + '-win32-x64.zip';
  const checksums = JSON.parse(fs.readFileSync(path.join(directory, 'checksums.json'), 'utf8'));
  if (!/^[a-f0-9]{64}$/i.test(checksums[filename] || '')) throw new Error('The pinned Electron package has no valid Windows x64 checksum.');
  const url = 'https://github.com/electron/electron/releases/download/v' + pkg.version + '/' + filename;
  const useProxy = Boolean(valueFor(process.env, 'HTTP_PROXY') || valueFor(process.env, 'HTTPS_PROXY'));
  console.log('Preparing Electron ' + pkg.version + ' from the official release or verified cache.');
  console.log('Download: ' + url);
  console.log(useProxy ? 'Using the existing HTTP(S) proxy configuration (address/credentials hidden).' : 'No HTTP(S) proxy is configured; using a direct connection.');
  if (useProxy) {
    // @electron/get's optional initializer otherwise silently ignores a missing
    // proxy dependency. Fail clearly rather than unexpectedly trying direct.
    require('undici');
    process.env.ELECTRON_GET_USE_PROXY = 'true';
  }
  const { downloadArtifact } = await import('@electron/get');
  await withRetries(() => downloadArtifact({
    version: pkg.version, platform: 'win32', arch: 'x64', artifactName: 'electron',
    checksums, cacheRoot: process.env.electron_config_cache,
    mirrorOptions: { resolveAssetURL: async () => url },
    downloadOptions: { signal: AbortSignal.timeout(10 * 60 * 1000) },
  }));
  // Upstream installs from the same checksum-verified cache. Do not edit its
  // installer or use require('electron') as an implicit network operation.
  const result = spawnSync(process.execPath, [path.join(directory, 'install.js')],
    { cwd: root, env: process.env, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Electron archive was verified, but upstream extraction failed (exit ' + result.status + ').');
  if (fs.readFileSync(path.join(directory, 'path.txt'), 'utf8').trim() !== 'electron.exe' ||
      fs.readFileSync(path.join(directory, 'dist', 'version'), 'utf8').replace(/^v/, '').trim() !== pkg.version ||
      !fs.existsSync(path.join(directory, 'dist', 'electron.exe'))) throw new Error('Electron installation is incomplete; build stopped.');
  console.log('Electron ' + pkg.version + ' is ready; the official archive SHA256 was verified.');
}
module.exports = { configureProxyEnvironment, valueFor, errorDetails, retryable, withRetries, assertOfficialConfiguration };
if (require.main === module) {
  prepareElectron(path.resolve(__dirname, '..')).catch(error => {
    console.error('Electron preparation failed:\n  ' + errorDetails(error));
    console.error('npm registry access does not imply GitHub access. Check the existing HTTP_PROXY/HTTPS_PROXY or npm proxy configuration and its availability.');
    console.error('Do not delete the application/data, disable TLS, or switch to an untrusted mirror. Retry after the connection is fixed; valid cached downloads are reused.');
    process.exitCode = 1;
  });
}