'use strict';
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const MAX_BLOB_BYTES = 50 * 1024 * 1024;
const BLOCKED_TOP_DIRS = new Set(['dist', 'data', 'test-output', 'node_modules']);
const PUBLIC_AUTHOR_NAME = 'MdDoc contributors';
const PUBLIC_AUTHOR_EMAIL = 'pang123hui@users.noreply.github.com';

// Split signatures to prevent self-scanning false positives on pattern definitions.
const PRIVACY_RULES = [
  {
    name: 'RFC1918 private IPv4',
    test: line => /\b(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/.test(line),
  },
  {
    name: 'Windows user home path',
    test: line => new RegExp('[A-Za-z]:\\\\{1,2}' + 'Users\\\\{1,2}(?!Public\\\\)[^\\s"\'`]+', 'i').test(line),
  },
  {
    name: 'GitHub PAT prefix',
    test: line => new RegExp('\\b(?:' + 'ghp' + '_|' + 'github_pat' + '_|' + 'gho' + '_)[A-Za-z0-9_]{8,}\\b').test(line),
  },
  {
    name: 'Private key header',
    test: line => new RegExp('BEGIN (?:RSA |EC |OPENSSH )?' + 'PRIVATE KEY').test(line),
  },
  {
    name: 'Personal or corporate email address',
    test: line => {
      const matches = line.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
      return matches.some(email => {
        const domain = email.split('@')[1].toLowerCase();
        return !(
          domain === 'users.noreply.github.com' ||
          domain === 'example.com' ||
          domain === 'example.org' ||
          domain === 'example.net' ||
          domain.endsWith('.invalid') ||
          domain.endsWith('.example')
        );
      });
    },
  },
];

function parseLsTree(output) {
  const entries = [];
  for (const raw of String(output || '').split('\0')) {
    if (!raw) continue;
    const tab = raw.indexOf('\t');
    if (tab < 0) continue;
    const meta = raw.slice(0, tab).trim().split(/\s+/);
    const filePath = raw.slice(tab + 1);
    const type = meta[1] || 'blob';
    const sizeText = meta[3] || '0';
    const size = sizeText === '-' ? 0 : Number(sizeText);
    entries.push({ mode: meta[0], type, hash: meta[2], size: Number.isFinite(size) ? size : 0, path: filePath });
  }
  return entries;
}

function auditTreeEntries(entries, maxBytes = MAX_BLOB_BYTES) {
  const problems = [];
  for (const entry of entries) {
    const normalized = String(entry.path || '').replace(/\\/g, '/');
    const topDir = normalized.split('/')[0];
    if (BLOCKED_TOP_DIRS.has(topDir)) {
      problems.push(`禁止跟踪目录文件进入公开同步树: ${normalized}`);
    }
    if (entry.type === 'blob' && Number(entry.size) >= maxBytes) {
      problems.push(`文件体积超过限制 (${entry.size} >= ${maxBytes}): ${normalized}`);
    }
  }
  return problems;
}

function auditDiffText(diffText) {
  const problems = [];
  let currentFile = '(unknown)';
  for (const rawLine of String(diffText || '').split(/\r?\n/)) {
    if (rawLine.startsWith('+++ b/')) {
      currentFile = rawLine.slice(6);
      continue;
    }
    if (!rawLine.startsWith('+') || rawLine.startsWith('+++')) continue;
    const added = rawLine.slice(1);
    for (const rule of PRIVACY_RULES) {
      if (rule.test(added)) {
        problems.push(`${currentFile}: 命中敏感/私网特征 [${rule.name}] -> ${added.trim().slice(0, 140)}`);
      }
    }
  }
  return problems;
}

function git(args, root = ROOT, extraEnv = null) {
  const env = extraEnv ? { ...process.env, ...extraEnv } : process.env;
  return execFileSync('git', args, { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function gitBuffer(args, root = ROOT) {
  return execFileSync('git', args, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
}

function runSync({ push = false, allowDirty = false, root = ROOT } = {}) {
  if (push && allowDirty) {
    throw new Error('--push 模式禁止同时使用 --allow-dirty；请先提交或暂存本地修改。');
  }
  const trackedDirty = git(['status', '--porcelain', '--untracked-files=no'], root).trim();
  if (trackedDirty && !allowDirty) {
    throw new Error('工作区存在未提交的已跟踪改动；请先提交后再同步，或使用 --dry-run --allow-dirty 预检。');
  }

  const remoteUrl = git(['remote', 'get-url', 'github'], root).trim();
  if (!/github\.com[:/]/i.test(remoteUrl)) {
    throw new Error(`远端 github URL 异常: ${remoteUrl}`);
  }

  git(['fetch', 'github', 'main'], root);

  const headTree = git(['rev-parse', 'HEAD^{tree}'], root).trim();
  const githubHead = git(['rev-parse', 'github/main'], root).trim();
  const githubTree = git(['rev-parse', 'github/main^{tree}'], root).trim();
  if (headTree === githubTree) {
    return { status: 'up-to-date', githubHead, headTree };
  }

  const treeRaw = gitBuffer(['ls-tree', '-r', '-l', '-z', 'HEAD'], root).toString('utf8');
  const treeProblems = auditTreeEntries(parseLsTree(treeRaw));
  if (treeProblems.length) {
    throw new Error('树审计未通过：\n- ' + treeProblems.join('\n- '));
  }

  const diffText = git(['diff', '--no-color', 'github/main', 'HEAD'], root);
  const diffProblems = auditDiffText(diffText);
  if (diffProblems.length) {
    throw new Error('差异隐私扫描未通过：\n- ' + diffProblems.join('\n- '));
  }

  const headSubject = git(['log', '-1', '--format=%s', 'HEAD'], root).trim() || 'Sync public snapshot';
  if (!push) {
    return { status: 'dry-run-ok', githubHead, headTree, message: headSubject, diffBytes: Buffer.byteLength(diffText) };
  }

  // Always stamp public GitHub commits with noreply identity, never local corporate Git config.
  const publicIdentityEnv = {
    GIT_AUTHOR_NAME: PUBLIC_AUTHOR_NAME,
    GIT_AUTHOR_EMAIL: PUBLIC_AUTHOR_EMAIL,
    GIT_COMMITTER_NAME: PUBLIC_AUTHOR_NAME,
    GIT_COMMITTER_EMAIL: PUBLIC_AUTHOR_EMAIL,
  };
  const commitSha = git(['commit-tree', headTree, '-p', githubHead, '-m', headSubject], root, publicIdentityEnv).trim();
  git(['push', 'github', `${commitSha}:refs/heads/main`], root);
  const remoteLine = git(['ls-remote', 'github', 'refs/heads/main'], root).trim();
  if (!remoteLine.startsWith(commitSha)) {
    throw new Error(`远端验证失败：期望 ${commitSha}，实际为 ${remoteLine}`);
  }
  return { status: 'pushed', commitSha, previousHead: githubHead, headTree };
}

function main(argv = process.argv.slice(2)) {
  const push = argv.includes('--push');
  const allowDirty = argv.includes('--allow-dirty');
  const result = runSync({ push, allowDirty });
  if (result.status === 'up-to-date') {
    console.log(`GitHub github/main 已与当前 HEAD 树一致 (${result.githubHead})，无需同步。`);
    return;
  }
  if (result.status === 'dry-run-ok') {
    console.log(`GitHub 同步预检通过 (dry-run，未推送)：基线 ${result.githubHead} -> 新提交树 ${result.headTree}（差异 ${result.diffBytes} 字节），日志 "${result.message}"。`);
    return;
  }
  console.log(`GitHub 同步完成并已验证：${result.previousHead} -> ${result.commitSha}。`);
}

module.exports = {
  MAX_BLOB_BYTES,
  BLOCKED_TOP_DIRS,
  PUBLIC_AUTHOR_NAME,
  PUBLIC_AUTHOR_EMAIL,
  parseLsTree,
  auditTreeEntries,
  auditDiffText,
  runSync,
  main,
};

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
