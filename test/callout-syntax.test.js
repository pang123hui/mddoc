'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {scan,parse}=require('../src/ui/callout-syntax');
const block=(body='Text',marker='!')=>':::callout'+(marker?' '+marker:'')+'\n'+body+'\n:::';
test('exact UTF16 spans preserve BOM CRLF emoji and terminal newline',()=>{
 const text='\ufeff:::callout 📌\r\n**中文** 😀\r\n1. one\r\n::: \t\r\nTail';const [b]=scan(text);
 assert.equal(b.start,1);assert.equal(b.marker,'📌');assert.equal(b.opener,':::callout 📌\r\n');assert.equal(b.body,'**中文** 😀\r\n1. one\r\n');assert.equal(b.closer,'::: \t\r\n');assert.equal(b.startLine,0);assert.equal(b.endLine,3);assert.equal(text.slice(b.start,b.end),b.opener+b.body+b.closer);assert.equal(text.slice(b.bodyStart,b.bodyEnd),b.body);assert.equal(text.slice(b.closerStart,b.closerEnd),b.closer);assert.equal(parse,scan);
});
test('empty, adjacent, and no-final-newline blocks have exact boundaries',()=>{
 const a=':::callout\n:::\n',b=block('','❗');const out=scan(a+'\n'+b);assert.equal(out.length,2);assert.equal(out[0].body,'');assert.equal(out[0].marker,'');assert.equal(out[0].end+1,out[1].start);assert.equal(out[1].end,a.length+1+b.length);
});
test('no inline, escaped, indented, case-insensitive or incomplete recognition',()=>{
 for(const text of ['before :::callout !\nx\n:::', '\\:::callout !\nx\n:::', ' :::callout !\nx\n:::', '    :::callout !\n    x\n    :::','\t:::callout !\nx\n:::',':::Callout !\nx\n:::',':::callout !\nx',':::callout!\nx\n:::'])assert.deepEqual(scan(text),[],text);
});
test('backtick and tilde fences suppress fake directives and premature closers',()=>{
 for(const fence of ['```','~~~~','   ````'])assert.deepEqual(scan(fence+'md\n'+block()+'\n'+fence.trim()),[]);
 const text=block('```md\n:::\n:::callout ❗\n```\n\nAfter');assert.equal(scan(text).length,1);assert.equal(scan(text)[0].body,'```md\n:::\n:::callout ❗\n```\n\nAfter\n');
 assert.deepEqual(scan('````md\n```\n'+block()+'\n````'),[]);
});
test('HTML literals, comments, declarations and blocks suppress directives',()=>{
 for(const [open,close]of [['<!--','-->'],['<?x','?>'],['<![CDATA[',']]>' ],['<!DOCTYPE','>'],['<pre>','</pre>'],['<script type="text/plain">','</script>'],['<STYLE>','</STYLE>'],['<textarea>','</textarea>'],['<div>','</div>'],['<custom-element>','</custom-element>']]){const s=open+'\n'+block()+'\n'+close+'\n\n'+block('real');assert.equal(scan(s).length,1,open);assert.equal(scan(s)[0].body,'real\n');}
});
test('unknown and nested directives are conservatively preserved as whole regions',()=>{
 for(const s of [':::note\n'+block()+'\n:::',block(':::callout 📌\ninner\n:::'),block(':::unknown\ninner\n:::')])assert.deepEqual(scan(s),[]);
 const nested=block(':::callout 📌\ninner\n:::')+'\n\n'+block('real');assert.equal(scan(nested).length,1);assert.equal(scan(nested)[0].body,'real\n');assert.deepEqual(scan(':::unknown\n'+block()),[]);
});
test('marker remains inert plain text and body remains byte-for-byte source',()=>{
 const marker='<img src=x onerror=alert(1)>',body='|a|b|\n|-|-|\n|1|2|\n\n[link](https://example.test)';const b=scan(block(body,marker))[0];assert.equal(b.marker,marker);assert.equal(b.body,body+'\n');
});
test('browser export needs no Node API and rejects non-string inputs',()=>{
 const context={};vm.runInNewContext(fs.readFileSync('src/ui/callout-syntax.js','utf8'),context);assert.equal(context.MdDocCalloutSyntax.scan(block()).length,1);assert.throws(()=>scan(null),TypeError);
});
test('large flat input and many malformed lines remain bounded',()=>{
 const text=('plain '.repeat(100)+'\n').repeat(4000)+'\n'+block('tail');const start=performance.now();const out=scan(text);assert.equal(out.length,1);assert.equal(out[0].body,'tail\n');assert(performance.now()-start<2000);
 const bad=':::callout '+' '.repeat(200000)+'\rX\n';assert.deepEqual(scan(bad),[]);
});
test('opener requires BOF or a physically blank preceding line',()=>{
 for(const prefix of ['ordinary paragraph','- list item','1. list item','> quoted text','before \x60multiline','before \x60\x60multiline']){
  assert.deepEqual(scan(prefix+'\n'+block('body')+'\ntrailing \x60'),[],prefix);
 }
 const text='ordinary paragraph\n \t\n'+block('body');assert.equal(scan(text).length,1);
 assert.equal(scan('> quote\n\n'+block('body')).length,1);
 assert.equal(scan('- list\n\n'+block('body')).length,1);
 assert.equal(scan(block('body')).length,1);
 assert.deepEqual(scan(block('one')+'\n'+block('two')).map(x=>x.body),['one\n']);
});