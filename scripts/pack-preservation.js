'use strict';
// A snapshot is ephemeral activation state, never a saved profile or stage artifact.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const MAX_ENTRIES = 100000;
const MAX_BYTES = 16 * 1024 ** 3;
function plainAncestors(target) {
  for (let current = path.resolve(target);;) {
    try { if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Linked preservation path refused.'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const parent = path.dirname(current); if (parent === current) return; current = parent;
  }
}
function stamp(stat) {
  return { dev: String(stat.dev), ino: String(stat.ino), size: String(stat.size), mtime: String(stat.mtimeNs), ctime: String(stat.ctimeNs) };
}
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function changed() { throw new Error('Portable source or activation output changed; retain all trees and retry with a fresh snapshot.'); }
function inventory(root, optional = false) {
  plainAncestors(root);
  const entries = [];
  let bytes = 0;
  function visit(relative) {
    if (entries.length >= MAX_ENTRIES) throw new Error('Preservation inventory entry limit exceeded.');
    const file = path.join(root, relative);
    const stat = fs.lstatSync(file, { bigint: true });
    if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) throw new Error('Linked or non-regular preservation entry refused.');
    const item = { path: relative.split(path.sep).join('/'), type: stat.isDirectory() ? 'directory' : 'file', ...stamp(stat) };
    entries.push(item);
    if (stat.isDirectory()) {
      const names = fs.readdirSync(file).sort();
      const lower = new Set();
      for (const name of names) {
        if (lower.has(name.toLowerCase())) throw new Error('Case-conflicting preservation entries refused.');
        lower.add(name.toLowerCase()); visit(path.join(relative, name));
      }
    } else {
      bytes += Number(stat.size);
      if (bytes > MAX_BYTES) throw new Error('Preservation inventory byte limit exceeded.');
      const fd = fs.openSync(file, 'r');
      try {
        if (!same(stamp(fs.fstatSync(fd, { bigint: true })), stamp(stat))) changed();
        const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(1024 * 1024);
        // Never chase a growing file to EOF: read only the captured size, then
        // probe one byte. Short reads and growth invalidate this snapshot.
        let remaining = Number(stat.size);
        while (remaining > 0) {
          const count = fs.readSync(fd, buffer, 0, Math.min(buffer.length, remaining), null);
          if (count === 0) changed();
          hash.update(buffer.subarray(0, count));
          remaining -= count;
        }
        if (fs.readSync(fd, buffer, 0, 1, null) !== 0) changed();
        item.sha256 = hash.digest('hex');
        if (!same(stamp(fs.fstatSync(fd, { bigint: true })), stamp(stat))) changed();
      } finally { fs.closeSync(fd); }
    }
    if (!same(stamp(fs.lstatSync(file, { bigint: true })), stamp(stat))) changed();
  }
  try { visit(''); } catch (error) {
    if (optional && error.code === 'ENOENT' && entries.length === 0) return [];
    throw error;
  }
  return entries;
}
function content(entries) { return entries.map(({ path, type, size, sha256 }) => type === 'file' ? { path, type, size, sha256 } : { path, type }); }
function paths(snapshot, previous, next) {
  if (snapshot.previous !== path.resolve(previous) || snapshot.next !== path.resolve(next)) throw new Error('Preservation snapshot belongs to different paths.');
  plainAncestors(previous); plainAncestors(next);
}
function capturePreservation(previous, next, { ignore } = {}) {
  previous = path.resolve(previous); next = path.resolve(next);
  if (previous === next || previous.startsWith(next + path.sep) || next.startsWith(previous + path.sep)) throw new Error('Preservation roots must be separate.');
  const skip = typeof ignore === 'function' ? ignore : () => false;
  const original = inventory(previous, true), pristine = inventory(next);
  if (pristine[0]?.type !== 'directory' || (original.length && original[0].type !== 'directory')) throw new Error('Portable roots must be directories.');
  if (pristine.some(item => item.path.split('/')[0].toLowerCase() === 'data')) throw new Error('New build unexpectedly contains data.');
  const targets = new Map(pristine.map(item => [item.path.toLowerCase(), item]));
  const preserved = [];
  for (const item of original) {
    if (!item.path) continue;
    const target = targets.get(item.path.toLowerCase());
    if (target && target.type !== item.type) throw new Error('User-file/runtime type conflict.');
    if (!target && !skip(item.path)) preserved.push(item);
  }
  // A second complete pass detects additions/deletions during initial capture.
  if (!same(original, inventory(previous, true)) || !same(pristine, inventory(next))) changed();
  return { previous, next, original, pristine, preserved };
}
function copyPreservation(snapshot, previous, next) {
  paths(snapshot, previous, next);
  if (!same(snapshot.original, inventory(previous, true)) || !same(snapshot.pristine, inventory(next))) changed();
  for (const item of snapshot.preserved) {
    const source = path.join(previous, item.path), destination = path.join(next, item.path);
    plainAncestors(source); plainAncestors(destination);
    if (item.type === 'directory') fs.mkdirSync(destination);
    else fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  }
  verifyPreservation(snapshot, previous, next);
}
function verifyPreservation(snapshot, previous, next) {
  paths(snapshot, previous, next);
  if (!same(snapshot.original, inventory(previous, true))) changed();
  return verifyPreservedOutput(snapshot, next);
}
// Relocation changes identity metadata; verify installed bytes and exact path set
// before allowing the caller to recycle its recoverable previous release.
function verifyPreservedOutput(snapshot, next) {
  const expected = content([...snapshot.pristine, ...snapshot.preserved]).sort((a, b) => a.path.localeCompare(b.path));
  const actual = content(inventory(next)).sort((a, b) => a.path.localeCompare(b.path));
  if (!same(expected, actual)) changed();
  return true;
}
// The old tree can receive a late write after the last pre-rename snapshot.
// Keep both releases if its relocated bytes/path set no longer match; verifying
// only the new output would miss state that exists solely in this backup.
function verifyPreviousRelease(snapshot, previous) {
  const expected = content(snapshot.original).sort((a, b) => a.path.localeCompare(b.path));
  const actual = content(inventory(previous, true)).sort((a, b) => a.path.localeCompare(b.path));
  if (!same(expected, actual)) changed();
  return true;
}
module.exports = { capturePreservation, copyPreservation, verifyPreservation, verifyPreservedOutput, verifyPreviousRelease };
