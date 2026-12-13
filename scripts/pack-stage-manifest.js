'use strict';
// A stage is repository-owned build output, never an installed portable profile.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ID = /^pack-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INPUTS = ['package.json', 'package-lock.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'THIRD-PARTY-NOTICES.txt', 'scripts/build.js', 'scripts/build-lock.js', 'scripts/pack.js', 'scripts/pack-preservation.js', 'scripts/pack-stage-manifest.js', 'scripts/lute-performance-patch.js', 'scripts/vditor-loader-patch.js', 'scripts/vditor-code-boundary-patch.js', 'scripts/vditor-mermaid-policy-patch.js'];
const MAX_FILES = 20000, MAX_BYTES = 2 * 1024 ** 3;
const slash = value => value.split(path.sep).join('/');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const digest = value => hash(Buffer.from(JSON.stringify(value)));
function assertPlainAncestors(target) {
  let current = path.resolve(target);
  for (;;) {
    try { if (fs.lstatSync(current).isSymbolicLink()) throw Error('Linked stage path refused: ' + current); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    const parent = path.dirname(current); if (parent === current) break; current = parent;
  }
}
function equalIdentity(a, b) { return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs && b.isFile() && !b.isSymbolicLink(); }
function readStable(file, maximum, collect = false) {
  assertPlainAncestors(file);
  const before = fs.lstatSync(file);
  if (!before.isFile() || before.isSymbolicLink() || before.size > maximum) throw Error('Invalid or oversized regular file: ' + file);
  const fd = fs.openSync(file, 'r'), sum = crypto.createHash('sha256'), chunks = [];
  try {
    if (!equalIdentity(before, fs.fstatSync(fd))) throw Error('File changed before hashing: ' + file);
    const buffer = Buffer.alloc(64 * 1024); let offset = 0;
    while (offset < before.size) {
      const count = fs.readSync(fd, buffer, 0, Math.min(buffer.length, before.size - offset), offset);
      if (!count) throw Error('File changed while hashing: ' + file);
      sum.update(buffer.subarray(0, count)); if (collect) chunks.push(Buffer.from(buffer.subarray(0, count))); offset += count;
    }
    if (fs.readSync(fd, buffer, 0, 1, offset) || !equalIdentity(before, fs.fstatSync(fd)) || !equalIdentity(before, fs.lstatSync(file))) throw Error('File changed while hashing: ' + file);
    return {size:offset, sha256:sum.digest('hex'), ...(collect ? {bytes:Buffer.concat(chunks,offset)} : {})};
  } finally { fs.closeSync(fd); }
}
function inventory(directory, exclude = () => false) {
  assertPlainAncestors(directory);
  const files = []; let bytes = 0;
  function visit(target, relative) {
    if (exclude(relative)) return;
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) throw Error('Non-regular or linked stage/input entry: ' + relative);
    if (files.length >= MAX_FILES) throw Error('Stage inventory exceeds file limit.');
    if (stat.isDirectory()) {
      if (relative) files.push({path: relative, type: 'directory'});
      const names = fs.readdirSync(target).sort();
      if (new Set(names.map(name => name.toLowerCase())).size !== names.length) throw Error('Case-colliding stage/input entries.');
      for (const name of names) {
        if (/[\\/:\x00-\x1f]/.test(name) || /[. ]$/.test(name)) throw Error('Unsafe stage/input name: ' + name);
        visit(path.join(target, name), relative ? relative + '/' + name : name);
      }
    } else {
      bytes += stat.size; if (bytes > MAX_BYTES) throw Error('Stage inventory exceeds byte limit.');
      const content = readStable(target, stat.size);
      files.push({path: relative, type: 'file', size: content.size, sha256: content.sha256});
    }
  }
  visit(directory, ''); return files.sort((a,b) => a.path.localeCompare(b.path, 'en'));
}
function captureInputs(root) {
  assertPlainAncestors(root);
  const files = inventory(path.join(root, 'src'), name => name === 'ui/vendor' || name.startsWith('ui/vendor/')).map(item => ({...item, path: 'src/' + item.path}));
  let explicitBytes = files.reduce((sum, item) => sum + (item.size || 0), 0);
  for (const relative of INPUTS) {
    if (files.length >= MAX_FILES) throw Error('Build inputs exceed entry limit.');
    const file = path.join(root, relative); assertPlainAncestors(file);
    const stat = fs.lstatSync(file); if (!stat.isFile() || stat.isSymbolicLink()) throw Error('Build input must be a regular file: ' + relative);
    explicitBytes += stat.size; if (explicitBytes > MAX_BYTES) throw Error('Build inputs exceed byte limit.');
    const content = readStable(file, stat.size);
    files.push({path: relative, type: 'file', size: content.size, sha256: content.sha256});
  }
  files.sort((a,b) => a.path.localeCompare(b.path, 'en')); return {digest: digest(files), files};
}
function stagePath(root, id) {
  if (typeof id !== 'string' || !ID.test(id)) throw Error('Stage selector must be a pack-UUID identifier, not a path.');
  const target = path.join(path.resolve(root), 'test-output', id); assertPlainAncestors(target); return target;
}
function readJson(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8 * 1024 ** 2) throw Error('Invalid or oversized stage manifest.');
  return JSON.parse(readStable(file, 8 * 1024 ** 2, true).bytes.toString('utf8'));
}
function stageEntries(stage, complete) {
  const expected = complete ? ['manifest.json', 'runtime'] : ['runtime'];
  if (JSON.stringify(fs.readdirSync(stage).sort()) !== JSON.stringify(expected)) throw Error('Unknown, incomplete or consumed stage entries.');
  if (!fs.lstatSync(path.join(stage, 'runtime')).isDirectory()) throw Error('Stage runtime must be a directory.');
}
function same(actual, expected, message) { if (digest(actual) !== digest(expected)) throw Error(message); }
function normalizeLocale(value) { return String(value).trim().toLowerCase().replace(/_/g, '-'); }
function localeMatches(wanted, language) { return wanted === language || language.startsWith(wanted + '-') || wanted.startsWith(language + '-'); }
// Mirror electron-builder 26.18.0's locale pruning. If every configured locale is
// unknown, the builder keeps all locale files to avoid an unstartable package.
function keptElectronPayload(paths, languages) {
  const wanted = (Array.isArray(languages) ? languages : languages == null ? [] : [languages]).map(normalizeLocale).filter(Boolean);
  const localePaths = new Set(paths.filter(path => /^locales\/[^/]+\.pak$/.test(path)));
  if (!wanted.length || !localePaths.size) return paths;
  const keep = new Set();
  for (const path of localePaths) {
    const language = normalizeLocale(path.slice('locales/'.length, -'.pak'.length));
    if (wanted.some(value => localeMatches(value, language))) keep.add(path);
  }
  if (!keep.size) return paths;
  return paths.filter(path => !localePaths.has(path) || keep.has(path));
}
function configuredElectronLanguages(pkg) { return pkg.build?.win?.electronLanguages ?? pkg.build?.electronLanguages; }
// Reject duplicate names, links and decompression bombs before JSZip inflates.
// Portable releases are deliberately bounded below ZIP64 limits.
function validateZipEnvelope(bytes, expectedFiles) {
  let end = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset--) {
    if (bytes.readUInt32LE(offset) === 0x06054b50 && offset + 22 + bytes.readUInt16LE(offset + 20) === bytes.length) { end = offset; break; }
  }
  if (end < 0) throw Error('Invalid ZIP end record.');
  const count = bytes.readUInt16LE(end + 10), size = bytes.readUInt32LE(end + 12), start = bytes.readUInt32LE(end + 16);
  if (bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6) || bytes.readUInt16LE(end + 8) !== count || count >= 65535 || count > MAX_FILES || start + size !== end) throw Error('Unsupported or oversized ZIP directory.');
  const expected = new Map(expectedFiles.map(item => [item.path, item.size]));
  const seen = new Set(); let offset = start, total = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || bytes.readUInt32LE(offset) !== 0x02014b50) throw Error('Invalid ZIP directory entry.');
    const flags = bytes.readUInt16LE(offset + 8), uncompressed = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28), extraLength = bytes.readUInt16LE(offset + 30), commentLength = bytes.readUInt16LE(offset + 32);
    const next = offset + 46 + nameLength + extraLength + commentLength, local = bytes.readUInt32LE(offset + 42);
    if (next > end || flags & 1 || bytes.readUInt16LE(offset + 34) || uncompressed === 0xffffffff || local === 0xffffffff) throw Error('Unsupported ZIP entry.');
    const rawName = bytes.subarray(offset + 46, offset + 46 + nameLength), name = rawName.toString('utf8');
    if (name.includes('\ufffd') || name.startsWith('/') || /[\\:\x00-\x1f]/.test(name) || name.split('/').some(part => part === '..' || part === '.' || part.toLowerCase() === 'data')) throw Error('Unsafe or data-containing ZIP path.');
    const key = name.toLowerCase(); if (seen.has(key)) throw Error('Duplicate ZIP path.'); seen.add(key);
    const unixType = (bytes.readUInt32LE(offset + 38) >>> 16) & 0xf000;
    if (unixType && unixType !== 0x8000 && unixType !== 0x4000) throw Error('Linked or non-regular ZIP entry.');
    if (local + 30 > start || bytes.readUInt32LE(local) !== 0x04034b50 || bytes.readUInt16LE(local + 26) !== nameLength || !bytes.subarray(local + 30, local + 30 + nameLength).equals(rawName)) throw Error('ZIP local/central filename mismatch.');
    if (name.endsWith('/')) {
      if (uncompressed !== 0 || !expectedFiles.some(item => item.path.startsWith(name))) throw Error('Unknown ZIP directory.');
    } else {
      if (!expected.has(name) || expected.get(name) !== uncompressed) throw Error('ZIP does not match pristine runtime.');
      expected.delete(name); total += uncompressed;
      if (total > MAX_BYTES) throw Error('ZIP exceeds uncompressed byte limit.');
    }
    offset = next;
  }
  if (offset !== end || expected.size) throw Error('ZIP does not match pristine runtime.');
}
async function verifyArtifacts(root, runtime, pkg) {
  const names = fs.readdirSync(runtime).sort(), zipName = `MdDoc-${pkg.version}-Windows-x64.zip`;
  const allowed = ['win-unpacked', zipName, 'builder-debug.yml', 'builder-effective-config.yaml'];
  if (!names.includes('win-unpacked') || !names.includes(zipName) || names.some(name => !allowed.includes(name))) throw Error('Incomplete or unknown stage build output.');
  const all = inventory(runtime), vendor = inventory(path.join(root, 'src/ui/vendor'));
  for (const diagnostic of ['builder-debug.yml', 'builder-effective-config.yaml']) if (names.includes(diagnostic) && !fs.lstatSync(path.join(runtime, diagnostic)).isFile()) throw Error('Build diagnostic must be a regular file.');
  const unpacked = path.join(runtime, 'win-unpacked'), runtimeFiles = inventory(unpacked);
  if (runtimeFiles.some(item => item.path.split('/').some(part => part.toLowerCase() === 'data'))) throw Error('Pristine stage must not contain data.');
  // Derive expected Electron payload names from the local locked distribution.
  // Locale pruning must mirror the locked electron-builder behavior.
  const electron = inventory(path.join(root, 'node_modules/electron/dist'));
  const electronFiles = electron.filter(item => item.type === 'file').map(item => item.path);
  const keptElectronFiles = new Set(keptElectronPayload(electronFiles, configuredElectronLanguages(pkg)));
  const expected = electron
    .filter(item => !['version', 'resources/default_app.asar'].includes(item.path))
    .filter(item => item.type !== 'file' || keptElectronFiles.has(item.path))
    .map(item => ({...item, path: item.path === 'electron.exe' ? 'MdDoc.exe' : item.path === 'LICENSE' ? 'LICENSE.electron.txt' : item.path}));
  const extras = ['README.md', 'CHANGELOG.md', 'LICENSE', 'THIRD-PARTY-NOTICES.txt'];
  const expectedNames = expected.map(item => item.path).concat(extras, ['resources/app.asar']).sort();
  same(runtimeFiles.map(item => item.path).sort(), expectedNames, 'Unknown or missing runtime payload.');
  for (const item of expected) {
    const actual = runtimeFiles.find(file => file.path === item.path);
    if (item.type !== actual.type) throw Error('Runtime entry type mismatch: ' + item.path);
    // electron-builder updates PE resources (version, name, icon).
    if (item.type === 'file' && item.path !== 'MdDoc.exe' && item.sha256 !== actual.sha256) throw Error('Electron payload mismatch: ' + item.path);
  }
  const exe = Buffer.alloc(64), exeFd = fs.openSync(path.join(unpacked, 'MdDoc.exe'), 'r');
  try { if (fs.readSync(exeFd, exe, 0, 64, 0) !== 64) throw Error('Incomplete packaged Windows executable.'); } finally { fs.closeSync(exeFd); }
  if (exe.length < 64 || exe.toString('ascii', 0, 2) !== 'MZ') throw Error('Missing or invalid packaged Windows executable.');
  for (const name of extras) if (readStable(path.join(root, name), MAX_BYTES).sha256 !== readStable(path.join(unpacked, name), MAX_BYTES).sha256) throw Error('Packaged extra mismatch: ' + name);
  const asar = require('@electron/asar'), archive = path.join(unpacked, 'resources/app.asar');
  const archiveSize = fs.lstatSync(archive).size, prefix = Buffer.alloc(8), archiveFd = fs.openSync(archive, 'r');
  try {
    if (archiveSize > 512 * 1024 ** 2 || fs.readSync(archiveFd, prefix, 0, 8, 0) !== 8 || prefix.readUInt32LE(0) !== 4 || prefix.readUInt32LE(4) > 16 * 1024 ** 2 || prefix.readUInt32LE(4) + 8 > archiveSize) throw Error('Invalid or oversized ASAR header.');
  } finally { fs.closeSync(archiveFd); }
  asar.uncache(archive);
  const header = asar.getRawHeader(archive); let asarCount = 0;
  function validateHeader(node, depth = 0) {
    if (depth > 64 || ++asarCount > MAX_FILES || node.link || node.unpacked) throw Error('Unsupported ASAR entry.');
    if (node.files) {
      const names = Object.keys(node.files);
      if (new Set(names.map(name => name.toLowerCase())).size !== names.length) throw Error('Case-colliding ASAR entries.');
      for (const name of names) {
        if (!name || name === '.' || name === '..' || /[\\/:\x00-\x1f]/.test(name)) throw Error('Unsafe ASAR path.');
        validateHeader(node.files[name], depth + 1);
      }
    } else {
      const offset = Number(node.offset);
      if (!Number.isSafeInteger(node.size) || node.size < 0 || node.size > 64 * 1024 ** 2 || !Number.isSafeInteger(offset) || offset < 0 || 8 + header.headerSize + offset + node.size > archiveSize) throw Error('Invalid or oversized ASAR file.');
    }
  }
  validateHeader(header.header);
  const source = inventory(path.join(root, 'src'));
  const {minimatch} = require('minimatch');
  // Locked electron-builder 26.18.0 app-builder-lib/fileMatcher excludes **/*.d.ts
  // even beneath src/ui/vendor. Mirror only this verified source-file rule;
  // every remaining runtime source must still match both its path and bytes.
  const exclusions = ['**/*.d.ts', ...pkg.build.files.filter(rule => typeof rule === 'string' && rule.startsWith('!')).map(rule => rule.slice(1))];
  const included = source.filter(item => item.type === 'file' && !exclusions.some(rule => minimatch('src/' + item.path, rule, {dot:true})));
  const actualSources = asar.listPackage(archive).map(name => name.replace(/^[\\/]/, '').replace(/\\/g, '/')).filter(name => name.startsWith('src/') && !asar.statFile(archive, name.split('/').join(path.sep)).files);
  same(actualSources.sort(), included.map(item => 'src/' + item.path).sort(), 'ASAR source inventory mismatch.');
  for (const item of included) if (hash(asar.extractFile(archive, path.join('src', ...item.path.split('/')))) !== item.sha256) throw Error('ASAR source mismatch: src/' + item.path);
  const meta = JSON.parse(asar.extractFile(archive, 'package.json').toString('utf8'));
  for (const key of ['name', 'version', 'main', 'author', 'license', 'dependencies']) same(meta[key], pkg[key], 'ASAR package metadata mismatch: ' + key);
  const zipBytes = readStable(path.join(runtime, zipName), 512 * 1024 ** 2, true).bytes;
  validateZipEnvelope(zipBytes, runtimeFiles.filter(item => item.type === 'file'));
  const JSZip = require('jszip'), zip = await JSZip.loadAsync(zipBytes, {checkCRC32:true});
  const zipFiles = [];
  for (const [name, entry] of Object.entries(zip.files)) {
    if (name !== entry.unsafeOriginalName && !entry.dir) throw Error('Unsafe ZIP path.');
    if (name.startsWith('/') || name.includes('\\') || name.split('/').some(part => part === '..' || part.toLowerCase() === 'data')) throw Error('Unsafe or data-containing ZIP path.');
    if (entry.dir) continue;
    const bytes = await entry.async('nodebuffer');
    zipFiles.push({path:name, type:'file', size:bytes.length, sha256:hash(bytes)});
  }
  same(zipFiles.sort((a,b) => a.path.localeCompare(b.path, 'en')), runtimeFiles.filter(item => item.type === 'file'), 'ZIP does not match pristine runtime.');
  same(inventory(runtime), all, 'Stage changed during artifact verification.');
  same(inventory(path.join(root, 'src/ui/vendor')), vendor, 'Generated vendor changed during artifact verification.');
  return {inventory:all, vendor, zipName};
}
async function createStageManifest(root, id, before) {
  const stage = stagePath(root, id); stageEntries(stage, false);
  const inputs = captureInputs(root); same(inputs, before, 'Build inputs changed during build.');
  const pkg = readJson(path.join(root, 'package.json'));
  const artifacts = await verifyArtifacts(root, path.join(stage, 'runtime'), pkg);
  same(captureInputs(root), before, 'Build inputs changed during verification.');
  const manifest = {schema:1, status:'built', id, root:fs.realpathSync(root), platform:process.platform, arch:process.arch, version:pkg.version, inputs, ...artifacts};
  fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {encoding:'utf8', flag:'wx'});
  return {stage, runtime:path.join(stage,'runtime'), manifest, zipName:artifacts.zipName};
}
async function verifyStage(root, id) {
  const stage = stagePath(root, id); stageEntries(stage, true);
  const manifest = readJson(path.join(stage, 'manifest.json')), pkg = readJson(path.join(root, 'package.json'));
  if (manifest.schema !== 1 || manifest.status !== 'built' || manifest.id !== id || manifest.root !== fs.realpathSync(root) || manifest.platform !== process.platform || manifest.arch !== process.arch || manifest.version !== pkg.version) throw Error('Stage provenance/version/status mismatch.');
  same(manifest.inputs, captureInputs(root), 'Stage build inputs are stale. Build a new stage.');
  const runtime = path.join(stage, 'runtime');
  same(inventory(runtime), manifest.inventory, 'Stage artifact inventory/hash mismatch.');
  same(inventory(path.join(root, 'src/ui/vendor')), manifest.vendor, 'Generated vendor changed; build a new stage.');
  const artifacts = await verifyArtifacts(root, runtime, pkg);
  same(artifacts.inventory, manifest.inventory, 'Stage changed during verification.');
  same(captureInputs(root), manifest.inputs, 'Build inputs changed during verification.');
  return {stage, runtime, manifest, zipName:artifacts.zipName};
}
function verifyArtifactDirectory(root, runtime, manifest) {
  assertPlainAncestors(root);
  same(inventory(runtime), manifest.inventory, 'Stage artifact inventory/hash mismatch.');
  return true;
}
// The activation caller separately verifies the exact preserved extras/data set.
// This check reads only pristine artifact paths and permits those preserved extras.
function verifyArtifactFiles(root, runtime, manifest) {
  assertPlainAncestors(root); assertPlainAncestors(runtime);
  for (const item of manifest.inventory) {
    const file = path.join(runtime, ...item.path.split('/')); assertPlainAncestors(file);
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || (item.type === 'directory' ? !stat.isDirectory() : !stat.isFile())) throw Error('Activation artifact type changed: ' + item.path);
    if (item.type === 'file' && (stat.size !== item.size || readStable(file, item.size).sha256 !== item.sha256)) throw Error('Activation artifact changed: ' + item.path);
  }
  return true;
}
function markConsumed(root, id) {
  const stage = stagePath(root, id); stageEntries(stage, true);
  fs.writeFileSync(path.join(stage, 'consumed.json'), JSON.stringify({schema:1, id, reason:'Activation entered commit phase. Do not reuse this candidate.'}) + '\n', {encoding:'utf8', flag:'wx'});
}
module.exports = {INPUTS, inventory, captureInputs, stagePath, assertPlainAncestors, createStageManifest, verifyStage, verifyArtifacts, verifyArtifactDirectory, verifyArtifactFiles, validateZipEnvelope, readStable, markConsumed, keptElectronPayload};
