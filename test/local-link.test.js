'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {resolveLocalLink}=require('../src/local-link');
const output=path.resolve(__dirname,'../test-output');fs.mkdirSync(output,{recursive:true});
function fixture(){
 const dir=fs.mkdtempSync(path.join(output,'links-')),repo=path.join(dir,'repo'),cases=path.join(repo,'工单'),docs=path.join(repo,'Project');
 fs.mkdirSync(cases,{recursive:true});fs.mkdirSync(docs);
 fs.mkdirSync(path.join(repo,'.git'));
 const source=path.join(cases,'README.md'),md=path.join(docs,'测试 版本 #1.md'),html=path.join(cases,'报告 #1.HTML');
 for(const name of [source,md,html,path.join(dir,'outside.md'),path.join(cases,'not.exe')])fs.writeFileSync(name,'fixture');
 return {dir,repo,cases,docs,source:fs.realpathSync.native(source),md:fs.realpathSync.native(md),html:fs.realpathSync.native(html)};
}
test('validates sibling and parent links inside checkout, decodes once, retains Unicode and case',()=>{
 const f=fixture();
 const name='测试 版本 #1.md';
 assert.deepEqual(resolveLocalLink(f.source,'../Project/'+encodeURIComponent(name)),{kind:'markdown',target:f.md});
 assert.deepEqual(resolveLocalLink(f.source,'./报告%20%231.HTML'),{kind:'html',target:f.html});
 assert.deepEqual(resolveLocalLink(f.source,'%2e%2e/Project/'+encodeURIComponent(name)),{kind:'markdown',target:f.md});
 const pct=path.join(f.cases,'报告%20.htm');fs.writeFileSync(pct,'literal %20');
 assert.equal(resolveLocalLink(f.source,'报告%2520.htm').target,fs.realpathSync.native(pct));
});
test('blocks nonlocal and unsafe Windows path forms before file lookup',()=>{
 const f=fixture();
 for(const href of ['https://example.com/a.md','javascript:x.md','file:///C:/a.md','C:/a.md','/a.md','//server/share/a.md',
  '\\\\server\\share\\a.md','C:a.md','x.md::$DATA','a%3astream.md','%2Fa.md','sub%2fa.md','sub%5ca.md',
  'x%3fy.md','x.md?q=y','x.md#part','x%00.md','x%GG.md','x%FF.md','a. /test.md','a./test.md','a /test.md',
  'PRN.md','cOn.abc.md','NUL%20.abc.md','LPT².md','CONIN$.md','COM4/abc.md','.GiT/a.md','not.exe','x.json','x.html.lnk',
  'a'.repeat(4097), 'a/'.repeat(65)+'b.md','a//b.md'])assert.throws(()=>resolveLocalLink(f.source,href),/仅支持/,href);
});
test('requires saved source, an existing plain target and nearest checkout scope',()=>{
 const f=fixture();
 assert.throws(()=>resolveLocalLink(null,'ok.md'),/先打开/);
 assert.throws(()=>resolveLocalLink(f.source,'../../outside.md'),/越出/);
 assert.throws(()=>resolveLocalLink(f.source,'../../repo/工单/README.md'),/越出/);
 assert.throws(()=>resolveLocalLink(f.source,'absent.md'),/找不到链接目标/);
 fs.mkdirSync(path.join(f.cases,'folder.md'));assert.throws(()=>resolveLocalLink(f.source,'folder.md'),/不受支持/);
 fs.writeFileSync(path.join(f.cases,'.git'),'gitdir: ../wktree\n');
 assert.throws(()=>resolveLocalLink(f.source,'../Project/'+encodeURIComponent(path.basename(f.md))),/越出/);
 assert.equal(resolveLocalLink(f.source,'README.md').target,f.source);
 const nested=path.join(f.cases,'nested');fs.mkdirSync(nested);fs.writeFileSync(path.join(nested,'.git'),'gitdir: elsewhere');
 fs.writeFileSync(path.join(nested,'other.md'),'other checkout');
 assert.throws(()=>resolveLocalLink(f.source,'nested/other.md'),/不受支持/);
});
test('rejects directory reparse points inside and outside checkout, and hardlinked documents',()=>{
 const f=fixture(),junction=process.platform==='win32'?'junction':'dir';
 fs.symlinkSync(f.docs,path.join(f.cases,'internal-junction'),junction);
 fs.symlinkSync(f.dir,path.join(f.cases,'external-junction'),junction);
 for(const href of ['internal-junction/'+encodeURIComponent(path.basename(f.md)),'external-junction/outside.md'])
  assert.throws(()=>resolveLocalLink(f.source,href),/不受支持/);
 fs.linkSync(f.md,path.join(f.cases,'linked.md'));
 assert.throws(()=>resolveLocalLink(f.source,'linked.md'),/不受支持/);
});
