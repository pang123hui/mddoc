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
    const readme = read(root, 'README.md');
    if (readme === null) {
      problems.push('缺少 README.md。');
    } else {
      const firstLine = readme.split(/\r?\n/).find(line => line.trim()) || '';
      if (firstLine.trim() !== '# MdDoc ' + version) {
        problems.push('README.md 首行应为 "# MdDoc ' + version + '"，实际为 "' + firstLine.trim() + '"。');
      }
      const zipName = 'MdDoc-' + version + '-Windows-x64.zip';
      if (!readme.includes(zipName)) {
        problems.push('README.md 未引用当前安装包 ' + zipName + '。');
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
