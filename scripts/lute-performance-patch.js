'use strict';
const crypto = require('node:crypto');
// Vditor 4.0.1 bundles Lute. Its adjustVditorDOM loops top-level siblings
// calling removeWbr, although removeWbr already scans all following siblings.
// Run that same cleanup once. Fail closed when the pinned upstream changes.
const expectedSha256 = '53b61b051a3dfd9ee5a5010c873233679e139d8e62c49da08b4c2f2c195587cb';
const before = 'c=a.FirstChild;while(true){if(!(!(BI.nil===c))){break;}b.removeWbr(c);c=c.NextSibling;}';
const after = 'c=a.FirstChild;if(!(BI.nil===c)){b.removeWbr(c);}';
// A result at absolute p, searched from f, is valid for j in [f,p]. An absent
// result is valid for j >= f. Re-search outside that interval, including any
// backward query: correctness does not assume that the parser's j is monotone.
// Plain fallback iterations only read d. URL parsing can mutate its backing
// bytes through slice aliases, although d/offset/length are never rebound here.
// Invalidate before that body (j < e on the next loop); its punctuation trims
// and continue paths therefore cannot reuse a result across possible writes.
// The custom-scheme append just before this point writes the same :// bytes
// already checked by HasPrefix. Do not generalize this to immutable d bytes.
// Keep the old no-colon guard: only www can succeed there; its http:// target
// is built separately and no colon is written back into the source slice.
// This removes repeated plain-text suffix scans, NOT every quadratic URL path.
// URL-body invalidations and complete custom-scheme checks can still repeat.
const autoLinkStart = 'c=this;d=b.Tokens;e=d.$length;f=5;';
const autoLinkGuard = 'c=this;d=b.Tokens;var mddocColon=A.IndexByte(d,58),mddocHasColon=mddocColon>=0,mddocColonFrom=0,mddocAsciiUntil=0,mddocAsciiLast=-1,mddocAsciiFrom=0,mddocAsciiTo=0;e=d.$length;f=5;';
const colonSearch = 'aq=A.IndexByte($subslice(d,j),58);';
const cachedSearch = 'if(!mddocHasColon){aq=-1;}else{if(j<mddocColonFrom||(mddocColon>=0&&j>mddocColon)){mddocColonFrom=j;mddocColon=A.IndexByte($subslice(d,j),58);if(mddocColon>=0){mddocColon+=j;}}aq=mddocColon<0?-1:mddocColon-j;}';
const autoLinkBody = '}}if(o<p){c.addPreviousText(b,$subslice(d,o,p));';
const invalidatedBody = '}}mddocColonFrom=e;mddocAsciiUntil=0;mddocAsciiLast=-1;if(o<p){c.addPreviousText(b,$subslice(d,o,p));';
// Only after aq > 0, sufficient remaining length and the :// prefix, read at
// most 32 current scheme bytes before the expensive suffix predicates. A hint
// skips optional reads, never the original full ASCII/Contains checks. Clamp
// stale/wrapped hints to the current window; only a real invalid byte read in
// this attempt may reject. Failed/empty checks do not advance the hint. Reset
// on backward positions and before every URL body because aliases may write.
// This improves ordinary tail URLs, not every URL-rich or long-scheme path.
const schemePrefix = 'A.HasPrefix($subslice(d,(j+aq>>0)),DE)&&0>A.Index(';
const asciiHint = '(j<mddocAsciiLast&&(mddocAsciiUntil=0),mddocAsciiLast=j,mddocAsciiTo=j+(aq<32?aq:32)>>0,mddocAsciiFrom=mddocAsciiUntil>>0,mddocAsciiFrom=mddocAsciiFrom<j?j:mddocAsciiFrom,mddocAsciiFrom=mddocAsciiFrom>mddocAsciiTo?mddocAsciiTo:mddocAsciiFrom,mddocAsciiFrom===mddocAsciiTo||(F.IsASCIILetterNums($subslice(d,mddocAsciiFrom,mddocAsciiTo))&&(mddocAsciiUntil=mddocAsciiTo,true)))';
const precheckedPrefix = 'A.HasPrefix($subslice(d,(j+aq>>0)),DE)&&'+asciiHint+'&&0>A.Index(';
function patchLute(bytes) {
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== expectedSha256) throw Error('Lute input changed; review the cleanup and autolink patches before building.');
  const source = bytes.toString('utf8');
  if (source.split(before).length !== 2) throw Error('Lute cleanup patch must match exactly once.');
  if ([autoLinkStart, colonSearch, autoLinkBody, schemePrefix].some(needle => source.split(needle).length !== 2)) throw Error('Lute autolink patch must match exactly once.');
  return source.replace(before, after).replace(autoLinkStart, autoLinkGuard).replace(colonSearch, cachedSearch).replace(autoLinkBody, invalidatedBody).replace(schemePrefix, precheckedPrefix);
}
module.exports = { patchLute, expectedSha256 };
