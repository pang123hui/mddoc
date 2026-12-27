'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const vendor = path.join(root, 'src', 'ui', 'vendor');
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
const licenses = [];
const add = (name, file) => licenses.push({ name, text: fs.readFileSync(file, 'utf8') });
add('MdDoc — MIT', path.join(root, 'LICENSE'));
add('Third-party notices', path.join(root, 'THIRD-PARTY-NOTICES.txt'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
for (const [relative, meta] of Object.entries(lock.packages || {})) {
  if (!relative || meta.dev) continue;
  const folder = path.join(root, relative);
  const packageFile = path.join(folder, 'package.json');
  if (!fs.existsSync(packageFile)) continue;
  const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
  const names = fs
    .readdirSync(folder)
    .filter(name => /^(licen[cs]e|copying|notice|copyright)([.-]|$)/i.test(name) && fs.statSync(path.join(folder, name)).isFile())
    .sort();
  if (names.length) {
    for (const name of names) add(`${pkg.name} ${pkg.version} — ${name}`, path.join(folder, name));
  } else {
    const readme = fs.readdirSync(folder).find(name => /^readme(?:\.|$)/i.test(name) && fs.statSync(path.join(folder, name)).isFile());
    if (readme) add(`${pkg.name} ${pkg.version} — ${readme} (upstream documentation)`, path.join(folder, readme));
    licenses.push({
      name: `${pkg.name} ${pkg.version} — package metadata`,
      text: `${pkg.name} ${pkg.version}\nDeclared license: ${typeof pkg.license === 'string' ? pkg.license : 'Not specified'}\n\nThis installed package does not include a root-level license text. This entry reports package metadata only; it does not replace upstream license terms.`,
    });
  }
}
add('Electron — MIT', path.join(root, 'node_modules', 'electron', 'dist', 'LICENSE'));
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
fs.writeFileSync(path.join(vendor, 'changelog.txt'), fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'));
const helpJson = JSON.stringify({ licenses });
fs.writeFileSync(path.join(vendor, 'help-data.json'), helpJson);
fs.writeFileSync(path.join(vendor, 'help-data.json.gz'), zlib.gzipSync(Buffer.from(helpJson), { level: 9 }));
console.log(`Offline help prepared: ${licenses.length} license/notice entries.`);
