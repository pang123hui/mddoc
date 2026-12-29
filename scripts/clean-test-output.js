'use strict';
// Safe workspace maintenance tool for pruning historical temporary directories under test-output/.
// Acquires exclusive build.lock on real cleanup, refuses any active lock or running MdDoc process,
// preserves retained previous-release backups and unconsumed stage candidates, and never follows links.
const fs = require('node:fs');
const path = require('node:path');
const { assertPlainAncestors, assertNotRunning } = require('./pack');
const { acquireBuildLock, releaseBuildLock } = require('./build-lock');

const LOCK_FILES = new Set(['build.lock', 'update-windows.lock', 'pack.lock']);
const PACK_STAGE_RE = /^(?:pack|pack-rust|activate)-[0-9a-f-]{8,}$/i;

function parseCleanArgs(argv = []) {
  let dryRun = false;
  let keepPacks = 3;
  let minAgeMinutes = 10;
  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--all') {
      minAgeMinutes = 0;
    } else if (arg.startsWith('--keep-packs=')) {
      const n = Number(arg.slice('--keep-packs='.length));
      if (!Number.isInteger(n) || n < 0 || n > 100) {
        throw new Error('Invalid --keep-packs value (expected integer 0..100).');
      }
      keepPacks = n;
    } else if (arg.startsWith('--min-age-minutes=')) {
      const m = Number(arg.slice('--min-age-minutes='.length));
      if (!Number.isFinite(m) || m < 0) {
        throw new Error('Invalid --min-age-minutes value.');
      }
      minAgeMinutes = m;
    } else {
      throw new Error('Usage: node scripts/clean-test-output.js [--dry-run] [--all] [--keep-packs=3] [--min-age-minutes=10]');
    }
  }
  return { dryRun, keepPacks, minAgeMinutes };
}

function containsNestedLink(targetPath) {
  let stat;
  try {
    stat = fs.lstatSync(targetPath);
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
  if (stat.isSymbolicLink()) return true;
  if (stat.isDirectory()) {
    for (const child of fs.readdirSync(targetPath)) {
      if (containsNestedLink(path.join(targetPath, child))) return true;
    }
  }
  return false;
}

function hasProtectedStageContent(stageDir) {
  // 1. Never auto-delete a stage retaining a non-empty previous-release backup (failed Recycle Bin fallback).
  const prevRelease = path.join(stageDir, 'previous-release');
  try {
    if (fs.existsSync(prevRelease)) {
      const st = fs.lstatSync(prevRelease);
      if (st.isSymbolicLink() || (st.isDirectory() && fs.readdirSync(prevRelease).length > 0)) {
        return true;
      }
    }
  } catch {
    return true;
  }
  // 2. Never auto-delete an unconsumed `--stage-only` candidate awaiting `--activate`.
  const hasManifest = fs.existsSync(path.join(stageDir, 'stage-manifest.json'));
  const isConsumed = fs.existsSync(path.join(stageDir, 'stage-consumed.json'));
  if (hasManifest && !isConsumed) {
    return true;
  }
  return false;
}

function cleanTestOutput(root, options = {}, deps = {}) {
  const { dryRun = false, keepPacks = 3, minAgeMinutes = 10, now = Date.now() } = options;
  const testOutput = path.join(root, 'test-output');
  assertPlainAncestors(testOutput);
  if (!fs.existsSync(testOutput)) {
    return {
      removedCount: 0,
      retainedCount: 0,
      protectedBackups: 0,
      skippedLinks: 0,
      dryRun,
      removedNames: [],
    };
  }
  const guard = deps.guard || assertNotRunning;
  guard(path.join(root, 'dist'), root);
  guard(testOutput, root);

  for (const name of fs.readdirSync(testOutput)) {
    if (LOCK_FILES.has(name.toLowerCase())) {
      throw new Error(`Another update or pack may be running (lock file exists: ${name}).`);
    }
  }

  const lock = dryRun ? null : (deps.acquireLock || acquireBuildLock)(root, 'clean');
  let failure;
  try {
    const rawEntries = fs.readdirSync(testOutput).filter(name => !LOCK_FILES.has(name.toLowerCase()));
    const cutoffMs = now - minAgeMinutes * 60 * 1000;
    const packStages = [];
    const candidates = [];
    let retainedCount = 0;
    let protectedBackups = 0;
    let skippedLinks = 0;

    for (const name of rawEntries) {
      const full = path.join(testOutput, name);
      let stat;
      try {
        stat = fs.lstatSync(full);
      } catch (err) {
        if (err.code === 'ENOENT') continue;
        throw err;
      }
      if (stat.isSymbolicLink()) {
        skippedLinks++;
        retainedCount++;
        continue;
      }
      if (!stat.isDirectory() && !stat.isFile()) {
        retainedCount++;
        continue;
      }
      if (stat.mtimeMs > cutoffMs) {
        retainedCount++;
        continue;
      }
      if (stat.isDirectory() && PACK_STAGE_RE.test(name)) {
        if (hasProtectedStageContent(full)) {
          protectedBackups++;
          retainedCount++;
          continue;
        }
        packStages.push({ name, full, mtimeMs: stat.mtimeMs });
      } else {
        candidates.push({ name, full });
      }
    }

    packStages.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
    const keptStages = packStages.slice(0, keepPacks);
    const expiredStages = packStages.slice(keepPacks);
    retainedCount += keptStages.length;

    const toRemove = [...candidates, ...expiredStages];
    const removedNames = [];
    for (const item of toRemove) {
      if (containsNestedLink(item.full)) {
        skippedLinks++;
        retainedCount++;
        continue;
      }
      if (!dryRun) {
        fs.rmSync(item.full, { recursive: true, force: false });
      }
      removedNames.push(item.name);
    }

    return {
      removedCount: removedNames.length,
      retainedCount,
      protectedBackups,
      skippedLinks,
      dryRun,
      removedNames,
    };
  } catch (err) {
    failure = err;
    throw err;
  } finally {
    if (lock) (deps.releaseLock || releaseBuildLock)(lock, failure);
  }
}

function main(argv = process.argv.slice(2)) {
  const root = path.resolve(__dirname, '..');
  const opts = parseCleanArgs(argv);
  const res = cleanTestOutput(root, opts);
  const modeLabel = res.dryRun ? '[DRY-RUN] Would remove' : 'Removed';
  console.log(
    `${modeLabel} ${res.removedCount} historical entries from test-output/ (retained: ${res.retainedCount}, protected backups/stages: ${res.protectedBackups}, skipped links: ${res.skippedLinks}).`
  );
}

module.exports = { parseCleanArgs, cleanTestOutput, hasProtectedStageContent, containsNestedLink };

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error('ERROR: ' + err.message);
    process.exitCode = 1;
  }
}
