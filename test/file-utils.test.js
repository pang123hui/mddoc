'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {inside,decodeDocument,encodeDocument,imagePath,atomicWrite,atomicWriteAsync}=require('../src/file-utils');
test('UTF-8 BOM and CRLF exact no-op roundtrip',()=>{const bytes=Buffer.from('\ufeff# 中文\r\n\r\n**text**\r\n');const p=decodeDocument(bytes);assert.deepEqual(encodeDocument(p.text,p),bytes);});
test('rejects binary and invalid UTF-8',()=>{assert.throws(()=>decodeDocument(Buffer.from([0,1])));assert.throws(()=>decodeDocument(Buffer.from([255,254])));});
test('path containment rejects traversal and sibling prefix',()=>{assert.equal(inside('C:\\docs','C:\\docs\\a.png'),true);assert.equal(inside('C:\\docs','C:\\docs2\\a.png'),false);assert.equal(inside('C:\\docs','C:\\x'),false);});
test('image capability rejects remote, UNC, absolute, encoded traversal and scripts',()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'mddoc-images-'));fs.writeFileSync(path.join(root,'x.png'),'image');for(const p of ['https://example.com/a.png','\\\\server\\a.png','C:\\a.png','../a.png','%2e%2e%2fa.png','file:///a.png','x.svg','x.png:stream'])assert.throws(()=>imagePath(root,p));assert.equal(imagePath(root,'x.png'),fs.realpathSync(path.join(root,'x.png')));});
test('atomic save creates previous-version backup',()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'mddoc-save-'));const file=path.join(root,'a.md');atomicWrite(file,'first');atomicWrite(file,'second',true);assert.equal(fs.readFileSync(file,'utf8'),'second');assert.equal(fs.readFileSync(file+'.bak','utf8'),'first');assert.deepEqual(fs.readdirSync(root).sort(),['a.md','a.md.bak']);});
test('atomicWriteAsync replaces target cleanly and cleans temp without touching target when aborted',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mddoc-async-save-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'recovery.json');
 assert.equal(await atomicWriteAsync(file,'{"v":1}'),true);
 assert.equal(fs.readFileSync(file,'utf8'),'{"v":1}');
 assert.equal(await atomicWriteAsync(file,'{"v":2}',{shouldAbort:()=>true}),false);
 assert.equal(fs.readFileSync(file,'utf8'),'{"v":1}');
 assert.deepEqual(fs.readdirSync(root),['recovery.json']);
});
