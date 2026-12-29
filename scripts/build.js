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
  for (const block of raw.split(/\r?\n\[\[package\]\]\r?\n/).slice(1)) {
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

function locateCargoRegistryRoots() {
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const cargoHome = process.env.CARGO_HOME || (home ? path.join(home, '.cargo') : '');
  const srcRoot = cargoHome ? path.join(cargoHome, 'registry', 'src') : '';
  if (!srcRoot || !fs.existsSync(srcRoot)) return [];
  return fs
    .readdirSync(srcRoot, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.isSymbolicLink())
    .map(e => path.join(srcRoot, e.name));
}

function collectRustCrateLicenses(cargoLockPath, addTo) {
  const crates = parseCargoLockPackages(cargoLockPath);
  const regRoots = locateCargoRegistryRoots();
  const entries = [];
  for (const { name, version } of crates) {
    let crateDir = null;
    for (const reg of regRoots) {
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
    } else {
      entries.push({
        name: `Rust crate: ${name} ${version} — Cargo.lock metadata`,
        text: `${name} ${version} (locked in src-tauri/Cargo.lock)\nUpstream license terms apply as declared in crates.io metadata.`,
      });
    }
  }
  return entries;
}

function writeRustHelpAssets(baseLicenses, addTo, changelogContent) {
  const tauriHelp = path.join(root, 'src-tauri', 'gen', 'help');
  fs.rmSync(tauriHelp, { recursive: true, force: true });
  fs.mkdirSync(tauriHelp, { recursive: true });
  const rustLicenses = [
    ...baseLicenses,
    ...collectRustCrateLicenses(path.join(root, 'src-tauri', 'Cargo.lock'), addTo),
  ];
  const rustHelpJson = JSON.stringify({ licenses: rustLicenses });
  fs.writeFileSync(path.join(tauriHelp, 'changelog.txt'), changelogContent, 'utf8');
  fs.writeFileSync(
    path.join(tauriHelp, 'help-data-rust.json.gz'),
    zlib.gzipSync(Buffer.from(rustHelpJson), { level: 9 })
  );
  return rustLicenses.length;
}

if (rustHelpOnly) {
  const { baseLicenses, addTo } = collectBaseNpmLicenses();
  const changelogContent = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const count = writeRustHelpAssets(baseLicenses, addTo, changelogContent);
  console.log(`Refreshed Tauri/Rust offline help assets from populated Cargo cache: ${count} entries.`);
  process.exit(0);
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

// 6a. Electron fallback help bundle (preserves Electron + Chromium notices in src/ui/vendor).
const licenses = [...baseLicenses];
addTo(licenses, 'Electron — MIT', path.join(root, 'node_modules', 'electron', 'dist', 'LICENSE'));
const { decodeHTML } = require('entities');
const chromium = fs.readFileSync(path.join(root, 'node_modules', 'electron', 'dist', 'LICENSES.chromium.html'), 'utf8');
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
const changelogContent = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
fs.writeFileSync(path.join(vendor, 'changelog.txt'), changelogContent);
const helpJson = JSON.stringify({ licenses });
fs.writeFileSync(path.join(vendor, 'help-data.json'), helpJson);
fs.writeFileSync(path.join(vendor, 'help-data.json.gz'), zlib.gzipSync(Buffer.from(helpJson), { level: 9 }));
console.log(`Offline Electron help prepared: ${licenses.length} license/notice entries.`);

// 7. Prepare slim Tauri 2 frontendDist and Rust-specific offline help assets under src-tauri/gen/.
const tauriFrontend = path.join(root, 'src-tauri', 'gen', 'frontend-dist');
fs.rmSync(tauriFrontend, { recursive: true, force: true });
fs.mkdirSync(tauriFrontend, { recursive: true });

const uiSrc = path.join(root, 'src', 'ui');
const EXCLUDED_TAURI_UI_REL = new Set([
  'cm6',
  'vendor/help-data.json',
  'vendor/help-data.json.gz',
  'vendor/changelog.txt',
]);
function copyTauriFrontendTree(srcDir, dstDir, relPrefix = '') {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (EXCLUDED_TAURI_UI_REL.has(rel)) continue;
    const from = path.join(srcDir, entry.name);
    const to = path.join(dstDir, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Refusing symlink in frontend UI assets: ' + from);
    if (entry.isDirectory()) {
      copyTauriFrontendTree(from, to, rel);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
    }
  }
}
copyTauriFrontendTree(uiSrc, tauriFrontend);

const rustCount = writeRustHelpAssets(baseLicenses, addTo, changelogContent);
console.log(`Offline Tauri/Rust help & slim frontendDist prepared: ${rustCount} license/notice entries.`);
