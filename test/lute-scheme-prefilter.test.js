'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { patchLute } = require('../scripts/lute-performance-patch');
const original = fs.readFileSync(path.join(__dirname, '../node_modules/vditor/dist/js/lute/lute.min.js'));
const patched = patchLute(original);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
function replaceOnce(code, before, after) {
  assert.equal(code.split(before).length, 2, before);
  return code.replace(before, after);
}
function parser(code) {
  const start = code.indexOf('.prototype.parseGFMAutoLink0=function');
  const end = code.indexOf('.prototype.isValidDomain=', start);
  assert(start >= 0 && end > start);
  return code.slice(start, end);
}
const body = parser(patched);
const hintStart = body.indexOf('&&(j<mddocAsciiLast&&') + 2;
const hintEnd = body.indexOf('&&0>A.Index(', hintStart);
assert(hintStart > 2 && hintEnd > hintStart);
const hint = body.slice(hintStart, hintEnd);
const optionalASCII = 'F.IsASCIILetterNums($subslice(d,mddocAsciiFrom,mddocAsciiTo))';
const fullASCII = 'if(!F.IsASCIILetterNums($subslice(d,j,(j+aq>>0)))){p=p+(1)>>0;j=j+(1)>>0;continue;}';
const reset = 'mddocColonFrom=e;mddocAsciiUntil=0;mddocAsciiLast=-1;';
for (const text of [hint, optionalASCII, fullASCII, reset]) assert.equal(body.split(text).length, 2);
function engine(code) {
  const context = { console, setTimeout, clearTimeout, TextEncoder, TextDecoder };
  vm.createContext(context);
  vm.runInContext(code, context, { timeout: 5000 });
  vm.runInContext('engine=Lute.New()', context, { timeout: 5000 });
  return {
    context,
    render(text, method = 'Md2HTML') {
      context.text = text;
      return vm.runInContext('engine.' + method + '(text)', context, { timeout: 5000 });
    },
  };
}

test('production generator is byte-identical to the independently approved candidate', () => {
  assert.equal(sha(patched), 'c1c28db4ca90af637e20f3a06323a8aeb1f2f3825bd60a9cebf69c51f81d95db');
  assert.throws(() => patchLute(Buffer.from(patched)), /input changed/);
});

// Keep the entire generated scheme if/else branch, including fallback return
// and continue. The helpers and slice/append implementation below are captured
// from initialized GopherJS, not approximated in the test.
function schemeBranch(code) {
  const source = parser(code), start = source.indexOf('if(0<aq');
  const marker = code === patched ? '}}mddocColonFrom=e;' : '}}if(o<p)';
  const end = source.indexOf(marker, start);
  assert(start >= 0 && end > start);
  return source.slice(start, end + 1);
}
let counted = patched;
const asciiStart = counted.indexOf('L=function AX(');
const asciiEnd = counted.indexOf(';$pkg.IsASCIILetterNums=L;', asciiStart) + ';$pkg.IsASCIILetterNums=L;'.length;
assert(asciiStart >= 0 && asciiEnd > asciiStart);
const asciiHelper = counted.slice(asciiStart, asciiEnd);
counted = counted.slice(0, asciiStart) + replaceOnce(asciiHelper,
  'b.$array[b.$offset+c]', 'globalThis.asciiRead(b.$array,b.$offset+c)') + counted.slice(asciiEnd);
counted = replaceOnce(counted, 'c=this;d=b.Tokens;var mddocColon=',
  'c=this;d=b.Tokens;globalThis.capture={A,F,DE,DB,DC,DD,DK,$subslice,$appendSlice};var mddocColon=');
const runtime = engine(counted), ctx = runtime.context;
let activeReads = null;
ctx.asciiRead = (array, index) => {
  if (activeReads) activeReads.push(index);
  return array[index];
};
runtime.render('abcdefgh://host');
const real = ctx.capture;
const before = vm.runInContext('(function(state){with(state){for(var once=0;once<1;once++){' + schemeBranch(original.toString('utf8')) + '}}})', ctx);
const after = vm.runInContext('(function(state){with(state){for(var once=0;once<1;once++){' + replaceOnce(schemeBranch(patched), optionalASCII, 'preF($subslice(d,mddocAsciiFrom,mddocAsciiTo))') + '}}})', ctx);
const runHint = vm.runInContext('(function(state){with(state){return ' + replaceOnce(hint, optionalASCII, 'preF($subslice(d,mddocAsciiFrom,mddocAsciiTo))') + ';}})', ctx);
function state(prefix, suffix = 'h', offset = 0, until = 0, last = -1) {
  const data = Buffer.concat([Buffer.alloc(offset, 88), Buffer.from('PAD'), prefix, Buffer.from('://' + suffix)]);
  const d = real.$subslice(new real.DK(new Uint8Array(data)), offset);
  const calls = [];
  return {
    ...real,
    preF(slice) {
      const reads = [];
      activeReads = reads;
      let answer;
      try { answer = real.F.IsASCIILetterNums(slice); } finally { activeReads = null; }
      calls.push({ from: slice.$offset - d.$offset, to: slice.$offset - d.$offset + slice.$length, answer, reads });
      return answer;
    },
    d, e: d.$length, f: 5, j: 3, aq: prefix.length, p: 3, o: 0, s: false, r: true,
    b: { Unlink() { throw Error('unexpected unlink'); } },
    c: { addPreviousText() { throw Error('unexpected append text'); } },
    t: null, mddocAsciiUntil: until, mddocAsciiLast: last,
    mddocAsciiFrom: 0, mddocAsciiTo: 0, calls,
  };
}
const sliceBytes = slice => slice && Array.from(slice.$array.slice(slice.$offset, slice.$offset + slice.$length));
function sameState(a, b) {
  assert.equal(b.j, a.j); assert.equal(b.p, a.p); assert.equal(b.r, a.r);
  assert.deepEqual(sliceBytes(b.t), sliceBytes(a.t));
  assert.deepEqual(Array.from(b.d.$array), Array.from(a.d.$array));
}

test('whole production scheme branch matches upstream state with stale hints and real helpers', () => {
  let cases = 0, rejected = 0, accepted = 0, empty = 0;
  const hints = [0, -1, -2147483648, 2147483647, 4294967300, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER, 3, 4, 34, 35, 36, 10000, 3.75];
  for (const n of [1, 2, 31, 32, 33, 65]) {
    const positions = [...new Set([0, Math.min(30, n - 1), Math.min(31, n - 1), Math.min(32, n - 1), n - 1])];
    const prefixes = [Buffer.alloc(n, 97)];
    for (const position of positions) for (const bad of [0, 32, 43, 128, 255]) {
      const prefix = Buffer.alloc(n, 97); prefix[position] = bad; prefixes.push(prefix);
    }
    for (const prefix of prefixes) for (const suffix of ['h', 'host http://x']) for (const offset of [0, 7]) for (const until of hints) for (const last of [-1, 3, 10]) {
      const a = state(prefix, suffix, offset, until, last), b = state(prefix, suffix, offset, until, last);
      before(a); after(b); sameState(a, b); assert(b.calls.length <= 1);
      if (b.calls.length) {
        const call = b.calls[0];
        assert(3 <= call.from && call.from < call.to && call.to <= 3 + n && call.to - call.from <= 32);
        assert(call.reads.length > 0 && call.reads.length <= 32);
        assert(call.reads.every(index => index >= b.d.$offset + call.from && index < b.d.$offset + call.to));
        if (!call.answer) { rejected++; assert(Object.is(b.mddocAsciiUntil, last > 3 ? 0 : until)); }
        else assert.equal(b.mddocAsciiUntil, b.mddocAsciiTo);
      } else { empty++; assert(Object.is(b.mddocAsciiUntil, last > 3 ? 0 : until)); }
      if (a.t) accepted++;
      cases++;
    }
  }
  assert.equal(cases, 17472); assert.equal(rejected, 10280); assert.equal(accepted, 576); assert(empty > 0);
  // aq=1 plus ://h is the minimum remaining R=5. Both failure paths must
  // increment p/j and continue, never take the fallback R<5 return branch.
  const a = state(Buffer.from('+')), b = state(Buffer.from('+'));
  assert.equal(b.e - b.j, 5); before(a); after(b); sameState(a, b);
  assert.equal(b.j, 4); assert.equal(b.p, 4);
});

test('hint only controls optional reads and preserves alias-mutation validation', () => {
  const x = state(Buffer.alloc(40, 97), 'h', 7);
  assert.equal(runHint(x), true); assert.equal(x.mddocAsciiUntil, 35);
  x.d.$array[x.d.$offset + 13] = 43;
  const count = x.calls.length;
  assert.equal(runHint(x), true); assert.equal(x.calls.length, count, 'empty window performs no reads');
  after(x); assert.equal(x.t, null); assert.equal(x.j, 4); assert.equal(x.p, 4);
  x.j = 8; x.aq = 35; x.mddocAsciiLast = 13; x.mddocAsciiUntil = 35;
  assert.equal(runHint(x), false); assert.equal(x.mddocAsciiUntil, 0, 'failed backward scan must not advance');
  x.d.$array[x.d.$offset + 13] = 97;
  x.j = 3; x.p = 3; x.aq = 40; x.mddocAsciiLast = 3; x.mddocAsciiUntil = 1000;
  after(x); assert(x.t, 'a formerly invalid byte becoming valid cannot be rejected by a hint');
});

test('continuous legal windows read only newly exposed bytes, not each 32-byte span', () => {
  const x = state(Buffer.alloc(128, 97), 'host http://x', 7);
  for (let j = 3; j < 100; j++) {
    x.j = j; x.aq = 131 - j; after(x);
    assert.equal(x.t, null, 'second protocol preserves the original suffix predicate');
  }
  assert.equal(x.calls.length, 97);
  assert.equal(x.calls[0].reads.length, 32);
  assert(x.calls.slice(1).every(call => call.reads.length === 1));
  assert.equal(x.calls.reduce((n, call) => n + call.reads.length, 0), 128);
  // This is one uninterrupted legal-prefix sequence, not a global bound.
});

test('all five successful URL entries clear hints and retain colon invalidation', () => {
  let code = replaceOnce(patched, 't=DK.nil;u=e-j>>0;', 't=DK.nil;var diagnosticKind="fallback";u=e-j>>0;');
  for (const [kind, anchor] of [
    ['www', 't=DB;r=true;'], ['http', 't=$subslice(d,j,(j+7>>0));j=j+(7)>>0;'],
    ['https', 't=$subslice(d,j,(j+8>>0));j=j+(8)>>0;'], ['ftp', 't=$subslice(d,j,(j+6>>0));j=j+(6)>>0;'],
    ['custom', 't=$appendSlice($subslice(d,j,(j+aq>>0)),DE);j=j+((aq+3>>0))>>0;'],
  ]) code = replaceOnce(code, anchor, anchor + 'diagnosticKind="' + kind + '";');
  code = replaceOnce(code, reset, reset + 'globalThis.resetSeen(diagnosticKind,mddocAsciiUntil,mddocAsciiLast,mddocColonFrom,e);');
  const e = engine(code), reference = engine(original.toString('utf8')), seen = [];
  e.context.resetSeen = (kind, until, last, colon, end) => { assert.equal(until, 0); assert.equal(last, -1); assert.equal(colon, end); seen.push(kind); };
  const text = 'www.a.com http://a.com/ https://a.com/ ftp://a.com/ custom://host/path www.b.com/';
  assert.equal(e.render(text), reference.render(text));
  assert.deepEqual(seen, ['www', 'http', 'https', 'ftp', 'custom', 'www']);
});

test('negative controls detect skipped full validation and stale-invalid rejection', () => {
  const safeSkipped = replaceOnce(patched, hint, 'true');
  const reference = engine(original.toString('utf8')), skipped = engine(safeSkipped);
  for (const [text, broken] of [
    ['bad+scheme://host/path', replaceOnce(safeSkipped, fullASCII, '')],
    ['validscheme://host/path', replaceOnce(patched, hint, 'false')],
  ]) {
    const expected = reference.render(text);
    assert.equal(skipped.render(text), expected);
    assert.notEqual(engine(broken).render(text), expected, 'deliberately unsafe variant must be detected');
  }
});

test('stale-hint injected runtime preserves HTML, IR and direct IR-to-Markdown calls', () => {
  const kinds = [0, -99, Number.MAX_SAFE_INTEGER, NaN, Infinity, -Infinity, 4294967333, 3.5];
  let injections = 0, entries = 0;
  let code = replaceOnce(patched, hint, '(mddocAsciiUntil=globalThis.inject(d,j,aq),' + hint + ')');
  code = replaceOnce(code, 'c=this;d=b.Tokens;var mddocColon=', 'c=this;d=b.Tokens;globalThis.parseEnter();var mddocColon=');
  const reference = engine(original.toString('utf8')), injected = engine(code);
  injected.context.inject = () => kinds[injections++ % kinds.length];
  injected.context.parseEnter = () => entries++;
  const cases = ['', 'a://h', '+://h', 'www.a.com http://a.com/ https://a.com/ ftp://a.com/ custom://host/path www.b.com/', '<(>https://example.org/aZ\r**b**\uff1abad+scheme://host\t(bad+scheme://host~: ', 'ordinary prose words '.repeat(50) + 'http://example.org/path'];
  for (const n of [1, 2, 31, 32, 33, 65]) for (const bad of ['', '+', ' ', '\u4e2d\u6587', '\0']) {
    cases.push('a'.repeat(n) + bad + 'custom://host/path');
    cases.push('www.a.com ' + 'a'.repeat(n) + bad + 'custom://host~:1 tail:');
  }
  for (const method of ['Md2HTML', 'Md2VditorIRDOM']) for (const text of cases) assert.equal(injected.render(text, method), reference.render(text, method));
  assert(injections > 1000); assert(entries > 0);
  const ir = cases.map(text => reference.render(text, 'Md2VditorIRDOM'));
  const previousInjections = injections, previousEntries = entries;
  for (const text of ir) assert.equal(injected.render(text, 'VditorIRDOM2Md'), reference.render(text, 'VditorIRDOM2Md'));
  // These direct calls are covered but do not enter autolink: they are not
  // evidence of hint injection in the roundtrip path.
  assert.equal(injections, previousInjections); assert.equal(entries, previousEntries);
});

test('1809 seeded production fixtures preserve output with arbitrary hints and fresh-colon oracle', () => {
  const searchStart = body.indexOf('if(!mddocHasColon){aq=-1;}');
  const searchEnd = body.indexOf('if(0<aq', searchStart);
  assert(searchStart >= 0 && searchEnd > searchStart);
  const search = body.slice(searchStart, searchEnd);
  let code = replaceOnce(patched, hint, '(mddocAsciiUntil=globalThis.nextHint(d,j,aq),' + hint + ')');
  code = replaceOnce(code, search, search + 'globalThis.query(d,j,aq);');
  code = replaceOnce(code, optionalASCII, 'globalThis.observe(d,j,aq,mddocAsciiFrom,mddocAsciiTo,()=>'+optionalASCII+')');
  code = replaceOnce(code, asciiHelper, replaceOnce(asciiHelper, 'b.$array[b.$offset+c]', 'globalThis.asciiRead(b.$array,b.$offset+c)'));
  const candidate = engine(code), reference = engine(original.toString('utf8'));
  let injections = 0, queries = 0, checks = 0, reads = 0, rejections = 0, active = null;
  candidate.context.nextHint = (d, j, aq) => [0, -100, d.$length + 10000, j, j + 1, j + 31, j + aq, j + aq + 1, NaN, Infinity, -Infinity, 4294967296 + j + 4, j + 0.75, Number.MAX_SAFE_INTEGER][injections++ % 14];
  candidate.context.query = (d, j, aq) => {
    let real = -1;
    for (let k = j; k < d.$length; k++) if (d.$array[d.$offset + k] === 58) { real = k - j; break; }
    assert.equal(aq, real); queries++;
  };
  candidate.context.asciiRead = (array, index) => {
    if (active) { assert.equal(array, active.array); assert(index >= active.from && index < active.to); active.reads++; reads++; }
    return array[index];
  };
  candidate.context.observe = (d, j, aq, from, to, invoke) => {
    assert(Number.isInteger(from) && Number.isInteger(to));
    assert(j <= from && from < to && to <= j + aq && to - from <= 32);
    checks++; active = { array: d.$array, from: d.$offset + from, to: d.$offset + to, reads: 0 };
    let answer;
    try { answer = invoke(); assert(active.reads > 0 && active.reads <= 32); }
    finally { active = null; }
    if (!answer) rejections++;
    return answer;
  };
  let seed = 0x5ca1ab1e;
  const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
  const atoms = ['a', 'Z', '3', ':', '://', 'www.example.org', 'www.a.com/a))', 'www.invalid', 'http://example.org', 'https://example.org/a', 'ftp://example.net/p', 'custom://host/p', 'bad+scheme://host', 'bad://host~:1', 'x:y:z', ' ', '\t', '\n', '\r', '\0', '\u0001', '\u4e2d\u6587', '\ud83d\ude00', '\ud800', '\udc00', '&amp;', '&thing;', '&#58;', '\uff1a', '(', ')', '<', '>', '!', '.', ',', '?', '_', '*', '~', '[x](https://example.org)', '`a:b`', '**b**'];
  const fixtures = ['', 'www.a.com http://a.com/ tail', 'www.a.com bad://host~:1 tail', '<(>https://example.org/aZ\r**b**\uff1abad+scheme://host\t(bad+scheme://host~: ', 'www.a.com. www.b.com: www.c.com/a)))) :', 'prefix www.invalid. www.example.org/a&thing; tail:', 'www.a.com:8080/a: tail:', 'www.a.com/\u4e2d\u6587\ud83d\ude00): tail:', 'www.a.com\twww.b.com\u0001x:'];
  for (let n = 0; n < 1800; n++) {
    let text = n % 2 ? 'www.example.org ' : 'before ';
    for (let k = 0, count = 1 + random() % 75; k < count; k++) text += atoms[random() % atoms.length];
    fixtures.push(text);
  }
  for (const method of ['Md2HTML', 'Md2VditorIRDOM']) for (const text of fixtures) {
    const actual = candidate.render(text, method), expected = reference.render(text, method);
    assert.equal(actual, expected);
    if (method === 'Md2VditorIRDOM') {
      const before = injections;
      assert.equal(candidate.render(actual, 'VditorIRDOM2Md'), reference.render(expected, 'VditorIRDOM2Md'));
      assert.equal(injections, before, 'direct roundtrip executes no optional precheck');
    }
  }
  assert.equal(fixtures.length, 1809); assert.equal(queries, 150060);
  assert.equal(injections, 81544); assert.equal(checks, 56918);
  assert.equal(reads, 138995); assert.equal(rejections, 41657);
});
