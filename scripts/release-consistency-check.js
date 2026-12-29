'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const ROOT = path.resolve(__dirname, '..');

function read(root, name) {
  try {
    return fs.readFileSync(path.join(root, name), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripCodeSections(content) {
  return content
    .replace(/^(```+|~~~+)[^\r\n]*\r?\n[\s\S]*?^\1[ \t]*\r?$/gm, '')
    .replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1/g, '');
}

function extractLinkTarget(rawInside) {
  let s = rawInside.trim();
  if (!s) return '';
  if (s.startsWith('<')) {
    const end = s.indexOf('>');
    if (end !== -1) s = s.slice(1, end).trim();
  } else {
    s = s.replace(/\s+(?:"[^"]*"|'[^']*'|\([^)]*\))\s*$/, '').trim();
  }
  return s;
}

function checkReadmeLinks(root, relPath, content, problems) {
  const absRoot = path.resolve(root);
  const docDir = path.dirname(path.join(absRoot, relPath));
  const stripped = stripCodeSections(content);
  for (const match of stripped.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const raw = extractLinkTarget(match[1]);
    if (!raw || /^(?:https?:|mailto:|#)/i.test(raw)) continue;
    const cleanHref = raw.split('#')[0].split('?')[0];
    if (!cleanHref) continue;
    let decoded;
    try { decoded = decodeURIComponent(cleanHref); } catch { decoded = cleanHref; }
    const target = path.resolve(docDir, decoded);
    const relFromRoot = path.relative(absRoot, target);
    if (relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot)) {
      problems.push(`${relPath} 存在越界资源链接：${raw}`);
      continue;
    }
    if (!fs.existsSync(target)) {
      problems.push(`${relPath} 存在断链或缺失资源：${raw}`);
    }
  }
}

function checkReadmeDoc(root, relPath, version, problems) {
  const content = read(root, relPath);
  if (content === null) {
    problems.push(`缺少 ${relPath}。`);
    return;
  }
  const firstLine = content.split(/\r?\n/).find(line => line.trim()) || '';
  if (firstLine.trim() !== '# MdDoc ' + version) {
    problems.push(`${relPath} 首行应为 "# MdDoc ${version}"，实际为 "${firstLine.trim()}"。`);
  }
  const zipName = 'MdDoc-' + version + '-Windows-x64.zip';
  if (!content.includes(zipName)) {
    problems.push(`${relPath} 未引用当前安装包 ${zipName}。`);
  }
  checkReadmeLinks(root, relPath, content, problems);
}

function checkTauriVersionFiles(root, version, problems) {
  const tauriDir = path.join(root, 'src-tauri');
  const cargoTomlPath = path.join(tauriDir, 'Cargo.toml');
  const tauriConfPath = path.join(tauriDir, 'tauri.conf.json');
  const hasTauri = fs.existsSync(tauriDir) || fs.existsSync(cargoTomlPath) || fs.existsSync(tauriConfPath);
  if (!hasTauri) return;

  const cargoToml = read(root, path.posix.join('src-tauri', 'Cargo.toml'));
  if (cargoToml === null) {
    problems.push('缺少 src-tauri/Cargo.toml。');
  } else {
    const pkgSection = cargoToml.match(/\[package\]([\s\S]*?)(?:\r?\n\[|$)/)?.[1] || '';
    const cargoVer = pkgSection.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1] || '';
    if (cargoVer !== version) {
      problems.push(`src-tauri/Cargo.toml 版本应为 "${version}"，实际为 "${cargoVer || '(未找到)'}"。`);
    }
  }

  const tauriConfRaw = read(root, path.posix.join('src-tauri', 'tauri.conf.json'));
  if (tauriConfRaw === null) {
    problems.push('缺少 src-tauri/tauri.conf.json。');
  } else {
    try {
      const conf = JSON.parse(tauriConfRaw);
      if (String(conf.version || '') !== version) {
        problems.push(`src-tauri/tauri.conf.json 版本应为 "${version}"，实际为 "${conf.version || '(空)'}"。`);
      }
    } catch (err) {
      problems.push('无法解析 src-tauri/tauri.conf.json：' + err.message);
    }
  }

  const cargoLock = read(root, path.posix.join('src-tauri', 'Cargo.lock'));
  if (cargoLock !== null) {
    const mddocBlock = cargoLock
      .split(/\r?\n\[\[package\]\]\r?\n/)
      .slice(1)
      .find(b => /^name\s*=\s*"mddoc"\s*$/m.test(b));
    const lockVer = mddocBlock?.match(/^version\s*=\s*"([^"]+)"/m)?.[1] || '';
    if (lockVer !== version) {
      problems.push(`src-tauri/Cargo.lock 中 mddoc 版本应为 "${version}"，实际为 "${lockVer || '(未找到)'}"。`);
    }
  }
}

function checkPackageLockVersion(root, version, problems) {
  const lockRaw = read(root, 'package-lock.json');
  if (lockRaw === null) return;
  try {
    const lock = JSON.parse(lockRaw);
    if (String(lock.version || '') !== version) {
      problems.push(`package-lock.json 顶层版本应为 "${version}"，实际为 "${lock.version || '(空)'}"。`);
    }
    const rootPkgVer = lock.packages && lock.packages[''] ? String(lock.packages[''].version || '') : '';
    if (rootPkgVer !== version) {
      problems.push(`package-lock.json packages[""] 版本应为 "${version}"，实际为 "${rootPkgVer || '(空)'}"。`);
    }
  } catch (err) {
    problems.push('无法解析 package-lock.json：' + err.message);
  }
}

function checkReleaseDocs(root = ROOT) {
  const problems = [];
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch (error) {
    return ['无法读取 package.json：' + error.message];
  }
  const version = String(pkg.version || '');
  if (!SEMVER.test(version)) {
    problems.push('package.json 的 version 不是有效版本号：' + (version || '(空)'));
  }
  if (version) {
    checkPackageLockVersion(root, version, problems);
    checkTauriVersionFiles(root, version, problems);
    checkReadmeDoc(root, 'README.md', version, problems);
    const i18nDir = path.join(root, 'docs', 'i18n');
    if (fs.existsSync(i18nDir)) {
      const entries = fs.readdirSync(i18nDir)
        .filter(name => /^README\.[^.]+\.md$/i.test(name))
        .sort();
      for (const name of entries) {
        checkReadmeDoc(root, path.posix.join('docs', 'i18n', name), version, problems);
      }
    }
    const changelog = read(root, 'CHANGELOG.md');
    if (changelog === null) {
      problems.push('缺少 CHANGELOG.md。');
    } else {
      const heading = new RegExp('^##\\s+' + escapeRegExp(version) + '\\s*·', 'm');
      if (!heading.test(changelog)) {
        problems.push('CHANGELOG.md 缺少 "## ' + version + ' · " 版本标题。');
      }
    }
  }
  return problems;
}

function main() {
  const problems = checkReleaseDocs(ROOT);
  if (!problems.length) {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    console.log('发布文档一致性检查通过：' + pkg.version);
    return;
  }
  console.error('发布文档一致性检查失败：');
  for (const problem of problems) console.error('- ' + problem);
  process.exitCode = 1;
}

module.exports = { checkReleaseDocs };

if (require.main === module) main();
