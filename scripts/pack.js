'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');

function releaseEntries(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory).filter(name =>
    name === 'win-unpacked' || name === 'builder-debug.yml' ||
    /^MdDoc-\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?-Windows-x64\.zip$/.test(name));
}
function stagingEntries(directory, zipName) {
  const release = new Set(['win-unpacked', zipName, 'builder-debug.yml']);
  // electron-builder writes this diagnostic only in a non-CI TTY. Keep it
  // in our unique staging directory; it is not a runtime/release artifact.
  const diagnostic = 'builder-effective-config.yaml';
  const actual = fs.readdirSync(directory);
  const unexpected = actual.filter(name => !release.has(name) && name !== diagnostic);
  if (unexpected.length) {
    throw new Error('Unexpected staging files: ' + JSON.stringify(unexpected) + '. Output retained at ' + directory + '; existing release retained.');
  }
  if (actual.includes(diagnostic)) {
    const target = path.join(directory, diagnostic);
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Build diagnostic must be a regular file: ' + target);
  }
  return actual.filter(name => release.has(name));
}
function assertPlainAncestors(target) {
  let current = path.resolve(target);
  for (;;) {
    try {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Refusing linked build path: ' + current);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
function assertNoLinks(target) {
  const stat = fs.lstatSync(target);
  if (stat.isSymbolicLink()) throw new Error('Refusing linked build/data path: ' + target);
  if (!stat.isDirectory() && !stat.isFile()) throw new Error('Refusing non-regular build/data path: ' + target);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(target)) assertNoLinks(path.join(target, name));
  }
}
function copyPortableData(previous, next) {
  const source = path.join(previous, 'data');
  if (!fs.existsSync(source)) return;
  assertNoLinks(source);
  const destination = path.join(next, 'data');
  if (fs.existsSync(destination)) throw new Error('New build unexpectedly contains data.');
  fs.cpSync(source, destination, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
}
// Files outside the generated runtime are never silently dropped. Copy only
// absent paths; generated runtime files are intentionally replaced by the build.
function copyPortableExtras(previous, next) {
  if (!fs.existsSync(previous)) return;
  assertNoLinks(previous);
  assertNoLinks(next);
  function visit(source, destination, top = false) {
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      if (top && entry.name.toLowerCase() === 'data') continue;
      const from = path.join(source, entry.name), to = path.join(destination, entry.name);
      if (!fs.existsSync(to)) {
        fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
      } else {
        const target = fs.lstatSync(to);
        if (entry.isDirectory() !== target.isDirectory()) throw new Error('User-file/runtime type conflict: ' + to);
        if (entry.isDirectory()) visit(from, to);
      }
    }
  }
  visit(previous, next, true);
}
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(path.basename(command) + ' failed (' + result.status + ').');
}
function runCapture(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', input: '', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(path.basename(command) + ' failed (' + result.status + ')' + (detail ? ': ' + detail : '.'));
  }
  return result.stdout || '';
}
function quotePS(value) { return "'" + value.replace(/'/g, "''") + "'"; }
function powershell(script, root) {
  run(path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop'; " + script + '; exit 0'], root);
}
function isTerminatedGhostProcess(proc) {
  return !!proc && proc.threads === 0 && proc.handles === 0 && !proc.path;
}
function findBlockingProcesses(processes, dist) {
  const resolved = path.resolve(dist);
  const base = (resolved.endsWith(path.sep) ? resolved : resolved + path.sep).toLowerCase();
  return processes.filter(proc => {
    if (isTerminatedGhostProcess(proc)) return false;
    if (typeof proc?.path !== 'string' || !proc.path) return true;
    const candidate = path.resolve(proc.path).toLowerCase();
    return candidate === resolved.toLowerCase() || candidate.startsWith(base);
  });
}
const PROCESS_JSON_BEGIN = 'MDDOC_PROCESS_JSON_BEGIN';
const PROCESS_JSON_END = 'MDDOC_PROCESS_JSON_END';
function parseProcessListOutput(stdout) {
  const lines = String(stdout || '').replace(/\r\n/g, '\n').split('\n').map(line => line.trim());
  const starts = [], ends = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === PROCESS_JSON_BEGIN) starts.push(i);
    if (lines[i] === PROCESS_JSON_END) ends.push(i);
  }
  if (starts.length !== 1 || ends.length !== 1 || ends[0] <= starts[0]) {
    throw new Error('Unexpected process query output markers.');
  }
  const body = lines.slice(starts[0] + 1, ends[0]).join('\n').trim();
  if (!body) return [];
  const parsed = JSON.parse(body);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Unexpected process query JSON payload.');
  }
  return Array.isArray(parsed) ? parsed : [parsed];
}
function listMdDocProcesses(root) {
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = `$ErrorActionPreference='Stop'; $items=@(Get-Process -Name MdDoc -ErrorAction SilentlyContinue | ForEach-Object { $p=$null; $t=$null; $h=$null; try { $p=$_.Path } catch {}; try { if ($null -ne $_.Threads) { $t=[int]$_.Threads.Count } } catch {}; try { if ($null -ne $_.HandleCount) { $h=[int]$_.HandleCount } } catch {}; [PSCustomObject]@{ id=[int]$_.Id; path=$p; threads=$t; handles=$h } }); Write-Output '${PROCESS_JSON_BEGIN}'; ConvertTo-Json -InputObject $items -Compress; Write-Output '${PROCESS_JSON_END}'; exit 0`;
  const stdout = runCapture(ps, ['-NoProfile', '-NonInteractive', '-Command', script], root);
  return parseProcessListOutput(stdout);
}
function assertNotRunning(dist, root, listProcesses = listMdDocProcesses) {
  if (findBlockingProcesses(listProcesses(root), dist).length > 0) {
    throw new Error('Close MdDoc before packing; the existing release has not been replaced.');
  }
}
function recycle(targets, base, root) {
  for (const target of targets) {
    if (path.dirname(path.resolve(target)) !== path.resolve(base)) throw new Error('Release target is outside backup directory.');
    assertNoLinks(target);
  }
  if (!targets.length) return;
  powershell(`Add-Type -AssemblyName Microsoft.VisualBasic; foreach($target in @(${targets.map(quotePS).join(',')})) { if ((Get-Item -LiteralPath $target).PSIsContainer) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($target,'OnlyErrorDialogs','SendToRecycleBin','ThrowException') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($target,'OnlyErrorDialogs','SendToRecycleBin','ThrowException') } }`, root);
}
// The old release remains recoverable until ALL new output has moved into place.
// If a filesystem operation fails, roll back using renames only, never delete.
function replaceRelease(staging, dist, names, previous, rename = fs.renameSync) {
  const backup = path.join(staging, 'previous-release');
  fs.mkdirSync(backup);
  const movedOld = [], movedNew = [];
  try {
    for (const name of previous) {
      rename(path.join(dist, name), path.join(backup, name));
      movedOld.push(name);
    }
    for (const name of names) {
      rename(path.join(staging, name), path.join(dist, name));
      movedNew.push(name);
    }
  } catch (error) {
    try {
      for (const name of movedNew.reverse()) rename(path.join(dist, name), path.join(staging, name));
      for (const name of movedOld.reverse()) rename(path.join(backup, name), path.join(dist, name));
    } catch (rollbackError) {
      throw new Error('Replacement and rollback failed. No files were deleted. Close MdDoc and inspect ' + backup + ' and ' + dist + ': ' + rollbackError.message, { cause: error });
    }
    throw new Error('Replacement failed; previous release restored. New build retained at ' + staging + ': ' + error.message, { cause: error });
  }
  return backup;
}
function parseArguments(args) {
  if (!args.length) return { mode: 'default' };
  if (args.length === 1 && args[0] === '--electron') return { mode: 'electron' };
  if (args.length === 1 && args[0] === '--stage-only') return { mode: 'stage' };
  if (args.length === 2 && args[0] === '--activate' && /^pack-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(args[1])) return { mode: 'activate', id: args[1] };
  throw new Error('Usage: npm run pack -- [--electron | --stage-only | --activate pack-UUID]');
}
async function buildStage(root, pkg, deps = {}) {
  const identity = deps.identity || require('./pack-stage-manifest');
  const execute = deps.run || run;
  const before = identity.captureInputs(root);
  execute(process.execPath, [path.join(root, 'scripts', 'build.js')], root);
  const id = 'pack-' + randomUUID(), stage = identity.stagePath(root, id);
  const runtime = path.join(stage, 'runtime');
  fs.mkdirSync(runtime, { recursive: true });
  // Optional offline fallback: a local unpacked Electron distribution of the locked version.
  const electronDist = process.env.MDDOC_ELECTRON_DIST;
  const electronArgs = electronDist ? ['--config.electronDist=' + electronDist] : [];
  execute(process.execPath, [require.resolve('electron-builder/out/cli/cli.js'), '--win', 'dir', 'zip', '--x64', '--publish', 'never',
    '--config.directories.output=' + runtime, ...electronArgs], root);
  await identity.createStageManifest(root, id, before);
  return id;
}
async function activateStage(root, id, deps = {}) {
  const identity = deps.identity || require('./pack-stage-manifest');
  const preservation = deps.preservation || require('./pack-preservation');
  const guard = deps.guard || assertNotRunning;
  const dist = path.join(root, 'dist');
  assertPlainAncestors(dist);
  guard(dist, root);
  const candidate = await identity.verifyStage(root, id);
  guard(candidate.stage, root);
  const staging = path.join(root, 'test-output', 'activate-' + randomUUID());
  fs.mkdirSync(staging);
  const names = stagingEntries(candidate.runtime, candidate.zipName);
  for (const name of fs.readdirSync(candidate.runtime)) fs.cpSync(path.join(candidate.runtime, name), path.join(staging, name), { recursive: true, errorOnExist: true, force: false });
  identity.verifyArtifactDirectory(root, staging, candidate.manifest);
  // Never add user state to the reusable candidate. Take a fresh snapshot only
  // after the installed app has closed, not during the earlier build/test phase.
  guard(dist, root); guard(candidate.stage, root);
  const previous = releaseEntries(dist);
  for (const name of previous) assertNoLinks(path.join(dist, name));
  const oldRuntime = path.join(dist, 'win-unpacked'), newRuntime = path.join(staging, 'win-unpacked');
  // Locale paks removed by electronLanguages are runtime payload, not user extras.
  const localeDirectory = path.join(newRuntime, 'locales');
  const localeFiles = fs.existsSync(localeDirectory) ? fs.readdirSync(localeDirectory).filter(name => /\.pak$/i.test(name)) : [];
  const ignore = localeFiles.length ? relative => /^locales\/[^/]+\.pak$/i.test(relative) : undefined;
  const snapshot = preservation.capturePreservation(oldRuntime, newRuntime, { ignore });
  preservation.copyPreservation(snapshot, oldRuntime, newRuntime);
  await identity.verifyStage(root, id);
  guard(dist, root); guard(candidate.stage, root);
  identity.verifyArtifactFiles(root, staging, candidate.manifest);
  preservation.verifyPreservation(snapshot, oldRuntime, newRuntime);
  if (JSON.stringify(releaseEntries(dist).sort()) !== JSON.stringify([...previous].sort())) throw new Error('Installed release entries changed during activation.');
  guard(dist, root); guard(candidate.stage, root);
  fs.mkdirSync(dist, { recursive: true });
  // Consume before the first rename: any interrupted replacement requires
  // inspection, never an automatic retry with uncertain installation state.
  identity.markConsumed(root, id);
  const backup = (deps.replace || replaceRelease)(staging, dist, names, previous);
  try {
    const published = { ...candidate.manifest, inventory: candidate.manifest.inventory?.filter(item => names.includes(item.path.split('/')[0])) };
    identity.verifyArtifactFiles(root, dist, published);
    preservation.verifyPreservedOutput(snapshot, path.join(dist, 'win-unpacked'));
    preservation.verifyPreviousRelease(snapshot, path.join(backup, 'win-unpacked'));
  } catch (error) {
    // A restarted application may already have written new state. Do not roll
    // back over it or recycle the old evidence after post-install uncertainty.
    throw new Error('Post-install verification failed; both releases retained. Inspect ' + dist + ' and ' + backup + ': ' + error.message, { cause: error });
  }
  try {
    (deps.recycle || recycle)(previous.map(name => path.join(backup, name)), backup, root);
    console.log('Previous release sent to Recycle Bin.');
  } catch (error) {
    console.warn('New release installed, but some old files could not be recycled. Retained backup: ' + backup + '. ' + error.message);
  }
  console.log('Latest release: ' + path.join(dist, candidate.zipName) + '. Portable data and extra files preserved.');
  return { staging, backup, id };
}
async function main(args = process.argv.slice(2), deps = {}) {
  const options = parseArguments(args);
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64 packaging requires Windows x64 Node.js.');
  const root = deps.root || path.resolve(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (pkg.build.directories.output !== 'dist') throw new Error('Build output must be dist.');
  assertPlainAncestors(path.join(root, 'test-output'));
  assertPlainAncestors(path.join(root, 'node_modules'));
  assertPlainAncestors(path.join(root, 'src', 'ui', 'vendor'));
  // Explicit staging never even inspects the installed dist tree. Preserve the
  // historical default entry guard, including updater/BAT behavior.
  if (options.mode !== 'stage') {
    assertPlainAncestors(path.join(root, 'dist'));
    (deps.guard || assertNotRunning)(path.join(root, 'dist'), root);
  }
  const { acquireBuildLock, releaseBuildLock } = deps.lock || require('./build-lock');
  const lock = acquireBuildLock(root, 'pack');
  let failure;
  try {
    if (
      options.mode === 'default' &&
      !deps.build &&
      !deps.activate &&
      fs.existsSync(path.join(root, 'src-tauri', 'Cargo.toml'))
    ) {
      const { packRust } = require('./pack-rust');
      return await packRust(root, pkg, deps);
    }
    const id = options.mode === 'activate' ? options.id : await (deps.build || buildStage)(root, pkg, deps);
    if (options.mode === 'stage') {
      console.log('Built and structurally verified candidate: ' + id + '. UI tests have not been asserted. Installed release untouched.');
      console.log('After isolated tests, close MdDoc and keep it closed: npm run pack -- --activate ' + id);
      return { id, status: 'built' };
    }
    return await (deps.activate || activateStage)(root, id, deps);
  } catch (error) {
    failure = error;
    throw error;
  } finally { releaseBuildLock(lock, failure); }
}
module.exports = { releaseEntries, stagingEntries, copyPortableData, copyPortableExtras, replaceRelease, assertPlainAncestors, assertNoLinks, recycle, findBlockingProcesses, parseProcessListOutput, assertNotRunning, parseArguments, buildStage, activateStage, main };
if (require.main === module) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
