'use strict';
// Fixed synthetic fixtures and locked 0.3.13 parser oracle. Never read user files.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const referenceSha256 = '445a262e2a4cdd51f032e8dbf502aee7a7f00b74bee53f02c1c22d82b2c22abb';
function fixtures() {
  const repeat = (s, n) => s.repeat(Math.floor(n / Buffer.byteLength(s)));
  const mixed = 'See www.example.org/path, https://example.net/a and ftp://example.org/p. 中文说明 custom://host/path; end. ';
  return [
    ['tail-http-16KiB', repeat('ordinary prose words ', 16384) + 'http://example.org/path'],
    ['tail-custom-16KiB', repeat('ordinary prose words ', 16384) + 'custom://host/path'],
    ['legal-prefix-second-128KiB', 'a'.repeat(131072) + 'custom://host/path https://example.org/path'],
    ['late-invalid-8KiB', 'a'.repeat(8192) + ' custom://host/path'],
    ['www-remote-colon-64KiB', repeat('www.example.org/path! ', 65536) + ':'],
    ['mixed-chinese-64KiB', repeat(mixed, 65536)],
  ].map(([name, text]) => ({ name, text, bytes: Buffer.byteLength(text), sha256: sha256(text) }));
}
function referenceEngine(root) {
  let source = fs.readFileSync(path.join(root, 'node_modules/vditor/dist/js/lute/lute.min.js'), 'utf8');
  assert.equal(sha256(source), '53b61b051a3dfd9ee5a5010c873233679e139d8e62c49da08b4c2f2c195587cb', 'Pinned upstream Lute changed');
  // Independently reconstruct the released parser, not the candidate patch.
  const replacements = [
    ['c=a.FirstChild;while(true){if(!(!(BI.nil===c))){break;}b.removeWbr(c);c=c.NextSibling;}', 'c=a.FirstChild;if(!(BI.nil===c)){b.removeWbr(c);}'],
    ['c=this;d=b.Tokens;e=d.$length;f=5;', 'c=this;d=b.Tokens;var mddocColon=A.IndexByte(d,58),mddocHasColon=mddocColon>=0,mddocColonFrom=0;e=d.$length;f=5;'],
    ['aq=A.IndexByte($subslice(d,j),58);', 'if(!mddocHasColon){aq=-1;}else{if(j<mddocColonFrom||(mddocColon>=0&&j>mddocColon)){mddocColonFrom=j;mddocColon=A.IndexByte($subslice(d,j),58);if(mddocColon>=0){mddocColon+=j;}}aq=mddocColon<0?-1:mddocColon-j;}'],
    ['}}if(o<p){c.addPreviousText(b,$subslice(d,o,p));', '}}mddocColonFrom=e;if(o<p){c.addPreviousText(b,$subslice(d,o,p));'],
  ];
  for (const [before, after] of replacements) { assert.equal(source.split(before).length, 2); source = source.replace(before, after); }
  assert.equal(sha256(source), referenceSha256, 'Released reference must be byte-for-byte locked');
  const context = { console, setTimeout, clearTimeout, TextEncoder, TextDecoder };
  vm.createContext(context); vm.runInContext(source, context, { timeout: 10000 });
  vm.runInContext('engine = Lute.New()', context, { timeout: 10000 });
  return text => { context.text = text; return vm.runInContext('engine.Md2HTML(text)', context, { timeout: 30000 }); };
}
module.exports = { fixtures, referenceEngine, referenceSha256, sha256 };
