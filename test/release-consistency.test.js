'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkReleaseDocs } = require('../scripts/release-consistency-check');

function fixture(t, version = '1.2.3') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version }));
  fs.writeFileSync(path.join(root, 'README.md'), '# MdDoc ' + version + '\n\n安装包 `MdDoc-' + version + '-Windows-x64.zip`。\n');
  fs.mkdirSync(path.join(root, 'docs', 'i18n'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'i18n', 'README.en.md'), '# MdDoc ' + version + '\n\nExtract `MdDoc-' + version + '-Windows-x64.zip`.\n');
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '# MdDoc 升级记录\n\n## ' + version + ' · 2026-01-01（记录日期）\n\n- 修复：示例。\n');
  return root;
}

test('release docs match the package version', t => {
  assert.deepEqual(checkReleaseDocs(fixture(t)), []);
  assert.deepEqual(checkReleaseDocs(path.resolve(__dirname, '..')), []);
});

test('a stale README title is rejected', t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'README.md'), '# MdDoc 1.2.2\n\n安装包 `MdDoc-1.2.3-Windows-x64.zip`。\n');
  assert.match(checkReleaseDocs(root).join('\n'), /README\.md 首行/);
});

test('a stale ZIP name is rejected', t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'README.md'), '# MdDoc 1.2.3\n\n安装包 `MdDoc-1.2.2-Windows-x64.zip`。\n');
  assert.match(checkReleaseDocs(root).join('\n'), /未引用当前安装包/);
});

test('a missing CHANGELOG version heading is rejected', t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '# MdDoc 升级记录\n\n## 1.2.2 · 2026-01-01（记录日期）\n');
  assert.match(checkReleaseDocs(root).join('\n'), /CHANGELOG\.md 缺少/);
});

test('an invalid package version is rejected', t => {
  const root = fixture(t, '1.2');
  assert.match(checkReleaseDocs(root).join('\n'), /不是有效版本号/);
});

test('stale i18n README title or ZIP name is rejected', t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'docs', 'i18n', 'README.en.md'), '# MdDoc 1.2.2\n\nExtract `MdDoc-1.2.3-Windows-x64.zip`.\n');
  assert.match(checkReleaseDocs(root).join('\n'), /docs\/i18n\/README\.en\.md 首行/);

  fs.writeFileSync(path.join(root, 'docs', 'i18n', 'README.en.md'), '# MdDoc 1.2.3\n\nExtract `MdDoc-1.2.2-Windows-x64.zip`.\n');
  assert.match(checkReleaseDocs(root).join('\n'), /docs\/i18n\/README\.en\.md 未引用当前安装包/);
});

test('broken relative links or missing screenshot assets in README are rejected', t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'README.md'), '# MdDoc 1.2.3\n\n安装包 `MdDoc-1.2.3-Windows-x64.zip`。\n\n![Shot](docs/assets/missing.png)\n');
  assert.match(checkReleaseDocs(root).join('\n'), /README\.md 存在断链或缺失资源：docs\/assets\/missing\.png/);

  const root2 = fixture(t);
  fs.writeFileSync(path.join(root2, 'docs', 'i18n', 'README.en.md'), '# MdDoc 1.2.3\n\nExtract `MdDoc-1.2.3-Windows-x64.zip`.\n\n[Missing](../missing.md)\n');
  assert.match(checkReleaseDocs(root2).join('\n'), /docs\/i18n\/README\.en\.md 存在断链或缺失资源：\.\.\/missing\.md/);
});

test('CRLF fenced blocks and inline code links are ignored, titled links resolve, and outside-root links fail', t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'README.md'), [
    '# MdDoc 1.2.3',
    '',
    '安装包 `MdDoc-1.2.3-Windows-x64.zip`。',
    '',
    'Inline example `[fake](missing.md)` should be ignored.',
    '',
    '```markdown',
    '![Example](docs/assets/example-only.png)',
    '```',
    '',
    '[ValidWithTitle](CHANGELOG.md "Changelog")',
    '',
  ].join('\r\n'));
  assert.deepEqual(checkReleaseDocs(root), []);

  const rootOutside = fixture(t);
  fs.writeFileSync(path.join(rootOutside, 'README.md'), '# MdDoc 1.2.3\n\n安装包 `MdDoc-1.2.3-Windows-x64.zip`。\n\n[Outside](../outside.md)\n');
  assert.match(checkReleaseDocs(rootOutside).join('\n'), /README\.md 存在越界资源链接：\.\.\/outside\.md/);
});

test('stale Cargo.toml, Cargo.lock, tauri.conf.json, or package-lock.json version is rejected', t => {
  const root = fixture(t, '1.2.3');
  fs.mkdirSync(path.join(root, 'src-tauri'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src-tauri', 'Cargo.toml'), '[package]\nname = "mddoc"\nversion = "1.2.2"\n');
  fs.writeFileSync(path.join(root, 'src-tauri', 'Cargo.lock'), 'version = 3\n\n[[package]]\nname = "mddoc"\nversion = "1.2.2"\n');
  fs.writeFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), JSON.stringify({ version: '1.2.2' }));
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ version: '1.2.3' }));

  const errs = checkReleaseDocs(root).join('\n');
  assert.match(errs, /src-tauri\/Cargo\.toml 版本应为 "1\.2\.3"/);
  assert.match(errs, /src-tauri\/Cargo\.lock 中 mddoc 版本应为 "1\.2\.3"/);
  assert.match(errs, /src-tauri\/tauri\.conf\.json 版本应为 "1\.2\.3"/);
  assert.match(errs, /package-lock\.json packages\[""\] 版本应为 "1\.2\.3"/);

  fs.writeFileSync(path.join(root, 'src-tauri', 'Cargo.toml'), '[package]\nname = "mddoc"\nversion = "1.2.3"\n\n[dependencies]\ntauri = { version = "2" }\n');
  fs.writeFileSync(path.join(root, 'src-tauri', 'Cargo.lock'), 'version = 3\n\n[[package]]\nname = "mddoc"\nversion = "1.2.3"\n');
  fs.writeFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), JSON.stringify({ version: '1.2.3' }));
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ version: '1.2.3', packages: { '': { version: '1.2.3' } } }));
  assert.deepEqual(checkReleaseDocs(root), []);
});
