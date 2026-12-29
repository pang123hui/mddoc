'use strict';
// Cooperative exclusion for update and standalone pack. Never guess that an
// existing lock is stale, and never remove a lock whose identity/content changed.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const TOKEN_ENV = 'MDDOC_BUILD_LOCK_TOKEN';
const MAX_LOCK_BYTES = 4096;
function sameFile(a, b) { return a.dev === b.dev && a.ino === b.ino; }
function readLock(file) {
  const before = fs.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink() || before.size > BigInt(MAX_LOCK_BYTES)) throw new Error('Build lock is not a small regular file: ' + file);
  const bytes = fs.readFileSync(file);
  const after = fs.lstatSync(file, { bigint: true });
  if (!sameFile(before, after) || before.size !== after.size || bytes.length > MAX_LOCK_BYTES) throw new Error('Build lock changed while reading: ' + file);
  return { stat: after, bytes };
}
function blocked(file) {
  return new Error('Another update or pack may be running. Lock retained: ' + file + '. Confirm the owning build and all its child processes have stopped before manually moving the lock aside; never remove it during a build.');
}
function acquireBuildLock(root, operation, env = process.env) {
  if (!['update', 'pack', 'clean'].includes(operation)) throw new Error('Unknown build operation.');
  const directory = path.join(root, 'test-output');
  // Callers validate plain ancestors before creating this directory.
  fs.mkdirSync(directory, { recursive: true });
  for (const legacy of ['update-windows.lock', 'pack.lock']) {
    const file = path.join(directory, legacy);
    try { fs.lstatSync(file); throw blocked(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const file = path.join(directory, 'build.lock');
  const tokenKeys = Object.keys(env).filter(key => key.toUpperCase() === TOKEN_ENV);
  if (tokenKeys.length > 1) throw new Error('Ambiguous inherited build lock environment; leave existing locks untouched.');
  const inherited = tokenKeys.length ? env[tokenKeys[0]] : undefined;
  const childEnv = { ...env };
  for (const key of tokenKeys) delete childEnv[key];
  const identityRoot = fs.realpathSync(root);
  if (inherited) {
    // Only the updater's explicitly delegated pack may join the current build.
    // An invalid/stale token must not silently start a second transaction.
    try {
      const { bytes } = readLock(file);
      const owner = JSON.parse(bytes.toString('utf8'));
      if (owner.version !== 1 || owner.root !== identityRoot || operation !== 'pack' || owner.operation !== 'update' || typeof owner.token !== 'string' ||
          owner.token !== inherited || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) throw blocked(file);
      process.kill(owner.pid, 0);
      return { env: { ...childEnv, [TOKEN_ENV]: inherited }, release() {} };
    } catch (error) { throw new Error('Cannot join the parent update. ' + blocked(file).message, { cause: error }); }
  }
  let fd;
  try { fd = fs.openSync(file, 'wx'); } catch (error) { if (error.code === 'EEXIST') throw blocked(file); throw error; }
  const identity = fs.fstatSync(fd, { bigint: true });
  const token = randomUUID();
  const bytes = Buffer.from(JSON.stringify({ version: 1, root: identityRoot, operation, pid: process.pid, started: new Date().toISOString(), token }));
  try { fs.writeFileSync(fd, bytes); } catch (error) {
    fs.closeSync(fd);
    // Preserve even our incomplete lock: write failures can have uncertain state.
    throw new Error('Cannot initialize build lock; retained for inspection: ' + file, { cause: error });
  }
  let released = false;
  return {
    env: { ...childEnv, [TOKEN_ENV]: token },
    release() {
      if (released) return;
      released = true;
      fs.closeSync(fd);
      try {
        const current = readLock(file);
        if (!sameFile(identity, current.stat) || !current.bytes.equals(bytes)) throw new Error('Build lock ownership changed.');
        fs.unlinkSync(file);
      } catch (error) {
        throw new Error('Build finished but its lock could not be safely removed; inspect ' + file + ': ' + error.message, { cause: error });
      }
    },
  };
}
function releaseBuildLock(lock, failure) {
  try { lock.release(); } catch (error) {
    if (!failure) throw error;
    // Keep the original command failure/exit code while making cleanup failure visible.
    console.error('Additional cleanup failure: ' + error.message);
  }
}
module.exports = { acquireBuildLock, releaseBuildLock, TOKEN_ENV };
