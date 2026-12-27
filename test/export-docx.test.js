'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('jszip');
const { markdownToDocx } = require('../src/export-docx');

async function unpack(markdown, options) {
  const buffer = await markdownToDocx(markdown, options);
  assert.ok(Buffer.isBuffer(buffer));
  assert.equal(buffer.subarray(0, 2).toString(), 'PK');
  const zip = await JSZip.loadAsync(buffer);
  return { zip, xml: await zip.file('word/document.xml').async('string'),
    rels: await zip.file('word/_rels/document.xml.rels').async('string') };
}

test('exports headings, formatted runs, lists, quotes, code and rules', async () => {
  const { zip, xml } = await unpack('# Hello\n\n**bold** *italic* ~~strike~~ `inline`\n\n> quoted\n\n3. third\n4. fourth\n\n- bullet\n  - nested\n\n---\n\n```js\nconst x = 1;\nconst y = 2;\n```');
  for (const text of ['Hello', 'bold', 'italic', 'strike', 'inline', 'quoted', 'third', 'fourth', 'bullet', 'nested', 'const x = 1;', 'const y = 2;']) assert.ok(xml.includes(text), text);
  for (const tag of ['w:b', 'w:i', 'w:strike', 'w:numPr', 'w:pBdr', 'w:br']) assert.ok(xml.includes(`<${tag}`), tag);
  assert.ok(xml.includes('Heading1'));
  const numbering = await zip.file('word/numbering.xml').async('string');
  assert.ok(numbering.includes('w:start w:val="3"'));
});

test('exports tables with header and alignment and Unicode text', async () => {
  const { xml } = await unpack('| 名称 | 内容 |\n| --- | ---: |\n| 你好 🌍 | **中文** & café |');
  assert.ok(xml.includes('<w:tbl>'));
  assert.ok(xml.includes('w:tblHeader'));
  assert.ok(xml.includes('w:jc w:val="right"'));
  for (const text of ['名称', '你好 🌍', '中文', '&amp;', 'café']) assert.ok(xml.includes(text));
});

test('allows only safe hyperlink protocols and disables raw HTML', async () => {
  const { xml, rels } = await unpack('[web](https://example.com) [email](mailto:a@example.com) [bad](javascript:alert%281%29) [file](file:///C:/secret)\n\n<script>alert(1)</script>');
  assert.ok(rels.includes('https://example.com'));
  assert.ok(rels.includes('mailto:a@example.com'));
  assert.ok(!rels.includes('javascript:'));
  assert.ok(!rels.includes('file:///'));
  assert.ok(xml.includes('&lt;script&gt;'));
});

test('never fetches remote images or passes them to the resolver', async () => {
  const seen = [];
  const { zip, xml } = await unpack('![web](https://example.com/x.png) ![network](//example.com/x.png) ![local](./missing.png)', {
    resolveImage: async (src) => { seen.push(src); throw new Error('Missing'); },
  });
  assert.deepEqual(seen, ['./missing.png']);
  assert.ok(xml.includes('[web]') && xml.includes('[network]') && xml.includes('[local]'));
  assert.equal(Object.keys(zip.files).filter(name => name.startsWith('word/media/') && !name.endsWith('/')).length, 0);
});

test('embeds caller-provided local PNG and preserves alt text', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4N8AAAAASUVORK5CYII=', 'base64');
  const { zip, xml } = await unpack('![Pixel](./pixel.png)', {
    resolveImage: async () => ({ data: png, width: 1, height: 1 }),
  });
  assert.ok(xml.includes('<w:drawing>'));
  assert.ok(xml.includes('descr="Pixel"'));
  const media = Object.keys(zip.files).filter(name => name.startsWith('word/media/') && !name.endsWith('/'));
  assert.equal(media.length, 1);
  assert.deepEqual(await zip.file(media[0]).async('nodebuffer'), png);
});

test('invalid images fall back, formulas and Mermaid remain readable source', async () => {
  const { xml } = await unpack('![broken](broken.png)\n\n$x^2$\n\n```mermaid\ngraph TD\n A --> B\n```', {
    resolveImage: async () => ({ data: Buffer.from('not an image'), width: 10, height: 10 }),
  });
  assert.ok(xml.includes('[broken]'));
  assert.ok(xml.includes('$x^2$'));
  assert.ok(xml.includes('graph TD'));
  assert.ok(xml.includes('A --&gt; B'));
});

test('empty documents are valid and input must be a string', async () => {
  await unpack('');
  await assert.rejects(markdownToDocx(null), TypeError);
});

 test('Word tables preserve the same content-adaptive proportions as editor tables', async () => {
 const {xml}=await unpack('| ID | Type | Description |\n| --- | --- | --- |\n| 1 | bool | A considerably longer explanation that deserves more width |');
 const widths=[...xml.matchAll(/<w:gridCol w:w="(\d+)"/g)].map(match=>Number(match[1]));
 assert.equal(widths.length,3);assert(widths[2]>widths[0]*2);assert(widths[2]>widths[1]*2);assert.match(xml,/w:tblLayout w:type="fixed"/);
 });

test('Word tables beyond the adaptive sample column limit retain all cells without throwing',async()=>{
 const count=65,head=Array.from({length:count},(_,i)=>'Header'+i),data=Array.from({length:count},(_,i)=>'Value'+i);
 const {xml}=await unpack('| '+head.join(' | ')+' |\n| '+head.map(()=>'---').join(' | ')+' |\n| '+data.join(' | ')+' |');
 assert(xml.includes('Value64'));assert.equal((xml.match(/<w:tc>/g)||[]).length,130);assert.match(xml,/w:tblLayout w:type="autofit"/);
});


test('Word table total, grid and cell widths share compact sizing within page margins',async()=>{
 const short='| 文档 | 条目数 | 被阻塞 |\n|---|---|---|\n| FRS_HORN.md | 24 | 2 |';
 const long='| 名称 | 类型 | 说明 |\n|---|---|---|\n| LongIdentifier | bool | '+'Long explanation '.repeat(30)+' |';
 const totals=[];
 for(const markdown of [short,long]){const {xml}=await unpack(markdown);const total=Number(xml.match(/<w:tblW[^>]*w:w="(\d+)"/)[1]),grid=[...xml.matchAll(/<w:gridCol w:w="(\d+)"/g)].map(m=>Number(m[1])),cells=[...xml.matchAll(/<w:tcW[^>]*w:w="(\d+)"/g)].map(m=>Number(m[1]));
  assert(total>0&&total<=9026);assert.equal(grid.reduce((a,b)=>a+b,0),total);assert.deepEqual(cells,grid.concat(grid));assert.match(xml,/<w:pgSz[^>]*w:w="11906"/);totals.push(total);
 }assert(totals[0]<9026*.65);assert(totals[1]>totals[0]);assert.equal(totals[1],9026);
});
test('Word image tables retain page width instead of shrinking to alt text',async()=>{
 const {xml}=await unpack('| Image | ID |\n|---|---|\n| ![x](missing.png) | 1 |');assert.match(xml,/<w:tblW[^>]*w:w="9026"/);assert(xml.includes('[x]'));
});

test('Word moderate two-column text stays below full page width despite a long cell',async()=>{
 const {xml}=await unpack('| 字段 | 说明 |\n|---|---|\n| 状态 | A moderate explanation with enough characters to cross the previous full-width threshold. |');
 const total=Number(xml.match(/<w:tblW[^>]*w:w="(\d+)"/)[1]);
 assert(total>6000&&total<9026);assert(xml.includes('previous full-width threshold.'));
});

test('Word export includes East Asian default font and renders GFM task list checkboxes',async()=>{
 const {zip,xml}=await unpack('- [x] 已完成任务\n- [ ] 待办任务\n- [X] 大写勾选\n- [ ]\n\n1. [x] 有序项保持原样\n\n- > [x] 引用内不转换\n\n- **[x] 粗体不转换**\n\n[x] 普通段落不应替换');
 const styles=await zip.file('word/styles.xml').async('string');
 assert.match(styles,/w:eastAsia="Microsoft YaHei"/);
 assert.ok(xml.includes('☑ 已完成任务'));
 assert.ok(xml.includes('☐ 待办任务'));
 assert.ok(xml.includes('☑ 大写勾选'));
 assert.ok(xml.includes('>☐</w:t>'));
 assert.ok(xml.includes('[x] 有序项保持原样'));
 assert.ok(xml.includes('[x] 引用内不转换'));
 assert.ok(xml.includes('[x] 粗体不转换'));
 assert.ok(xml.includes('[x] 普通段落不应替换'));
 // Task paragraphs suppress bullet numbering so Word does not render double markers ("• ☑").
 const taskParagraph=xml.match(/<w:p\b[^>]*>(?:(?!<\/w:p>).)*☑ 已完成任务(?:(?!<\/w:p>).)*<\/w:p>/);
 assert(taskParagraph && !taskParagraph[0].includes('<w:numPr>'));
});
