'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {imageReferences,relativeImage,prepareCopy,writeCopy,MAX_IMAGES,MAX_TOTAL} = require('../src/copy-document');
// Synthetic fixtures intentionally retained under test-output for diagnosis.
function fixture(text='![图](assets/a.png)\n') {
  const base=fs.mkdtempSync(path.join(path.resolve(__dirname,'../test-output'),'document-copy-unit-'));
  const source=path.join(base,'source'),dest=path.join(base,'destination'),trash=path.join(base,'quarantine');
  for(const p of [source,dest,trash])fs.mkdirSync(p);
  fs.mkdirSync(path.join(source,'assets'));fs.writeFileSync(path.join(source,'assets/a.png'),Buffer.from('synthetic image bytes'));
  const document={path:path.join(source,'文档.md'),text,bom:true,eol:'\r\n'};
  fs.writeFileSync(document.path,'original disk content');
  const dispose=async folder=>fs.renameSync(folder,path.join(trash,path.basename(folder)));
  return {base,source,dest,trash,document,dispose};
}
test('token parsing: references, escaped paths, HTML entities, callouts, code and raw HTML exclusions',()=>{
 const text='![inline](<assets/空 格%23.png>)\n\n![escaped](assets/a\\(1\\).png)\n\n![reference][ref]\n\n:::callout !\n![inside][ref]\n:::\n\n[ref]: assets/a.png\n\n`![fake](secret.png)`\n\n```md\n![fake](secret.png)\n<img src="secret.png">\n```\n\n    ![indent](secret.png)\n\n<!-- <img src="secret.png"> -->\n<script>"<img src=secret.png>"</script>\n\n<img src="assets/a&amp;b.png" title=">">\n\n<pre><img src="secret.png"></pre>\n\n<img src="https://example.invalid/a.png">';
 const result=imageReferences(text);
 assert.deepEqual(result.refs,['assets/%E7%A9%BA%20%E6%A0%BC%23.png','assets/a(1).png','assets/a.png','assets/a.png','assets/a&b.png']);
 assert.equal(result.remoteCount,1);
});
test('URL and Windows path handling decode once and preserve encoded filename punctuation',()=>{
 assert.equal(relativeImage('assets/%E4%B8%AD%20%23.png?download=1#view'),path.join('assets','中 #.png'));
 assert.equal(relativeImage('assets/100%2523.png'),path.join('assets','100%23.png'));
 for(const name of ['../a.png','assets/../a.png','%2e%2e/a.png','/a.png','C:/a.png','file:///a.png','\\\\server\\a.png','assets/a.png:secret','assets/CON.png','assets/a. /b.png','assets/%00.png','assets/%GG.png'])assert.throws(()=>relativeImage(name),name);
});
test('HTML URL whitespace follows browser preprocessing without trimming encoded filename spaces',()=>{
 const parsed=imageReferences('<img src=" a.png "><img src="a&#9;.png"><img src="a&#10;.png"><img src=" a.png"><img src="%20a.png"><img src=" https://example.invalid/a.png ">');
 assert.deepEqual(parsed.refs,['a.png','a.png','a.png','a.png','%20a.png']);assert.equal(parsed.remoteCount,1);
 assert.equal(relativeImage('%20a.png'),' a.png');
 const f=fixture('<img src=" assets/a.png ">');
 fs.mkdirSync(path.join(f.source,' assets'));fs.writeFileSync(path.join(f.source,' assets/a.png'),'must not copy this different file');
 assert.equal(prepareCopy(f.document).images[0].relative,path.join('assets','a.png'));
});
test('additional Windows device names never become image files',()=>{
 for(const name of ['COM¹.png','LPT².png','CONIN$.png','CONOUT$.jpg'])assert.throws(()=>relativeImage('assets/'+name),/Windows 文件名/);
});
test('responsive HTML image references are explicitly rejected, not silently omitted',()=>{
 for(const html of ['<img src="a.png" srcset="b.png 2x">','<picture><img src="a.png"></picture>','<source srcset="b.png 2x">'])assert.throws(()=>imageReferences(html),/暂不支持/);
 assert.deepEqual(imageReferences('`<img srcset="private.png">`').refs,[]);
});
test('missing and permission failures explain the relative image in Chinese',()=>{
 const f=fixture('![](assets/missing.png)');
 assert.throws(()=>prepareCopy(f.document),e=>e.message.includes('assets/missing.png')&&e.message.includes('不存在')&&e.cause.code==='ENOENT');
 const open=fs.openSync;fs.openSync=function(file,...args){if(file===path.join(f.source,'assets/a.png')){const e=Error('synthetic access denied');e.code='EACCES';throw e;}return open.call(this,file,...args);};
 try{assert.throws(()=>prepareCopy({...f.document,text:'![](assets/a.png)'}),e=>e.message.includes('assets/a.png')&&e.message.includes('没有读取图片的权限')&&e.cause.code==='EACCES');}finally{fs.openSync=open;}
});
test('copy exact BOM/CRLF snapshot, unique references only, preserve source and omit unrelated files',async()=>{
 const f=fixture('![图](assets/a.png)\n![again](assets/a.png#part)\n');
 fs.writeFileSync(path.join(f.source,'assets/private.png'),'private unreferenced');
 const before=JSON.stringify(f.document),original=fs.readFileSync(f.document.path);
 const plan=prepareCopy(f.document),r=await writeCopy(plan,f.dest,{trash:f.dispose});
 assert.equal(r.imageCount,1);assert.deepEqual(fs.readFileSync(r.documentPath),Buffer.from('\ufeff'+f.document.text.replace(/\n/g,'\r\n')));
 assert.deepEqual(fs.readFileSync(path.join(r.directory,'assets/a.png')),fs.readFileSync(path.join(f.source,'assets/a.png')));
 assert.deepEqual(fs.readdirSync(path.join(r.directory,'assets')),['a.png']);
 assert.equal(JSON.stringify(f.document),before);assert.deepEqual(fs.readFileSync(f.document.path),original);
 await assert.rejects(writeCopy(plan,f.dest,{trash:f.dispose}),/已存在/);
 assert.deepEqual(fs.readFileSync(f.document.path),original);
});
test('missing, unsupported, directory, hardlink and junction images fail before writing',()=>{
 const f=fixture();
 for(const ref of ['assets/missing.png','assets/a.svg','../outside.png','file:///C:/secret.png'])assert.throws(()=>prepareCopy({...f.document,text:`![x](${ref})`}),ref);
 fs.mkdirSync(path.join(f.source,'assets/folder.png'));
 assert.throws(()=>prepareCopy({...f.document,text:'![](assets/folder.png)'}),/普通文件/);
 fs.linkSync(path.join(f.source,'assets/a.png'),path.join(f.source,'assets/hard.png'));
 assert.throws(()=>prepareCopy({...f.document,text:'![](assets/hard.png)'}),/硬链接/);
 fs.symlinkSync(f.trash,path.join(f.source,'linked'),'junction');
 assert.throws(()=>prepareCopy({...f.document,text:'![](linked/a.png)'}),/链接/);
 assert.deepEqual(fs.readdirSync(f.dest),[]);
});
test('unsaved local references fail; unsaved plain or embedded/remote document can copy',async()=>{
 const f=fixture();assert.throws(()=>prepareCopy({text:'![](a.png)',path:null}),/尚未保存/);
 const plan=prepareCopy({text:'![remote](https://example.invalid/a.png)\n![embedded](data:image/png;base64,YQ==)',path:null});
 const r=await writeCopy(plan,f.dest,{trash:f.dispose});assert.equal(r.imageCount,0);assert.equal(r.remoteCount,1);
});
test('nested destinations and symlink destination fail without writes',async()=>{
 const f=fixture(),plan=prepareCopy(f.document);
 await assert.rejects(writeCopy(plan,f.source,{trash:f.dispose}),/互相包含/);
 const linked=path.join(f.base,'linked');fs.symlinkSync(f.dest,linked,'junction');
 await assert.rejects(writeCopy(plan,linked,{trash:f.dispose}),/目录链接/);
 assert.deepEqual(fs.readdirSync(f.dest),[]);
});
test('failure after first file recovers only owned new directory; source unchanged',async()=>{
 const f=fixture(),plan=prepareCopy(f.document),before=fs.readFileSync(f.document.path);
 await assert.rejects(writeCopy(plan,f.dest,{trash:f.dispose,checkpoint:stage=>{if(stage==='written')throw Error('injected disk failure');}}),/新建的副本已移至回收站/);
 assert.deepEqual(fs.readdirSync(f.dest),[]);assert.equal(fs.readdirSync(f.trash).length,1);
 assert.deepEqual(fs.readFileSync(f.document.path),before);
});
test('external contents or replacement in owned directory are preserved on rollback',async()=>{
 const f=fixture(),plan=prepareCopy(f.document);let result;
 await assert.rejects(writeCopy(plan,f.dest,{trash:f.dispose,checkpoint:(stage,file)=>{if(stage==='created'){result=file;fs.writeFileSync(path.join(file,'other-user.txt'),'keep');throw Error('injected external interference');}}}),/未清理/);
 assert.equal(fs.readFileSync(path.join(result,'other-user.txt'),'utf8'),'keep');assert.deepEqual(fs.readdirSync(f.trash),[]);
});
test('source changes after preflight fail transaction and never write altered bytes',async()=>{
 const f=fixture(),plan=prepareCopy(f.document);
 await assert.rejects(writeCopy(plan,f.dest,{trash:f.dispose,checkpoint:stage=>{if(stage==='created')fs.writeFileSync(path.join(f.source,'assets/a.png'),'changed');}}),/发生改变/);
 assert.deepEqual(fs.readdirSync(f.dest),[]);
});
test('case-colliding references are rejected rather than silently dropped',()=>{
 const f=fixture('![](assets/a.png)\n![](assets/A.png)');
 assert.throws(()=>prepareCopy(f.document),/大小写/);
});
test('replaced destination parent is rejected before creating anything through a junction',async()=>{
 const f=fixture(),plan=prepareCopy(f.document),moved=f.dest+'-moved';
 await assert.rejects(writeCopy(plan,f.dest,{trash:f.dispose,checkpoint:stage=>{if(stage==='prepared'){fs.renameSync(f.dest,moved);fs.symlinkSync(f.trash,f.dest,'junction');}}}),/发生改变/);
 assert.deepEqual(fs.readdirSync(f.trash),[]);assert.deepEqual(fs.readdirSync(moved),[]);
});
test('count and per-file/aggregate size limits are bounded',()=>{
 const f=fixture();
 fs.writeFileSync(path.join(f.source,'assets/large.png'),'');fs.truncateSync(path.join(f.source,'assets/large.png'),24*1024*1024+1);
 assert.throws(()=>prepareCopy({...f.document,text:'![](assets/large.png)'}),/24 MB/);
 let text='';for(let i=0;i<=MAX_IMAGES;i++){fs.writeFileSync(path.join(f.source,`assets/${i}.png`),'x');text+=`![](assets/${i}.png)\n`;}
 assert.throws(()=>prepareCopy({...f.document,text}),/256/);
 let large='';for(let i=0;i<6;i++){const file=path.join(f.source,`assets/total-${i}.png`);fs.writeFileSync(file,'');fs.truncateSync(file,24*1024*1024);large+=`![](assets/total-${i}.png)\n`;}
 assert.throws(()=>prepareCopy({...f.document,text:large}),/大小限制/);
 assert.equal(MAX_TOTAL,128*1024*1024);
});
