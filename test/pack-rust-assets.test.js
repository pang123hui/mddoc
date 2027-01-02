'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {
  copyPortableRustData,
  isLegacyElectronSessionCacheDir,
  isOrphanDataTempFile,
} = require('../scripts/pack-rust');

const ROOT = path.resolve(__dirname, '..');

test('slim Tauri frontendDist excludes unbundled cm6 sources and backend-only help blobs', () => {
  const feDist = path.join(ROOT, 'src-tauri', 'gen', 'frontend-dist');
  assert(fs.existsSync(path.join(feDist, 'index.html')), 'gen/frontend-dist/index.html must exist after build');
  assert(fs.existsSync(path.join(feDist, 'vendor', 'cm6-editor.bundle.js')));
  assert(fs.existsSync(path.join(feDist, 'vendor', 'mermaid', 'mermaid.min.js')));
  assert(fs.existsSync(path.join(feDist, 'vendor', 'katex', 'katex.min.js')));

  for (const forbidden of [
    path.join(feDist, 'cm6'),
    path.join(feDist, 'vendor', 'help-data.json'),
    path.join(feDist, 'vendor', 'help-data.json.gz'),
    path.join(feDist, 'vendor', 'changelog.txt'),
  ]) {
    assert.equal(fs.existsSync(forbidden), false, 'Must not embed duplicate/raw asset in Tauri frontendDist: ' + forbidden);
  }
});

test('Rust offline help archive includes real Rust crate licenses without unused Chromium entries', () => {
  const gzPath = path.join(ROOT, 'src-tauri', 'gen', 'help', 'help-data-rust.json.gz');
  assert(fs.existsSync(gzPath), 'help-data-rust.json.gz must exist after build');
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8'));
  assert(Array.isArray(data.licenses) && data.licenses.length > 50);
  const tauriEntries = data.licenses.filter(x => typeof x.name === 'string' && x.name.startsWith('Rust crate: tauri '));
  assert(tauriEntries.length > 0, 'must include tauri crate entry');
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const cargoBase = process.env.CARGO_HOME || (home ? path.join(home, '.cargo') : '');
  const hasCargoRegistry =
    (cargoBase && fs.existsSync(path.join(cargoBase, 'registry', 'src'))) ||
    (cargoBase && fs.existsSync(path.join(cargoBase, 'registry', 'cache')));
  if (hasCargoRegistry) {
    assert(
      tauriEntries.some(x => !x.name.endsWith('Cargo.lock metadata') && /MIT|Apache/i.test(x.text)),
      'populated Cargo src or cache must embed real upstream tauri license text rather than placeholder metadata'
    );
  }
  assert(!data.licenses.some(x => typeof x.name === 'string' && x.name.startsWith('Chromium / ')));
});

test('extractLicensesFromCrateArchive reads root LICENSE and Cargo.toml directly from .crate tar.gz', t => {
  const { extractLicensesFromCrateArchive } = require('../scripts/build');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-crate-tar-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const makeTarEntry = (entryName, content, typeChar = '0', isUstar = true) => {
    const body = Buffer.from(content, 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(entryName, 0, Math.min(100, Buffer.byteLength(entryName)), 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(body.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.write('        ', 148, 8, 'ascii');
    header[156] = typeChar.charCodeAt(0);
    if (isUstar) header.write('ustar\0', 257, 6, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i];
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    const pad = Buffer.alloc((512 - (body.length % 512)) % 512, 0);
    return Buffer.concat([header, body, pad]);
  };

  const paxRecord = (() => {
    const kv = 'path=demo-1.2.3/LICENSE-APACHE\n';
    let len = kv.length + 3;
    let rec = `${len} ${kv}`;
    if (Buffer.byteLength(rec) !== len) {
      len = Buffer.byteLength(rec);
      rec = `${len} ${kv}`;
    }
    return rec;
  })();

  const tar = Buffer.concat([
    makeTarEntry('demo-1.2.3/Cargo.toml', '[package]\nname = "demo"\nlicense = "MIT OR Apache-2.0"\n'),
    makeTarEntry('demo-1.2.3/LICENSE-MIT', 'Permission is hereby granted, free of charge (MIT)...'),
    makeTarEntry('PaxHeader/LICENSE-APACHE', paxRecord, 'x'),
    makeTarEntry('truncated_name', 'Apache License, Version 2.0...'),
    makeTarEntry('demo-1.2.3/src/LICENSE-IGNORED', 'Nested file must be ignored'),
    Buffer.alloc(1024, 0),
  ]);
  const cratePath = path.join(tmp, 'demo-1.2.3.crate');
  fs.writeFileSync(cratePath, zlib.gzipSync(tar));

  const parsed = extractLicensesFromCrateArchive(cratePath, 'demo', '1.2.3');
  assert(parsed);
  assert.equal(parsed.licenseFiles.length, 2);
  assert.equal(parsed.licenseFiles[0].file, 'LICENSE-APACHE');
  assert.match(parsed.licenseFiles[0].text, /Apache License/);
  assert.equal(parsed.licenseFiles[1].file, 'LICENSE-MIT');
  assert.match(parsed.licenseFiles[1].text, /MIT/);
  assert.match(parsed.cargoTomlText, /MIT OR Apache-2.0/);
});

test('copyPortableRustData strips legacy Electron session cache and orphan atomic temps while preserving user data', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-rust-data-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const prev = path.join(tmp, 'prev');
  const next = path.join(tmp, 'next');
  fs.mkdirSync(path.join(prev, 'data', 'session', 'Local Storage'), { recursive: true });
  fs.mkdirSync(path.join(prev, 'data', 'webview2', 'EBWebView'), { recursive: true });
  fs.mkdirSync(path.join(prev, 'data', 'custom-notes'), { recursive: true });

  fs.writeFileSync(path.join(prev, 'data', 'preferences.json'), '{"theme":"dark"}');
  fs.writeFileSync(path.join(prev, 'data', 'recovery.json'), '{"version":4}');
  fs.writeFileSync(path.join(prev, 'data', 'preferences.json.31806593cb5a.tmp'), 'stale');
  fs.writeFileSync(path.join(prev, 'data', 'recovery.json.abcdef012345.tmp'), 'stale');
  fs.writeFileSync(path.join(prev, 'data', 'keep.tmp'), 'user-temp');
  fs.writeFileSync(path.join(prev, 'data', 'session', 'Local Storage', 'LOCK'), '');
  fs.writeFileSync(path.join(prev, 'data', 'webview2', 'EBWebView', 'state.bin'), 'wv2');
  fs.writeFileSync(path.join(prev, 'data', 'custom-notes', 'memo.md'), '# Memo');

  assert.equal(isOrphanDataTempFile('preferences.json.31806593cb5a.tmp'), true);
  assert.equal(isOrphanDataTempFile('keep.tmp'), false);
  assert.equal(isLegacyElectronSessionCacheDir(path.join(prev, 'data', 'session')), true);

  fs.mkdirSync(next, { recursive: true });
  copyPortableRustData(prev, next);

  assert.equal(fs.readFileSync(path.join(next, 'data', 'preferences.json'), 'utf8'), '{"theme":"dark"}');
  assert.equal(fs.readFileSync(path.join(next, 'data', 'recovery.json'), 'utf8'), '{"version":4}');
  assert.equal(fs.readFileSync(path.join(next, 'data', 'keep.tmp'), 'utf8'), 'user-temp');
  assert.equal(fs.readFileSync(path.join(next, 'data', 'webview2', 'EBWebView', 'state.bin'), 'utf8'), 'wv2');
  assert.equal(fs.readFileSync(path.join(next, 'data', 'custom-notes', 'memo.md'), 'utf8'), '# Memo');
  assert.equal(fs.existsSync(path.join(next, 'data', 'preferences.json.31806593cb5a.tmp')), false);
  assert.equal(fs.existsSync(path.join(next, 'data', 'recovery.json.abcdef012345.tmp')), false);
  assert.equal(fs.existsSync(path.join(next, 'data', 'session')), false);

  // If a user ever stored a .md document inside data/session/, it must NOT be treated as disposable cache
  const prev2 = path.join(tmp, 'prev2');
  const next2 = path.join(tmp, 'next2');
  fs.mkdirSync(path.join(prev2, 'data', 'session', 'Local Storage'), { recursive: true });
  fs.writeFileSync(path.join(prev2, 'data', 'session', 'important.md'), '# Keep me');
  fs.mkdirSync(next2, { recursive: true });
  copyPortableRustData(prev2, next2);
  assert.equal(fs.readFileSync(path.join(next2, 'data', 'session', 'important.md'), 'utf8'), '# Keep me');
});
