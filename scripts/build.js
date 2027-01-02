'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const rustHelpOnly = process.argv.includes('--rust-help-only');
const vendor = path.join(root, 'src', 'ui', 'vendor');

function isRegularFileNoLink(filePath) {
  try {
    const st = fs.lstatSync(filePath);
    return st.isFile() && !st.isSymbolicLink();
  } catch {
    return false;
  }
}

function writeFileIfChanged(targetPath, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
  if (isRegularFileNoLink(targetPath)) {
    try {
      const existing = fs.readFileSync(targetPath);
      if (existing.equals(buf)) return false;
    } catch {
      // Rewrite if unreadable
    }
  }
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, buf);
  return true;
}

function collectBaseNpmLicenses() {
  const baseLicenses = [];
  const addTo = (list, name, file) => list.push({ name, text: fs.readFileSync(file, 'utf8') });
  addTo(baseLicenses, 'MdDoc — MIT', path.join(root, 'LICENSE'));
  addTo(baseLicenses, 'Third-party notices', path.join(root, 'THIRD-PARTY-NOTICES.txt'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  for (const [relative, meta] of Object.entries(lock.packages || {})) {
    if (!relative || meta.dev) continue;
    const folder = path.join(root, relative);
    const packageFile = path.join(folder, 'package.json');
    if (!isRegularFileNoLink(packageFile)) continue;
    const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
    const names = fs
      .readdirSync(folder)
      .filter(name => /^(licen[cs]e|copying|notice|copyright)([.-]|$)/i.test(name) && isRegularFileNoLink(path.join(folder, name)))
      .sort();
    if (names.length) {
      for (const name of names) addTo(baseLicenses, `${pkg.name} ${pkg.version} — ${name}`, path.join(folder, name));
    } else {
      const readme = fs.readdirSync(folder).find(name => /^readme(?:\.|$)/i.test(name) && isRegularFileNoLink(path.join(folder, name)));
      if (readme) addTo(baseLicenses, `${pkg.name} ${pkg.version} — ${readme} (upstream documentation)`, path.join(folder, readme));
      baseLicenses.push({
        name: `${pkg.name} ${pkg.version} — package metadata`,
        text: `${pkg.name} ${pkg.version}\nDeclared license: ${typeof pkg.license === 'string' ? pkg.license : 'Not specified'}\n\nThis installed package does not include a root-level license text. This entry reports package metadata only; it does not replace upstream license terms.`,
      });
    }
  }
  return { baseLicenses, addTo };
}

function parseCargoLockPackages(cargoLockPath) {
  if (!isRegularFileNoLink(cargoLockPath)) return [];
  const raw = fs.readFileSync(cargoLockPath, 'utf8');
  const pkgs = [];
  for (const block of raw.split(/^\[\[package\]\]\r?$/m).slice(1)) {
    const name = block.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
    const version = block.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
    const source = block.match(/^source\s*=\s*"([^"]+)"/m)?.[1] || '';
    if (name && version && name !== 'mddoc' && source) {
      pkgs.push({ name, version });
    }
  }
  pkgs.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  return pkgs;
}

function locateCargoSubdirs(kind) {
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const cargoHome = process.env.CARGO_HOME || (home ? path.join(home, '.cargo') : '');
  const subRoot = cargoHome ? path.join(cargoHome, 'registry', kind) : '';
  if (!subRoot || !fs.existsSync(subRoot)) return [];
  return fs
    .readdirSync(subRoot, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.isSymbolicLink())
    .map(e => path.join(subRoot, e.name));
}

// Extract root-level LICENSE*/COPYING*/NOTICE*/COPYRIGHT* and Cargo.toml directly from a `.crate`
// (gzipped USTAR tar archive in ~/.cargo/registry/cache) so `cargo fetch` in CI or cold machines
// produces real upstream license notices without requiring prior `cargo build`/`cargo test` extraction.
function extractLicensesFromCrateArchive(crateFile, name, version) {
  let tar;
  try {
    tar = zlib.gunzipSync(fs.readFileSync(crateFile));
  } catch {
    return null;
  }
  const expectedPrefix = `${name}-${version}/`;
  const licenseFiles = [];
  let cargoTomlText = null;
  let pendingLongName = null;
  let pendingPaxPath = null;
  let pendingPaxSize = null;
  let offset = 0;

  function parsePaxRecords(buf) {
    const str = buf.toString('utf8');
    let idx = 0;
    const out = {};
    while (idx < str.length) {
      const sp = str.indexOf(' ', idx);
      if (sp < 0) break;
      const recLen = parseInt(str.slice(idx, sp), 10);
      if (!Number.isFinite(recLen) || recLen <= sp - idx + 1) break;
      const rec = str.slice(sp + 1, idx + recLen).replace(/\n$/, '');
      const eq = rec.indexOf('=');
      if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
      idx += recLen;
    }
    return out;
  }

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    // Two zero blocks mark end-of-archive
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const readCString = (start, len) => {
      let end = start;
      const limit = start + len;
      while (end < limit && header[end] !== 0) end++;
      return header.subarray(start, end).toString('utf8');
    };

    const rawName = readCString(0, 100);
    const isUstar = header.subarray(257, 262).toString('ascii') === 'ustar';
    const prefix = isUstar && header[345] !== 0 ? readCString(345, 155) : '';
    const sizeOctal = readCString(124, 12).replace(/\0/g, '').trim();
    const headerSize = /^[0-7]+$/.test(sizeOctal) ? parseInt(sizeOctal, 8) : 0;
    const typeFlag = header[156];
    const size = pendingPaxSize !== null && typeFlag !== 120 && typeFlag !== 103 ? pendingPaxSize : headerSize;
    offset += 512;

    if (!Number.isFinite(size) || size < 0 || offset + size > tar.length) break;
    const body = tar.subarray(offset, offset + size);
    offset += Math.ceil(size / 512) * 512;

    if (typeFlag === 76 /* 'L' GNU LongLink */) {
      pendingLongName = body.toString('utf8').replace(/\0+$/, '');
      continue;
    }
    if (typeFlag === 120 /* 'x' PAX per-file extended header */) {
      const pax = parsePaxRecords(body);
      if (typeof pax.path === 'string') pendingPaxPath = pax.path;
      if (typeof pax.size === 'string' && /^\d+$/.test(pax.size)) pendingPaxSize = Number(pax.size);
      continue;
    }
    if (typeFlag === 103 /* 'g' PAX global extended header */) {
      continue;
    }
    const fullName = (
      pendingPaxPath ||
      pendingLongName ||
      (prefix ? `${prefix}/${rawName}` : rawName)
    ).replace(/^\.\//, '');
    pendingLongName = null;
    pendingPaxPath = null;
    pendingPaxSize = null;

    // Only inspect regular files (0 or '0' = 48) directly at the crate root
    if (typeFlag !== 0 && typeFlag !== 48) continue;
    if (!fullName.startsWith(expectedPrefix)) continue;
    const rel = fullName.slice(expectedPrefix.length);
    if (!rel || rel.includes('/')) continue;

    if (/^(licen[cs]e|copying|notice|copyright)([.-]|$)/i.test(rel)) {
      licenseFiles.push({ file: rel, text: body.toString('utf8') });
    } else if (rel === 'Cargo.toml') {
      cargoTomlText = body.toString('utf8');
    }
  }

  licenseFiles.sort((a, b) => a.file.localeCompare(b.file));
  return { licenseFiles, cargoTomlText };
}

function collectRustCrateLicenses(cargoLockPath, addTo) {
  const crates = parseCargoLockPackages(cargoLockPath);
  const srcRoots = locateCargoSubdirs('src');
  const cacheRoots = locateCargoSubdirs('cache');
  const entries = [];
  for (const { name, version } of crates) {
    let crateDir = null;
    for (const reg of srcRoots) {
      const candidate = path.join(reg, `${name}-${version}`);
      try {
        const st = fs.lstatSync(candidate);
        if (st.isDirectory() && !st.isSymbolicLink()) {
          crateDir = candidate;
          break;
        }
      } catch {
        // ignore missing directory
      }
    }
    if (crateDir) {
      const files = fs
        .readdirSync(crateDir)
        .filter(f => /^(licen[cs]e|copying|notice|copyright)([.-]|$)/i.test(f) && isRegularFileNoLink(path.join(crateDir, f)))
        .sort();
      if (files.length) {
        for (const f of files) {
          addTo(entries, `Rust crate: ${name} ${version} — ${f}`, path.join(crateDir, f));
        }
        continue;
      }
      const tomlPath = path.join(crateDir, 'Cargo.toml');
      const declared = isRegularFileNoLink(tomlPath)
        ? fs.readFileSync(tomlPath, 'utf8').match(/^license\s*=\s*"([^"]+)"/m)?.[1]
        : null;
      entries.push({
        name: `Rust crate: ${name} ${version} — crate metadata`,
        text: `${name} ${version} (crates.io)\nDeclared license: ${declared || 'See upstream repository'}\n\nCrate archive did not include a standalone root license file.`,
      });
      continue;
    }

    // Fallback: inspect compressed .crate archive in ~/.cargo/registry/cache (populated by `cargo fetch`).
    let archiveFile = null;
    for (const cacheDir of cacheRoots) {
      const candidate = path.join(cacheDir, `${name}-${version}.crate`);
      if (isRegularFileNoLink(candidate)) {
        archiveFile = candidate;
        break;
      }
    }
    if (archiveFile) {
      const extracted = extractLicensesFromCrateArchive(archiveFile, name, version);
      if (extracted) {
        if (extracted.licenseFiles.length) {
          for (const item of extracted.licenseFiles) {
            entries.push({
              name: `Rust crate: ${name} ${version} — ${item.file}`,
              text: item.text,
            });
          }
          continue;
        }
        const declared = extracted.cargoTomlText?.match(/^license\s*=\s*"([^"]+)"/m)?.[1] || null;
        entries.push({
          name: `Rust crate: ${name} ${version} — crate metadata`,
          text: `${name} ${version} (crates.io)\nDeclared license: ${declared || 'See upstream repository'}\n\nCrate archive did not include a standalone root license file.`,
        });
        continue;
      }
    }

    entries.push({
      name: `Rust crate: ${name} ${version} — Cargo.lock metadata`,
      text: `${name} ${version} (locked in src-tauri/Cargo.lock)\nUpstream license terms apply as declared in crates.io metadata.`,
    });
  }
  return entries;
}

function writeRustHelpAssets(baseLicenses, addTo, changelogContent) {
  const tauriHelp = path.join(root, 'src-tauri', 'gen', 'help');
  fs.mkdirSync(tauriHelp, { recursive: true });
  const rustLicenses = [
    ...baseLicenses,
    ...collectRustCrateLicenses(path.join(root, 'src-tauri', 'Cargo.lock'), addTo),
  ];
  const rustHelpJson = JSON.stringify({ licenses: rustLicenses });
  writeFileIfChanged(path.join(tauriHelp, 'changelog.txt'), changelogContent);
  writeFileIfChanged(
    path.join(tauriHelp, 'help-data-rust.json.gz'),
    zlib.gzipSync(Buffer.from(rustHelpJson), { level: 9 })
  );
  return rustLicenses.length;
}

const EXCLUDED_TAURI_UI_REL = new Set([
  'cm6',
  'vendor/help-data.json',
  'vendor/help-data.json.gz',
  'vendor/changelog.txt',
]);

function syncTauriFrontendTree(srcDir, dstDir, relPrefix = '') {
  fs.mkdirSync(dstDir, { recursive: true });
  const expectedNames = new Set();
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (EXCLUDED_TAURI_UI_REL.has(rel)) continue;
    const from = path.join(srcDir, entry.name);
    const to = path.join(dstDir, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Refusing symlink in frontend UI assets: ' + from);
    if (entry.isDirectory()) {
      expectedNames.add(entry.name);
      syncTauriFrontendTree(from, to, rel);
    } else if (entry.isFile()) {
      expectedNames.add(entry.name);
      writeFileIfChanged(to, fs.readFileSync(from));
    }
  }
  for (const existing of fs.readdirSync(dstDir, { withFileTypes: true })) {
    if (!expectedNames.has(existing.name)) {
      fs.rmSync(path.join(dstDir, existing.name), { recursive: true, force: true });
    }
  }
}

function runFullBuild() {
  if (rustHelpOnly) {
    const { baseLicenses, addTo } = collectBaseNpmLicenses();
    const changelogContent = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
    const count = writeRustHelpAssets(baseLicenses, addTo, changelogContent);
    console.log(`Refreshed Tauri/Rust offline help assets from populated Cargo cache: ${count} entries.`);
    return;
  }

  fs.rmSync(vendor, { recursive: true, force: true });
  fs.mkdirSync(vendor, { recursive: true });

  // 1. Bundle CodeMirror 6 Live Preview editor into a single CSP-safe offline IIFE.
  esbuild.buildSync({
    entryPoints: [path.join(root, 'src', 'ui', 'cm6', 'index.js')],
    outfile: path.join(vendor, 'cm6-editor.bundle.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome130'],
    minify: true,
    legalComments: 'none',
  });

  // 2. Bundle highlight.js common languages into an on-demand offline browser script + themes.
  const hljsDir = path.join(vendor, 'hljs');
  fs.mkdirSync(hljsDir, { recursive: true });
  esbuild.buildSync({
    stdin: {
      contents: "import hljs from 'highlight.js/lib/common'; window.hljs = hljs;",
      resolveDir: root,
      loader: 'js',
    },
    outfile: path.join(hljsDir, 'highlight.min.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome130'],
    minify: true,
    legalComments: 'none',
  });
  fs.copyFileSync(
    path.join(root, 'node_modules', 'highlight.js', 'styles', 'github.min.css'),
    path.join(hljsDir, 'github.min.css')
  );
  fs.copyFileSync(
    path.join(root, 'node_modules', 'highlight.js', 'styles', 'github-dark.min.css'),
    path.join(hljsDir, 'github-dark.min.css')
  );

  // 3. Copy offline KaTeX (JS + WOFF2-only CSS + 20 WOFF2 fonts).
  const katexSrc = path.join(root, 'node_modules', 'katex', 'dist');
  const katexDst = path.join(vendor, 'katex');
  fs.mkdirSync(path.join(katexDst, 'fonts'), { recursive: true });
  fs.copyFileSync(path.join(katexSrc, 'katex.min.js'), path.join(katexDst, 'katex.min.js'));
  const katexCss = fs
    .readFileSync(path.join(katexSrc, 'katex.min.css'), 'utf8')
    .replace(/,url\(([^)]+\.(?:woff|ttf))\) format\("(?:woff|truetype)"\)/g, '');
  fs.writeFileSync(path.join(katexDst, 'katex.min.css'), katexCss, 'utf8');
  for (const name of fs.readdirSync(path.join(katexSrc, 'fonts'))) {
    if (name.endsWith('.woff2')) {
      fs.copyFileSync(path.join(katexSrc, 'fonts', name), path.join(katexDst, 'fonts', name));
    }
  }

  // 4. Copy offline Mermaid UMD bundle (loaded strictly on demand).
  const mermaidDst = path.join(vendor, 'mermaid');
  fs.mkdirSync(mermaidDst, { recursive: true });
  fs.copyFileSync(
    path.join(root, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js'),
    path.join(mermaidDst, 'mermaid.min.js')
  );

  // 5. Copy DOMPurify & markdown-it.
  fs.copyFileSync(path.join(root, 'node_modules', 'dompurify', 'dist', 'purify.min.js'), path.join(vendor, 'purify.min.js'));
  fs.copyFileSync(path.join(root, 'node_modules', 'markdown-it', 'dist', 'markdown-it.min.js'), path.join(vendor, 'markdown-it.min.js'));
  console.log('Offline CM6 editor, KaTeX, Mermaid, and highlight.js assets prepared.');

  // 6. Generate offline help & license notices from locked upstream files.
  const { baseLicenses, addTo } = collectBaseNpmLicenses();
  const changelogContent = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');

  // 6a. Electron fallback help bundle (preserves Electron + Chromium notices in src/ui/vendor when electron dist is present).
  const electronLicensePath = path.join(root, 'node_modules', 'electron', 'dist', 'LICENSE');
  const chromiumLicensePath = path.join(root, 'node_modules', 'electron', 'dist', 'LICENSES.chromium.html');
  if (
    process.env.MDDOC_SKIP_ELECTRON_HELP !== '1' &&
    isRegularFileNoLink(electronLicensePath) &&
    isRegularFileNoLink(chromiumLicensePath)
  ) {
    const licenses = [...baseLicenses];
    addTo(licenses, 'Electron — MIT', electronLicensePath);
    const { decodeHTML } = require('entities');
    const chromium = fs.readFileSync(chromiumLicensePath, 'utf8');
    let chromiumCount = 0;
    for (const match of chromium.matchAll(/<div class="product">([\s\S]*?)<\/pre>/g)) {
      const name = match[1].match(/<span class="title">([\s\S]*?)<\/span>/)?.[1];
      const body = match[1].match(/<pre[^>]*>([\s\S]*)$/)?.[1];
      if (name && body) {
        licenses.push({
          name: 'Chromium / ' + decodeHTML(name.replace(/<[^>]*>/g, '')),
          text: decodeHTML(body.replace(/<[^>]*>/g, '')),
        });
        chromiumCount++;
      }
    }
    if (!chromiumCount) throw Error('Chromium license extraction produced no entries');
    fs.writeFileSync(path.join(vendor, 'changelog.txt'), changelogContent);
    const helpJson = JSON.stringify({ licenses });
    fs.writeFileSync(path.join(vendor, 'help-data.json'), helpJson);
    fs.writeFileSync(path.join(vendor, 'help-data.json.gz'), zlib.gzipSync(Buffer.from(helpJson), { level: 9 }));
    console.log(`Offline Electron help prepared: ${licenses.length} license/notice entries.`);
  }

  // 7. Prepare slim Tauri 2 frontendDist and Rust-specific offline help assets under src-tauri/gen/ (write-if-changed).
  const tauriFrontend = path.join(root, 'src-tauri', 'gen', 'frontend-dist');
  const uiSrc = path.join(root, 'src', 'ui');
  syncTauriFrontendTree(uiSrc, tauriFrontend);

  const rustCount = writeRustHelpAssets(baseLicenses, addTo, changelogContent);
  console.log(`Offline Tauri/Rust help & slim frontendDist prepared: ${rustCount} license/notice entries.`);
}

module.exports = {
  extractLicensesFromCrateArchive,
  writeFileIfChanged,
  runFullBuild,
};

if (require.main === module) {
  runFullBuild();
}
