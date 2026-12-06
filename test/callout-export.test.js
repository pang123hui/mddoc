'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),MarkdownIt=require('markdown-it'),JSZip=require('jszip');
const {install}=require('../src/ui/callout-markdown'),{markdownToDocx}=require('../src/export-docx');
const md=()=>install(new MarkdownIt({html:false}));
async function unpack(text,options){const zip=await JSZip.loadAsync(await markdownToDocx(text,options));return {zip,xml:await zip.file('word/document.xml').async('string'),rels:await zip.file('word/_rels/document.xml.rels').async('string')};}
test('callout block tokenization retains list boundary, tables, code and forward global references',()=>{
 const source='Before\n\n:::callout !\n**Bold** and [reference][later]\n1. first\n2. second\n\n| A | B |\n| --- | --- |\n| one | two |\n\n~~~js\nconst a = 1;\n~~~\n:::\nAfter\n\n[later]: https://example.com\n';
 const tokens=md().parse(source,{}),types=tokens.map(t=>t.type);
 assert.equal(types.filter(t=>t==='callout_open').length,1);assert.equal(types.filter(t=>t==='callout_close').length,1);
 assert(types.includes('table_open'));assert(types.includes('ordered_list_open'));assert(types.includes('fence'));
 assert(tokens.flatMap(t=>t.children||[]).some(t=>t.type==='link_open'&&t.attrGet('href')==='https://example.com'));
 const html=md().render(source);assert(html.includes('role="note"'));assert(html.indexOf('</ol>')<html.lastIndexOf('</div>'));assert(html.includes('<p>After</p>'));assert(!html.includes(':::'));
});
test('unknown, unclosed, indented, escaped, inline, nested and fenced pseudo callouts stay ordinary',()=>{
 const samples=[':::note !\ntext\n:::',':::callout !\ntext','    :::callout !\n    text\n    :::','\\:::callout !\ntext\n:::','prefix :::callout !\ntext\n:::',':::callout !\n:::callout x\nx\n:::\n:::','~~~\n:::callout !\nx\n:::\n~~~','<!--\n:::callout !\nx\n:::\n-->'];
 for(const s of samples)assert(!md().parse(s,{}).some(t=>t.type==='callout_open'),s);
});
test('callout marker is escaped plain text and cannot create HTML or attributes',()=>{
 const html=md().render(':::callout <img src=x onerror=alert(1)>\nbody\n:::');assert(html.includes('&lt;img'));assert(!html.includes('<img'));assert(!html.includes('style='));
});
test('blank-separated empty callouts and CRLF/BOM are accepted consistently',()=>{
 const t=md().parse('\ufeff:::callout\r\n:::\r\n\r\n:::callout 📌\r\ntext\r\n:::',{});assert.equal(t.filter(x=>x.type==='callout_open').length,2);assert.equal(t.filter(x=>x.type==='callout_open')[1].meta.marker,'📌');
});
test('Word callouts retain editable body, numbering, table, source code and safe links',async()=>{
 const {xml,rels}=await unpack(':::callout ❗\n**Bold** [reference][later]\n1. first\n2. second\n\n| A | B |\n| --- | --- |\n| one | two |\n\n~~~mermaid\ngraph TD\n A --> B\n~~~\n:::\n\nOutside\n\n[later]: https://example.com');
 for(const text of ['❗','Bold','first','second','one','two','graph TD','Outside'])assert(xml.includes(text),text);
 for(const tag of ['w:shd','w:pBdr','w:numPr','w:tbl','w:b'])assert(xml.includes('<'+tag),tag);
 assert(xml.includes('FFF8E7'));assert(rels.includes('https://example.com'));assert(!xml.includes(':::callout'));
 const outside=xml.slice(xml.lastIndexOf('<w:p>',xml.indexOf('Outside')),xml.indexOf('Outside'));assert(!outside.includes('FFF8E7'));
});
test('Word preserves dangerous marker text and never resolves remote images or links',async()=>{
 const seen=[];const {xml,rels}=await unpack(':::callout <script>alert(1)</script>\n![remote](https://example.com/a.png) [bad](javascript:alert%281%29)\n:::',{resolveImage:async src=>{seen.push(src);return null;}});
 assert.deepEqual(seen,[]);assert(xml.includes('&lt;script&gt;'));assert(!rels.includes('javascript:'));assert(!rels.includes('https://example.com/a.png'));
});

test('empty markerless callout remains visible in Word',async()=>{const {xml}=await unpack(':::callout\n:::');assert(xml.includes('FFF8E7'));});

test('nonblank paragraph, list, quote and adjacent-block boundaries cannot introduce a callout',()=>{
 for(const prefix of ['ordinary text','- list item','> quote']){
  const source=prefix+'\n:::callout !\nbody\n:::';
  assert.equal(md().parse(source,{}).filter(t=>t.type==='callout_open').length,0,source);
 }
 const adjacent=':::callout !\nfirst\n:::\n:::callout !\nsecond\n:::';
 assert.equal(md().parse(adjacent,{}).filter(t=>t.type==='callout_open').length,1);
 assert(md().render(adjacent).includes(':::callout !'));
});
