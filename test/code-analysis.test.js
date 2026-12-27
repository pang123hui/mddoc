'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {analyze,PREVIEW_LIMIT,JSON_LIMIT,TOKEN_LIMIT}=require('../src/ui/code-analysis');
test('code preview keeps exact input ranges without HTML interpretation',()=>{for(const kind of ['c','h','json']){const text='#define X 1\n/* 中文 */ const char *s="<img onerror=evil()>";\ntrue false null';const result=analyze(text,kind,true);let end=0;for(const [a,b,t] of result.tokens){assert(a>=end&&b>a&&b<=text.length);assert(['comment','string','number','keyword','directive'].includes(t));end=b;}assert(result.tokens.length>0);}});
test('JSON nonblocking syntax messages are Chinese, bounded and never contain document excerpts',()=>{assert.match(analyze('{"a":1}','json').diagnostic,/语法有效/);for(const input of ['{','{"password":"secret" bad}','[1,]','']){const result=analyze(input,'json');assert.match(result.diagnostic,/未通过/);assert.match(result.diagnostic,/保存/);assert(!result.diagnostic.includes('secret'));}assert.match(analyze(' '.repeat(JSON_LIMIT+1),'json').diagnostic,/跳过/);});
test('preview caps size and tokens but does not drop tail source',()=>{assert.equal(analyze('x'.repeat(PREVIEW_LIMIT+1),'c',true).skipped,true);const result=analyze('int '.repeat(18000),'h',true);assert.equal(result.tokens.length,TOKEN_LIMIT);assert.equal(result.tokenLimited,true);});
test('escaped quotes and unterminated comments are handled linearly',()=>{const text='"a\\\"b" /* never ends'+'*'.repeat(100000);const result=analyze(text,'c',true);assert.equal(result.tokens.length,2);assert.deepEqual(result.tokens[0],[0,6,'string']);assert.equal(result.tokens[1][1],text.length);});
test('unsupported kinds and nonstring content rejected',()=>{assert.throws(()=>analyze('x','markdown'));assert.throws(()=>analyze({},'json'));});
test('JSON syntax errors report structured line/column location while valid JSON omits it',()=>{
 const valid=analyze('{"ok":true}','json');assert.equal(valid.errorLocation,undefined);
 const bad=analyze('{\n  "a": 1,\n  "b": }','json');
 assert.match(bad.diagnostic,/未通过/);
 assert(bad.errorLocation,'expected errorLocation');
 assert.equal(bad.errorLocation.line,3);
 assert(bad.errorLocation.column>=7);
 // V8 error messages embed document snippets; content like "position 9" must not hijack location.
 const spoofed1=analyze('{"a":position 9}','json');
 assert.deepEqual(spoofed1.errorLocation,{line:1,column:6,offset:5});
 const spoofed2=analyze('{"position 99":}','json');
 assert.deepEqual(spoofed2.errorLocation,{line:1,column:16,offset:15});
});
