'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cleanTestOutput, parseCleanArgs } = require('../scripts/clean-test-output');

test('parseCleanArgs validates flags and bounds', () => {
  assert.deepEqual(parseCleanArgs([]), { dryRun: false, keepPacks: 3, minAgeMinutes: 10 });
  assert.deepEqual(parseCleanArgs(['--dry-run', '--all', '--keep-packs=2']), {
    dryRun: true,
    keepPacks: 2,
    minAgeMinutes: 0,
  });
  assert.throws(() => parseCleanArgs(['--keep-packs=-1']), /Invalid --keep-packs/);
  assert.throws(() => parseCleanArgs(['--unknown']), /Usage:/);
});

test('cleanTestOutput acquires lock, preserves non-empty previous-release & unconsumed stages, and refuses nested junctions', { skip: process.platform !== 'win32' }, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-clean-to-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-outside-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  const to = path.join(root, 'test-output');
  fs.mkdirSync(to, { recursive: true });
  const now = Date.now();
  const oldTime = new Date(now - 60 * 60 * 1000);
  const setAge = (p, dt) => fs.utimesSync(p, dt, dt);

  // Active lock must block any deletion
  const lockFile = path.join(to, 'build.lock');
  fs.writeFileSync(lockFile, 'busy');
  const oldSmoke = path.join(to, 'smoke-old');
  fs.mkdirSync(oldSmoke);
  setAge(oldSmoke, oldTime);
  assert.throws(() => cleanTestOutput(root, { minAgeMinutes: 10, now }, { guard: () => {} }), /lock file exists/);
  assert.equal(fs.existsSync(oldSmoke), true);
  fs.unlinkSync(lockFile);

  // Create 3 clean pack stages + 1 protected stage with previous-release + 1 unconsumed stage + 1 dir with nested junction
  const p1 = path.join(to, 'pack-11111111-1111-1111-1111-111111111111');
  const p2 = path.join(to, 'activate-22222222-2222-2222-2222-222222222222');
  const p3 = path.join(to, 'pack-rust-33333333-3333-3333-3333-333333333333');
  const pRetainedBackup = path.join(to, 'pack-rust-44444444-4444-4444-4444-444444444444');
  const pUnconsumed = path.join(to, 'pack-55555555-5555-5555-5555-555555555555');
  const fresh = path.join(to, 'fresh-run');
  const nestedLinkHolder = path.join(to, 'nested-link-holder');

  for (const d of [p1, p2, p3, pRetainedBackup, pUnconsumed, fresh, nestedLinkHolder]) fs.mkdirSync(d);
  fs.mkdirSync(path.join(pRetainedBackup, 'previous-release'));
  fs.writeFileSync(path.join(pRetainedBackup, 'previous-release', 'recovery.json'), 'precious-backup');
  fs.writeFileSync(path.join(pUnconsumed, 'stage-manifest.json'), '{}');

  fs.writeFileSync(path.join(outside, 'sentinel.txt'), 'safe');
  fs.symlinkSync(outside, path.join(to, 'linked-dir'), 'junction');
  fs.symlinkSync(outside, path.join(nestedLinkHolder, 'inner-junction'), 'junction');

  setAge(pRetainedBackup, new Date(now - 300 * 60 * 1000));
  setAge(pUnconsumed, new Date(now - 240 * 60 * 1000));
  setAge(p1, new Date(now - 180 * 60 * 1000));
  setAge(p2, new Date(now - 120 * 60 * 1000));
  setAge(p3, new Date(now - 90 * 60 * 1000));
  setAge(nestedLinkHolder, oldTime);
  setAge(fresh, new Date(now - 1 * 60 * 1000));

  // Dry-run removes nothing
  const dry = cleanTestOutput(root, { dryRun: true, keepPacks: 2, minAgeMinutes: 10, now }, { guard: () => {} });
  assert.equal(dry.removedCount, 2); // smoke-old + p1
  assert.equal(dry.protectedBackups, 2); // pRetainedBackup + pUnconsumed
  assert.equal(dry.skippedLinks, 2); // top linked-dir + nestedLinkHolder
  assert.equal(fs.existsSync(oldSmoke), true);

  // Real run acquires & releases clean lock, removes smoke-old & p1, and protects everything else
  const res = cleanTestOutput(root, { dryRun: false, keepPacks: 2, minAgeMinutes: 10, now }, { guard: () => {} });
  assert.equal(res.removedCount, 2);
  assert.equal(res.protectedBackups, 2);
  assert.equal(res.skippedLinks, 2);
  assert.equal(fs.existsSync(path.join(to, 'build.lock')), false, 'lock must be cleanly released');
  assert.equal(fs.existsSync(oldSmoke), false);
  assert.equal(fs.existsSync(p1), false);
  assert.equal(fs.existsSync(p2), true);
  assert.equal(fs.existsSync(p3), true);
  assert.equal(fs.existsSync(path.join(pRetainedBackup, 'previous-release', 'recovery.json')), true);
  assert.equal(fs.existsSync(path.join(pUnconsumed, 'stage-manifest.json')), true);
  assert.equal(fs.existsSync(nestedLinkHolder), true);
  assert.equal(fs.existsSync(fresh), true);
  assert.equal(fs.readFileSync(path.join(outside, 'sentinel.txt'), 'utf8'), 'safe');
});
