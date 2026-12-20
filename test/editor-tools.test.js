'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {headings,changeRange}=require('../src/ui/editor-tools');
test('outline maps duplicate formatted ATX and Setext headings, ignoring fenced code',()=>{const text='# **Same**\n\nBody Same\n\n## Same\n\n```md\n# Fake\n```\n\nSame\n====\n';const h=headings(text);assert.deepEqual(h.map(x=>[x.level,x.text,x.line]),[[1,'Same',1],[2,'Same',5],[1,'Same',11]]);assert.equal(text.slice(h[1].start,h[1].end),'## Same');assert.equal(text.slice(h[2].start,h[2].end),'Same\n====');});
test('outline reflects fresh source, nested headings and Unicode offsets',()=>{const text='😀 前言\n\n> ## 引用 `code`\n\n- item\n\n  ### Nested\n';const h=headings(text);assert.equal(h[0].text,'引用 code');assert.equal(text.slice(h[0].start,h[0].end),'> ## 引用 `code`');assert.equal(h[1].text,'Nested');assert.equal(headings('ordinary text').length,0);});
test('minimal text changes round trip including empty text',()=>{for(const [a,b] of [['abc','axc'],['','你好'],['123',''],['same','same'],['😀x','😀XYZx']]){const c=changeRange(a,b);assert.equal(a.slice(0,c.start)+c.text+a.slice(c.end),b);}});

test('outline upper bound matches exhaustive scan and uses logarithmic reads',()=>{
 const {lastAtOrBefore}=require('../src/ui/editor-tools');
 for(const size of [0,1,2,3,31,1501,10000]){
  const positions=Array.from({length:size},(_,i)=>Math.floor(i/3)*17);
  for(const target of [-1,0,1,17,29,100,999,1000000]){
   let reads=0,expected=-1;positions.forEach((n,i)=>{if(n<=target)expected=i;});
   assert.equal(lastAtOrBefore(size,i=>{reads++;return positions[i];},target),expected);
   assert(reads<=Math.ceil(Math.log2(size+1)));
  }
 }
});
test('block-plus-heading-inline outline matches full markdown-it parse',()=>{
 const MarkdownIt=require('markdown-it');
 const md=new MarkdownIt({html:false,linkify:false,typographer:false});
 function referenceHeadings(text){
  const lines=text.split('\n'),offsets=[0];for(const line of lines)offsets.push(offsets[offsets.length-1]+line.length+1);
  const tokens=md.parse(text,{}),result=[];
  for(let i=0;i<tokens.length;i++){const token=tokens[i];if(token.type!=='heading_open'||!token.map)continue;const inline=tokens[i+1];
   const label=(inline.children||[]).map(t=>t.type==='softbreak'||t.type==='hardbreak'?' ':['text','code_inline','image','html_inline'].includes(t.type)?t.content:'').join('');
   result.push({level:Number(token.tag.slice(1)),text:label||inline.content,start:offsets[token.map[0]],end:Math.min(text.length,offsets[token.map[1]]-1),line:token.map[0]+1});
  }return result;
 }
 const sample='# **Bold** and [ref][link] ![alt](a.png)\r\n\r\nParagraph with *em* and `code` and \\x00.\r\n\r\n# A \\* B \\# C \\\\ D\r\n\r\n# A &amp; B &lt;tag&gt; &copy; &#65; &#x42;\r\n\r\n# \\*\r\n\r\n# \\\\&amp;\r\n\r\nSetext &amp; line  \r\nline 2 \\*\r\n------\r\n\r\n> ### Quoted <span>tag</span> `x` \\* &amp;\r\n\r\n- # List &amp; \\#\r\n\r\n```md\r\n# ignored\r\n```\r\n\r\n[link]: https://example.invalid\r\n';
 const normalized=sample.replace('\\x00','\u0000');
 assert.deepEqual(headings(normalized),referenceHeadings(normalized));
});