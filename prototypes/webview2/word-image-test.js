'use strict';
const vm=require('node:vm'),assert=require('node:assert/strict'),JSZip=require('jszip');
async function main(){
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64');
 let calls=[],warnings=[];
 const c={TextEncoder,TextDecoder,Blob,Uint8Array,ArrayBuffer,DataView,AbortController,setTimeout,clearTimeout,btoa:s=>Buffer.from(s,'binary').toString('base64'),fetch:async url=>{calls.push(url);return new Response(png,{headers:{'content-type':'image/png'}});}};c.window=c;c.globalThis=c;vm.createContext(c);vm.runInContext(require('./word-build').build(),c);
 const opts={imageBase:'mddoc://doc/abc/123/',onWarning:w=>warnings.push(w)};
 const encoded=await c.MdDocWordExport.toBase64('![中文](images/a%20%23.png)',opts),zip=await JSZip.loadAsync(encoded,{base64:true});
 const media=Object.keys(zip.files).filter(n=>n.startsWith('word/media/')&&!zip.files[n].dir);assert.equal(media.length,1);assert.deepEqual(await zip.file(media[0]).async('nodebuffer'),png);
 const xml=await zip.file('word/document.xml').async('string'),rels=await zip.file('word/_rels/document.xml.rels').async('string');assert(xml.includes('cx="9525"'));assert(xml.includes('中文'));assert(rels.includes('relationships/image'));assert(rels.includes(media[0].slice(5)));assert.deepEqual(calls,['mddoc://doc/abc/123/images/a%20%23.png']);assert.equal(warnings.length,0);
 const originalFetch=c.fetch;const first=require('./word-image-fixtures').png(),second=require('./word-image-fixtures').png(2,1);
 calls=[];c.fetch=async url=>{calls.push(url);return new Response(url.endsWith('.jpg')?second:first,{headers:{'content-type':'image/png'}});};
 const pair=await JSZip.loadAsync(await c.MdDocWordExport.toBase64('![PNG RGB](<中文 空格 # 100%.png>)\n\n![JPEG RGB](color.jpg)',opts),{base64:true});
 const pairMedia=Object.keys(pair.files).filter(n=>n.startsWith('word/media/')&&!pair.files[n].dir);assert.equal(pairMedia.length,2);
 const pairBytes=await Promise.all(pairMedia.map(n=>pair.file(n).async('nodebuffer')));assert(pairBytes.some(b=>b.equals(first)));assert(pairBytes.some(b=>b.equals(second)));
 const pairXml=await pair.file('word/document.xml').async('string');assert.equal((pairXml.match(/<w:drawing>/g)||[]).length,2);assert(!pairXml.includes('[PNG RGB]'));assert.equal(warnings.length,0);
 assert.deepEqual(calls,['mddoc://doc/abc/123/'+encodeURIComponent('中文 空格 # 100%.png'),'mddoc://doc/abc/123/color.jpg']);c.fetch=originalFetch;
 calls=[];await c.MdDocWordExport.toBase64('![a](../secret.png) ![b](https://example.com/p.png) ![c](file:///C:/a.png) ![d](%252e%252e/a.png)',opts);assert.equal(calls.length,0);assert(warnings.length>=3);
 calls=[];warnings=[];await c.MdDocWordExport.toBase64(Array(34).fill('![x](a.png)').join('\n'),opts);assert.equal(calls.length,32);assert.equal(warnings.length,2);
 c.fetch=async()=>new Response(new Uint8Array(4*1024*1024+1),{headers:{'content-type':'image/png'}});warnings=[];const bad=await JSZip.loadAsync(await c.MdDocWordExport.toBase64('![alt](big.png)',opts),{base64:true});assert(warnings.length);assert((await bad.file('word/document.xml').async('string')).includes('[alt]'));
 const plain='# heading\n\n**bold**';const actual=await JSZip.loadAsync(await c.MdDocWordExport.toBase64(plain),{base64:true}),stable=await JSZip.loadAsync(await require('../../src/export-docx').markdownToDocx(plain));assert.equal(await actual.file('word/document.xml').async('string'),await stable.file('word/document.xml').async('string'));
 console.log('PASS Word PNG bytes, dimensions, relationship, Unicode alt, safe URL, no remote/path access, count/byte warning and no-image equivalence.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
