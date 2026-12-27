'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { findMatches, createMatchIndex, nextIndex, replaceOne, replaceAll } = require('../src/ui/document-search');
test('search is literal, non-overlapping, empty-safe, and document scoped', () => {
  assert.deepEqual(findMatches('a.b aXb a.b', 'a.b'), [{start:0,end:3},{start:8,end:11}]);
  assert.equal(findMatches('anything', '').length, 0);
  assert.equal(findMatches('aaaa', 'aa').length, 2);
  assert.equal(findMatches('document', 'toolbar').length, 0);
  assert.equal(findMatches('[$&](.*)+?\\', '[$&](.*)+?\\').length, 1);
});
test('case sensitivity and Unicode offsets do not change source indices', () => {
  assert.deepEqual(findMatches('\u0130 AA aa', 'aa'), [{start:2,end:4},{start:5,end:7}]);
  assert.deepEqual(findMatches('\u0130 AA aa', 'aa', {matchCase:true}), [{start:5,end:7}]);
  assert.deepEqual(findMatches('\ud83d\ude00\u4e2d\u6587\ud83d\ude00', '\ud83d\ude00'), [{start:0,end:2},{start:4,end:6}]);
});
test('whole word understands Unicode letters, combining marks, digits and underscore', () => {
  assert.equal(findMatches('cat cats cat_ 2cat cat\u0301 cat.', 'cat', {wholeWord:true}).length, 2);
  assert.equal(findMatches('\u4e2d\u6587 \u4e2d \ud801\udc00\u4e2d', '\u4e2d', {wholeWord:true}).length, 1);
});
test('next and previous wrap and handle an empty or initial search', () => {
  const m = findMatches('x x x','x');
  assert.equal(nextIndex(m,2),0); assert.equal(nextIndex(m,0,-1),2);
  assert.equal(nextIndex(m,-1,-1),2); assert.equal(nextIndex(m,-1),0);
  assert.equal(nextIndex([],0),-1);
});
test('single replacement targets the chosen occurrence and returns selection', () => {
  assert.deepEqual(replaceOne('cat cat','cat','$&',1), {text:'cat $&',count:1,selectionStart:4,selectionEnd:6});
  assert.equal(replaceOne('cat','dog','x').count,0);
  assert.equal(replaceOne('cat','cat','',0).text,'');
});
test('replace all is one complete edit with literal dollar and slash characters', () => {
  const result = replaceAll('a a a','a','$&\\');
  assert.deepEqual(result,{text:'$&\\ $&\\ $&\\',count:3,selectionStart:11,selectionEnd:11});
  assert.equal(replaceAll('aaa','a','aa').text,'aaaaaa');
  assert.equal(replaceAll('aaa','a','').text,'');
  assert.equal(replaceAll('a\r\na','a','b').text,'b\r\nb');
  assert.equal(replaceAll('a A','a','b',{matchCase:true}).text,'b A');
});
test('large document search and replacement retain exact final offset', () => {
  const text = 'alpha beta\n'.repeat(20000);
  assert.equal(findMatches(text,'beta').length,20000);
  const result=replaceAll(text,'beta','x');
  assert.equal(result.count,20000); assert.equal(result.text,'alpha x\n'.repeat(20000));
  assert.equal(result.selectionEnd,result.text.length-1);
});


test('replacement budget accepts exact UTF8 limits and rejects overflow for one and all', () => {
  for (const plan of [options => replaceOne('a中','a','😀',0,options), options => replaceAll('a中','a','😀',options)]) {
    assert.equal(plan({budget:{maxTextBytes:7,maxEncodedBytes:7}}).text,'😀中');
    assert.throws(() => plan({budget:{maxTextBytes:6}}),/超过容量限制/);
    assert.throws(() => plan({budget:{maxEncodedBytes:6}}),/超过容量限制/);
  }
  assert.equal(replaceAll('aaa','a','',{budget:{maxTextBytes:0,maxEncodedBytes:0}}).text,'');
});

test('UTF8 accounting joins surrogate pairs across retained and inserted segment boundaries', () => {
  for (const plan of [options => replaceOne('\ud83dx\ude00','x','',0,options), options => replaceAll('\ud83dx\ude00','x','',options), options => replaceAll('x\ude00','x','\ud83d',options)]) {
    assert.equal(plan({budget:{maxTextBytes:4,maxEncodedBytes:4}}).text,'😀');
    assert.throws(() => plan({budget:{maxTextBytes:3}}),/超过容量限制/);
  }
});

test('unpaired surrogate byte accounting matches Buffer without silently changing text', () => {
  for (const replacement of ['\ud83d','\ude00','\ud83d\ud83d\ude00','\ude00\ud83d','a\ud83d']) {
    const bytes=Buffer.byteLength(replacement);
    assert.equal(replaceAll('x','x',replacement,{budget:{maxTextBytes:bytes,maxEncodedBytes:bytes}}).text,replacement);
    assert.throws(() => replaceAll('x','x',replacement,{budget:{maxTextBytes:bytes-1}}),/超过容量限制/);
  }
});

test('encoded budget includes BOM and CRLF expansion independently of normalized text bytes', () => {
  const options={budget:{maxTextBytes:1,maxEncodedBytes:5,bom:true,eol:'\r\n'}};
  assert.equal(replaceAll('x','x','\n',options).text,'\n');
  assert.throws(() => replaceAll('x','x','\n',{budget:{...options.budget,maxEncodedBytes:4}}),/超过容量限制/);
  assert.equal(replaceAll('x','x','',{budget:{maxTextBytes:0,maxEncodedBytes:3,bom:true}}).text,'');
  assert.throws(() => replaceAll('x','x','',{budget:{maxTextBytes:0,maxEncodedBytes:2,bom:true}}),/超过容量限制/);
});

test('CRLF counting is continuous across segments and retains standalone CR', () => {
  assert.equal(replaceOne('\rX','X','\n',0,{budget:{maxTextBytes:2,maxEncodedBytes:1,eol:'\n'}}).text,'\r\n');
  assert.equal(replaceAll('\rX\n','X','',{budget:{maxTextBytes:2,maxEncodedBytes:2,eol:'\r\n'}}).text,'\r\n');
  assert.equal(replaceAll('X','X','\r',{budget:{maxTextBytes:1,maxEncodedBytes:1,eol:'\n'}}).text,'\r');
  assert.throws(() => replaceAll('X','X','\r',{budget:{maxEncodedBytes:0}}),/超过容量限制/);
});

test('no match returns original text even when an injected budget is smaller than it', () => {
  const text='unchanged'.repeat(20),options={budget:{maxTextBytes:0,maxEncodedBytes:0,bom:true}};
  assert.deepEqual(replaceAll(text,'missing','replacement',options),{text,count:0,selectionStart:0,selectionEnd:0});
  assert.deepEqual(replaceOne(text,'missing','replacement',0,options),{text,count:0,selectionStart:0,selectionEnd:0});
});

test('invalid injected budgets reject matching plans clearly', () => {
  for (const budget of [{maxTextBytes:-1},{maxTextBytes:Infinity},{maxEncodedBytes:0.5},{bom:1},{eol:'\r'}]) {
    assert.throws(() => replaceAll('a','a','b',{budget}),/容量限制无效/);
    assert.throws(() => replaceOne('a','a','b',0,{budget}),/容量限制无效/);
  }
});

test('default budget refuses a 4Ki input expanded to 16Mi before producing a result', () => {
  assert.throws(() => replaceAll('a'.repeat(4096),'a','b'.repeat(4096)),/超过容量限制/);
});

test('over-budget planning does not slice output fragments or join a parts list', () => {
  const vm=require('node:vm'),fs=require('node:fs'),context={module:{exports:{}}};vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve('../src/ui/document-search'),'utf8'),context);
  vm.runInContext("String.prototype.slice=function(){throw Error('fragment allocated before budget')};Array.prototype.join=function(){throw Error('parts joined before budget')};",context);
  assert.throws(() => vm.runInContext("module.exports.replaceAll('aaaa','a','bbbb',{budget:{maxTextBytes:3}})",context),/超过容量限制/);
  assert.throws(() => vm.runInContext("module.exports.replaceOne('aaaa','a','bbbb',0,{budget:{maxTextBytes:3}})",context),/超过容量限制/);
});

test('streaming plans remain equivalent to legacy matches and exact UTF8 encoding across mixed boundaries', () => {
  const legacyAll=(text,query,replacement,options)=>{
    const matches=findMatches(text,query,options),parts=[];let cursor=0;
    for(const m of matches){parts.push(text.slice(cursor,m.start),replacement);cursor=m.end;}parts.push(text.slice(cursor));
    const last=matches.at(-1),end=last?last.start+matches.slice(0,-1).reduce((n,m)=>n+replacement.length-(m.end-m.start),0)+replacement.length:0;
    return {text:parts.join(''),count:matches.length,selectionStart:end,selectionEnd:end};
  };
  const alphabet=['a','A','x','$','{','}','中','\r','\n','\ud83d','\ude00'];let seed=1234567;
  const pick=()=>{seed=(seed*1664525+1013904223)>>>0;return alphabet[seed%alphabet.length];};
  for(let i=0;i<150;i++){
    let text='',replacement='';for(let j=0;j<12;j++)text+=pick();for(let j=0;j<3;j++)replacement+=pick();const query=pick(),options={matchCase:!!(i%2),wholeWord:!!(i%3)},expected=legacyAll(text,query,replacement,options);
    assert.deepEqual(replaceAll(text,query,replacement,options),expected);
    const matches=findMatches(text,query,options),index=matches.length?i%matches.length:0,m=matches[index];
    const one=m?{text:text.slice(0,m.start)+replacement+text.slice(m.end),count:1,selectionStart:m.start,selectionEnd:m.start+replacement.length}:{text,count:0,selectionStart:0,selectionEnd:0};
    assert.deepEqual(replaceOne(text,query,replacement,index,options),one);
    if(!expected.count)continue;
    const bom=!!(i%2),eol=i%3?'\r\n':'\n',textBytes=Buffer.byteLength(expected.text),encodedBytes=Buffer.byteLength((bom?'\ufeff':'')+expected.text.replace(/\r?\n/g,eol));
    assert.deepEqual(replaceAll(text,query,replacement,{...options,budget:{maxTextBytes:textBytes,maxEncodedBytes:encodedBytes,bom,eol}}),expected);
    if(textBytes)assert.throws(()=>replaceAll(text,query,replacement,{...options,budget:{maxTextBytes:textBytes-1}}),/超过容量限制/);
    if(encodedBytes)assert.throws(()=>replaceAll(text,query,replacement,{...options,budget:{maxEncodedBytes:encodedBytes-1,bom,eol}}),/超过容量限制/);
  }
});

test('compact index preserves all Unicode/literal/case/word results', () => {
  const texts = ['','aaaa','cat cats cat_ 2cat cat\u0301 cat.','\u0130 AA aa','\ud83d\ude00x\ud83d\ude00','\ud800x\udc00','[$&](.*)+?\\','\u4e2d\u6587 \u4e2d'];
  for (const text of texts) for (const query of ['', 'a','aa','cat','AA','\ud83d\ude00','\ud800','\u4e2d','[$&]']) for (const matchCase of [false,true]) for (const wholeWord of [false,true]) {
    const options={matchCase,wholeWord}, expected=findMatches(text,query,options), actual=createMatchIndex(text,query,options);
    assert.equal(actual.length,expected.length);
    assert.deepEqual(Array.from({length:actual.length},(_,i)=>actual.get(i)),expected);
    for(let start=0;start<=text.length+1;start++)assert.equal(actual.firstAtOrAfter(start),expected.findIndex(m=>m.start>=start));
    assert.equal(actual.get(-1),undefined);assert.equal(actual.get(actual.length),undefined);assert.equal(actual.get(0.5),undefined);
  }
});
test('compact index crosses full and partial pages with exact offsets and wrapping', () => {
  for (const count of [1,1023,1024,1025,2048,2051]) {
    const index=createMatchIndex('x '.repeat(count),'x');assert.equal(index.length,count);
    for(let i=0;i<count;i++){assert.deepEqual(index.get(i),{start:i*2,end:i*2+1});assert.equal(index.firstAtOrAfter(i*2),i);assert.equal(index.firstAtOrAfter(i*2+1),i+1<count?i+1:-1);}
    assert.equal(nextIndex(index,count-1),0);assert.equal(nextIndex(index,0,-1),count-1);
    const returned=index.get(0);returned.start=999;assert.equal(index.get(0).start,0);
  }
  const empty=createMatchIndex('x','z');assert.equal(empty.firstAtOrAfter(0),-1);assert.equal(nextIndex(empty,0),-1);
});
test('compact index retains exact sized typed storage even for sparse searches', () => {
 const vm=require('node:vm'),fs=require('node:fs');let allocated=[];
 class TrackedArray extends Uint32Array { constructor(...args){super(...args);allocated.push(this);} }
 const sandbox={module:{exports:{}},Uint32Array:TrackedArray};vm.runInNewContext(fs.readFileSync(require.resolve('../src/ui/document-search'),'utf8'),sandbox);
 const make=sandbox.module.exports.createMatchIndex;
 assert.equal(make('none','x').length,0);assert.equal(allocated.length,0);
 const single=make('x','x');assert.equal(single.length,1);assert.equal(allocated.at(-1).byteLength,8);
 allocated=[];const many=make('x'.repeat(1025),'x');assert.equal(many.length,1025);assert.deepEqual(allocated.map(a=>a.byteLength),[8192,8192,8]);
});

test('regex search handles multiline anchors, zero-width progress, errors and capture-group replacement', () => {
  const text = 'ID_01: alpha\nID_02: beta\nID_03: gamma';
  assert.deepEqual(findMatches(text, '^ID_\\d+', { regex: true }), [
    { start: 0, end: 5 },
    { start: 13, end: 18 },
    { start: 25, end: 30 },
  ]);
  // Zero-width regex must terminate safely without infinite loops or skipping after unpaired high surrogate
  const emptyHits = findMatches('a😀b\ud83dx', '^|$|(?=b)|(?=x)', { regex: true });
  assert(emptyHits.some(m => m.start === 5), 'must still match lookahead after unpaired high surrogate');
  assert.deepEqual(findMatches('\ud83dx', '(?=.)', { regex: true }), [{ start: 0, end: 0 }, { start: 1, end: 1 }]);
  // Invalid regex throws pure Chinese error without raw V8 English details
  assert.throws(() => findMatches('abc', '[unclosed', { regex: true }), /^Error: 正则表达式语法无效/);
  // Capture groups, $&, $$, named groups in regex mode
  const replacedAll = replaceAll(text, 'ID_(\\d+):\\s+(?<word>\\w+)', '[$1]=$<word> ($& $$)', { regex: true });
  assert.equal(replacedAll.count, 3);
  assert.equal(replacedAll.text, '[01]=alpha (ID_01: alpha $)\n[02]=beta (ID_02: beta $)\n[03]=gamma (ID_03: gamma $)');
  const replacedOne = replaceOne(text, 'ID_(\\d+)', 'REQ-$1', 1, { regex: true });
  assert.equal(replacedOne.count, 1);
  assert.equal(replacedOne.text, 'ID_01: alpha\nREQ-02: beta\nID_03: gamma');
  assert.equal(replacedOne.selectionStart, 13);
  assert.equal(replacedOne.selectionEnd, 19);
  // Literal mode still keeps $1 and $& verbatim
  assert.equal(replaceAll('a b', 'a', '$1$&', { regex: false }).text, '$1$& b');
});

test('regex replacement still enforces streaming byte budget before allocating fragments', () => {
  const vm = require('node:vm'), fs = require('node:fs'), context = { module: { exports: {} } };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve('../src/ui/document-search'), 'utf8'), context);
  vm.runInContext("String.prototype.slice=function(){throw Error('fragment allocated before budget')};Array.prototype.join=function(){throw Error('parts joined before budget')};", context);
  assert.throws(() => vm.runInContext("module.exports.replaceAll('aa','(a)','$1$1$1',{regex:true,budget:{maxTextBytes:5}})", context), /超过容量限制/);
  assert.throws(() => vm.runInContext("module.exports.replaceOne('aa','(a)','$1$1$1',0,{regex:true,budget:{maxTextBytes:3}})", context), /超过容量限制/);
});
