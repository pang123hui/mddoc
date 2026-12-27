'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLsTree, auditTreeEntries, auditDiffText, MAX_BLOB_BYTES, PUBLIC_AUTHOR_EMAIL } = require('../scripts/sync-github');

test('parseLsTree parses NUL-delimited git ls-tree output accurately', () => {
  const raw = '100644 blob abc123    1234\tsrc/main.js\x00100644 blob def456       -\tdocs/note.md\x00';
  const entries = parseLsTree(raw);
  assert.deepEqual(entries, [
    { mode: '100644', type: 'blob', hash: 'abc123', size: 1234, path: 'src/main.js' },
    { mode: '100644', type: 'blob', hash: 'def456', size: 0, path: 'docs/note.md' },
  ]);
});

test('auditTreeEntries rejects blocked top directories and oversized blobs', () => {
  assert.deepEqual(auditTreeEntries([{ type: 'blob', size: 1024, path: 'src/main.js' }]), []);
  const badDir = auditTreeEntries([
    { type: 'blob', size: 12, path: 'dist/win-unpacked/MdDoc.exe' },
    { type: 'blob', size: 12, path: 'data/preferences.json' },
  ]);
  assert.equal(badDir.length, 2);
  assert.match(badDir[0], /dist\/win-unpacked\/MdDoc\.exe/);
  assert.match(badDir[1], /data\/preferences\.json/);

  const badSize = auditTreeEntries([{ type: 'blob', size: MAX_BLOB_BYTES, path: 'assets/big.bin' }]);
  assert.equal(badSize.length, 1);
  assert.match(badSize[0], /文件体积超过限制/);
});

test('auditDiffText flags private IPs, Windows user paths, tokens and private keys only on added lines', () => {
  const cleanDiff = [
    '+++ b/src/app.js',
    '+const ok = "https://github.com/pang123hui/mddoc";',
    '-const old = "C:\\\\' + 'Users\\\\alice\\\\secret.txt";',
  ].join('\n');
  assert.deepEqual(auditDiffText(cleanDiff), []);

  const privateIp = ['+++ b/config.js', '+const url = "http://' + '192.168.' + '1.50/repo";'].join('\n');
  assert.match(auditDiffText(privateIp).join('\n'), /RFC1918/);

  const userPath = ['+++ b/test.js', '+const p = "C:\\\\' + 'Users\\\\' + 'demo\\\\docs\\\\a.md";'].join('\n');
  assert.match(auditDiffText(userPath).join('\n'), /Windows user home path/);

  const singleSlashUserPath = ['+++ b/note.md', '+path: C:\\' + 'Users\\' + 'demo\\docs\\a.md'].join('\n');
  assert.match(auditDiffText(singleSlashUserPath).join('\n'), /Windows user home path/);

  const token = ['+++ b/secret.txt', '+const t = "' + 'ghp_' + '1234567890abcdef";'].join('\n');
  assert.match(auditDiffText(token).join('\n'), /GitHub PAT prefix/);

  const privKey = ['+++ b/key.pem', '+-----' + 'BEGIN OPENSSH ' + 'PRIVATE KEY' + '-----'].join('\n');
  assert.match(auditDiffText(privKey).join('\n'), /Private key header/);

  const corpEmail = ['+++ b/docs/note.md', '+contact: dev.user' + '@' + 'corp-internal.com'].join('\n');
  assert.match(auditDiffText(corpEmail).join('\n'), /Personal or corporate email address/);

  const safeEmail = ['+++ b/docs/note.md', '+author: ' + PUBLIC_AUTHOR_EMAIL + ' / test@example.invalid'].join('\n');
  assert.deepEqual(auditDiffText(safeEmail), []);
  assert.match(PUBLIC_AUTHOR_EMAIL, /@users\.noreply\.github\.com$/);
});
