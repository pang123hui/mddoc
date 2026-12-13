'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), {randomUUID} = require('node:crypto');
const asar = require('@electron/asar'), JSZip = require('jszip');
const stage = require('../scripts/pack-stage-manifest');
function write(root, name, bytes) { const file=path.join(root,name); fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file,bytes); }
async function zipRuntime(runtime, name) {
  const zip=new JSZip();
  for(const item of stage.inventory(path.join(runtime,'win-unpacked'))) if(item.type==='file') zip.file(item.path,fs.readFileSync(path.join(runtime,'win-unpacked',item.path)));
  fs.writeFileSync(path.join(runtime,name),await zip.generateAsync({type:'nodebuffer'}));
}
async function fixture(t, {electronLanguages}={}) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'mddoc-stage-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const name of stage.INPUTS)write(root,name,'fixture: '+name);
  const pkg={name:'mddoc',version:'0.3.17',main:'src/main.js',author:'pang hui',license:'MIT',dependencies:{},build:{files:['src/**/*','package.json'],extraFiles:[], ...(electronLanguages?{electronLanguages}:{})}};
  write(root,'package.json',JSON.stringify(pkg)); write(root,'src/main.js','module.exports = 1;'); write(root,'src/ui/vendor/asset.js','vendor asset');
  const exe=Buffer.alloc(64); exe.write('MZ'); write(root,'node_modules/electron/dist/electron.exe',exe); write(root,'node_modules/electron/dist/LICENSE','electron license'); write(root,'node_modules/electron/dist/version','45.2.3'); write(root,'node_modules/electron/dist/resources/default_app.asar','default app');
  const id='pack-'+randomUUID(), runtime=path.join(stage.stagePath(root,id),'runtime');
  write(runtime,'win-unpacked/MdDoc.exe',exe); write(runtime,'win-unpacked/LICENSE.electron.txt','electron license');
  for(const locale of ['en-US','zh-CN','fr']) {
    write(root,'node_modules/electron/dist/locales/'+locale+'.pak','locale '+locale);
    if(!electronLanguages||electronLanguages.includes(locale))write(runtime,'win-unpacked/locales/'+locale+'.pak','locale '+locale);
  }
  for(const name of ['README.md','CHANGELOG.md','LICENSE','THIRD-PARTY-NOTICES.txt'])write(runtime,'win-unpacked/'+name,fs.readFileSync(path.join(root,name)));
  const app=path.join(root,'fixture-app'); fs.cpSync(path.join(root,'src'),path.join(app,'src'),{recursive:true}); write(app,'package.json',JSON.stringify(pkg));
  fs.mkdirSync(path.join(runtime,'win-unpacked/resources'),{recursive:true});
  await asar.createPackage(app,path.join(runtime,'win-unpacked/resources/app.asar'));
  const zipName='MdDoc-0.3.17-Windows-x64.zip'; await zipRuntime(runtime,zipName);
  const before=stage.captureInputs(root); await stage.createStageManifest(root,id,before);
  return {root,id,runtime,zipName,before,app};
}
test('complete stage verifies, preserves artifact inventory when consumed, and refuses reuse',async t=>{
  const f=await fixture(t), result=await stage.verifyStage(f.root,f.id);
  assert.equal(result.manifest.status,'built'); assert.equal(result.runtime,f.runtime);
  const manifest=fs.readFileSync(path.join(result.stage,'manifest.json'));
  stage.markConsumed(f.root,f.id);
  assert.deepEqual(fs.readFileSync(path.join(result.stage,'manifest.json')),manifest);
  await assert.rejects(stage.verifyStage(f.root,f.id),/consumed/);
});
test('selector rejects arbitrary paths and malformed IDs',()=>{
  for(const id of ['../pack-abc','C:\\tmp','pack-123','pack-'+randomUUID()+'/runtime','PACK-'+randomUUID()])assert.throws(()=>stage.stagePath(os.tmpdir(),id),/selector/);
});
test('input identity ignores unrelated private/untracked paths but covers newly added product source',async t=>{
  const f=await fixture(t);
  write(f.root,'scripts/release-benchmark-owned-process/private.txt','private'); write(f.root,'private.md','private');
  assert.deepEqual(stage.captureInputs(f.root),f.before);
  write(f.root,'src/new-feature.js','new source');
  await assert.rejects(stage.verifyStage(f.root,f.id),/stale/);
});
test('same-version changed source and deleted source invalidate stage',async t=>{
  const f=await fixture(t); write(f.root,'src/main.js','different');
  await assert.rejects(stage.verifyStage(f.root,f.id),/stale/);
  fs.unlinkSync(path.join(f.root,'src/main.js'));
  await assert.rejects(stage.verifyStage(f.root,f.id),/stale/);
});
test('generated resources are bound separately from source inputs',async t=>{
  const f=await fixture(t); write(f.root,'src/ui/vendor/asset.js','changed');
  assert.deepEqual(stage.captureInputs(f.root),f.before);
  await assert.rejects(stage.verifyStage(f.root,f.id),/vendor changed/);
});
test('tampered runtime and ZIP fail inventory validation',async t=>{
  const f=await fixture(t); write(f.runtime,'win-unpacked/MdDoc.exe','tampered');
  await assert.rejects(stage.verifyStage(f.root,f.id),/inventory\/hash/);
});
test('unknown control entry and incomplete stage are rejected',async t=>{
  const f=await fixture(t); write(path.dirname(f.runtime),'unexpected.txt','x');
  await assert.rejects(stage.verifyStage(f.root,f.id),/Unknown/);
  fs.unlinkSync(path.join(path.dirname(f.runtime),'unexpected.txt')); fs.unlinkSync(path.join(path.dirname(f.runtime),'manifest.json'));
  await assert.rejects(stage.verifyStage(f.root,f.id),/incomplete/);
});
test('stage provenance and status are validated',async t=>{
  const f=await fixture(t), file=path.join(path.dirname(f.runtime),'manifest.json'), original=JSON.parse(fs.readFileSync(file));
  for(const patch of [{schema:2},{status:'tested'},{root:'different'},{platform:'other'},{arch:'other'},{version:'0.3.16'},{id:'pack-'+randomUUID()}]) {
    fs.writeFileSync(file,JSON.stringify({...original,...patch}));
    await assert.rejects(stage.verifyStage(f.root,f.id),/provenance/);
  }
});
test('ASAR source mismatch fails even when ZIP was rebuilt to match runtime',async t=>{
  const f=await fixture(t); write(f.app,'src/main.js','different bundled source');
  await asar.createPackage(f.app,path.join(f.runtime,'win-unpacked/resources/app.asar')); await zipRuntime(f.runtime,f.zipName);
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,JSON.parse(fs.readFileSync(path.join(f.root,'package.json')))),/ASAR source mismatch/);
});
test('ASAR metadata mismatch is rejected',async t=>{
  const f=await fixture(t), pkg=JSON.parse(fs.readFileSync(path.join(f.root,'package.json')));
  write(f.app,'package.json',JSON.stringify({...pkg,version:'0.1.0'})); await asar.createPackage(f.app,path.join(f.runtime,'win-unpacked/resources/app.asar'));
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,pkg),/metadata mismatch/);
});
test('ZIP mismatch and data entries are rejected',async t=>{
  const f=await fixture(t), pkg=JSON.parse(fs.readFileSync(path.join(f.root,'package.json')));
  const zip=await JSZip.loadAsync(fs.readFileSync(path.join(f.runtime,f.zipName))); zip.file('README.md','wrong');
  fs.writeFileSync(path.join(f.runtime,f.zipName),await zip.generateAsync({type:'nodebuffer'}));
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,pkg),/ZIP does not match/);
  zip.file('README.md',fs.readFileSync(path.join(f.root,'README.md'))); zip.file('data/private.json','private'); fs.writeFileSync(path.join(f.runtime,f.zipName),await zip.generateAsync({type:'nodebuffer'}));
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,pkg),/data-containing/);
});
test('electron locale pruning mirrors the locked builder and keeps all when nothing matches',()=>{
  const paths=['locales','locales/en-US.pak','locales/zh-CN.pak','locales/fr.pak','locales/en-GB.pak','dxcompiler.dll'];
  assert.deepEqual(stage.keptElectronPayload(paths,['zh-CN','en-US']).sort(),['dxcompiler.dll','locales','locales/en-US.pak','locales/zh-CN.pak'].sort());
  assert.deepEqual(stage.keptElectronPayload(paths,['en']).sort(),['dxcompiler.dll','locales','locales/en-US.pak','locales/en-GB.pak'].sort());
  assert.deepEqual(stage.keptElectronPayload(paths,[]),paths);
  assert.deepEqual(stage.keptElectronPayload(paths,['xx-YY']),paths);
});
test('configured electronLanguages are required in staged payload and unexpected locales fail',async t=>{
  const f=await fixture(t,{electronLanguages:['zh-CN','en-US']});
  assert(fs.existsSync(path.join(f.runtime,'win-unpacked/locales/zh-CN.pak')));
  assert(!fs.existsSync(path.join(f.runtime,'win-unpacked/locales/fr.pak')));
  await stage.verifyStage(f.root,f.id);
  const pkg=JSON.parse(fs.readFileSync(path.join(f.root,'package.json')));
  write(f.runtime,'win-unpacked/locales/fr.pak','locale fr');
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,pkg),/Unknown or missing runtime/);
  fs.unlinkSync(path.join(f.runtime,'win-unpacked/locales/fr.pak'));
  fs.unlinkSync(path.join(f.runtime,'win-unpacked/locales/zh-CN.pak'));
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,pkg),/Unknown or missing runtime/);
});
test('unknown runtime files and adjacent data are rejected',async t=>{
  const f=await fixture(t), pkg=JSON.parse(fs.readFileSync(path.join(f.root,'package.json')));
  write(f.runtime,'win-unpacked/unknown.txt','unknown');
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,pkg),/Unknown or missing runtime/);
  fs.unlinkSync(path.join(f.runtime,'win-unpacked/unknown.txt')); write(f.runtime,'win-unpacked/data/preferences.json','private');
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,pkg),/must not contain data/);
});
test('input changes before completion do not write a completion manifest',async t=>{
  const f=await fixture(t); fs.unlinkSync(path.join(path.dirname(f.runtime),'manifest.json')); write(f.root,'README.md','new readme');
  await assert.rejects(stage.createStageManifest(f.root,f.id,f.before),/changed during build/);
  assert.equal(fs.existsSync(path.join(path.dirname(f.runtime),'manifest.json')),false);
});
test('linked stage ancestor, runtime and input junctions are rejected',{skip:process.platform!=='win32'},async t=>{
  const f=await fixture(t), other=path.join(f.root,'other'); fs.mkdirSync(other);
  const id='pack-'+randomUUID(); fs.symlinkSync(path.dirname(f.runtime),path.join(f.root,'test-output',id),'junction');
  assert.throws(()=>stage.stagePath(f.root,id),/Linked/);
  fs.symlinkSync(other,path.join(f.runtime,'link'),'junction');
  await assert.rejects(stage.verifyStage(f.root,f.id),/linked/);
  fs.symlinkSync(other,path.join(f.root,'src/linked'),'junction');
  assert.throws(()=>stage.captureInputs(f.root),/linked/);
});

test('activation final verification permits preserved extras but rejects artifact changes',async t=>{
  const f=await fixture(t), candidate=await stage.verifyStage(f.root,f.id);
  write(f.runtime,'win-unpacked/data/private.json','private');
  assert.equal(stage.verifyArtifactFiles(f.root,f.runtime,candidate.manifest),true);
  write(f.runtime,'win-unpacked/README.md','tampered');
  assert.throws(()=>stage.verifyArtifactFiles(f.root,f.runtime,candidate.manifest),/artifact changed/);
});
test('explicit inputs changed during read are rejected',async t=>{
  const f=await fixture(t), original=fs.readSync, open=fs.openSync, target=path.join(f.root,'README.md'); let changed=false,targetFd;
  // Bind injection to the actual target open, not rounded platform inode numbers.
  fs.openSync=function(file,...args){const fd=open(file,...args);if(file===target)targetFd=fd;return fd;};
  fs.readSync=function(fd,...args) { const count=original(fd,...args); if(!changed && fd===targetFd) { changed=true; fs.appendFileSync(target,'changed during read'); } return count; };
  try { assert.throws(()=>stage.captureInputs(f.root),/changed while hashing/); assert.equal(changed,true); }
  finally { fs.readSync=original;fs.openSync=open; }
});
test('ZIP duplicate and uncompressed-size abuse are rejected before inflation',async()=>{
  const zip=new JSZip(); zip.file('a','x'); zip.file('b','x');
  const bytes=await zip.generateAsync({type:'nodebuffer'}), files=[{path:'a',size:1},{path:'b',size:1}];
  stage.validateZipEnvelope(bytes,files);
  const duplicate=Buffer.from(bytes), bomb=Buffer.from(bytes);
  let first=true;
  for(let offset=0;offset<bytes.length-46;offset++) if(bytes.readUInt32LE(offset)===0x02014b50) {
    const local=bytes.readUInt32LE(offset+42);
    if(first) { bomb.writeUInt32LE(0xfffffffe,offset+24); first=false; }
    else { duplicate[offset+46]=97; duplicate[local+30]=97; }
  }
  assert.throws(()=>stage.validateZipEnvelope(duplicate,files),/Duplicate/);
  assert.throws(()=>stage.validateZipEnvelope(bomb,files),/does not match/);
});

test('case-colliding directory inventories fail closed without opening either file',()=>{
  const original=fs.readdirSync;
  fs.readdirSync=()=>['collision','COLLISION'];
  try { assert.throws(()=>stage.inventory(os.tmpdir()),/Case-colliding/); }
  finally { fs.readdirSync=original; }
});
test('bounded streaming read rejects oversized files before allocation',async t=>{
  const f=await fixture(t);
  assert.throws(()=>stage.readStable(path.join(f.root,'README.md'),1,true),/oversized/);
});

test('locked electron-builder excludes TypeScript declarations from application sources',()=>{
  assert.equal(require('electron-builder/package.json').version,'26.18.0');
  assert.equal(require('app-builder-lib/package.json').version,'26.18.0');
  assert.ok(require('app-builder-lib/out/fileMatcher').excludedExts.split(',').includes('d.ts'));
});
async function declarationFixture(t) {
  const f=await fixture(t);
  // Match the builder's case-sensitive *.d.ts default, not all TypeScript-like
  // names or files that merely contain the suffix in their basename.
  for(const name of ['src/types.d.ts','src/ui/vendor/nested/types.d.ts'])write(f.root,name,'declare const value: string;');
  for(const name of ['src/types.d.ts.js','src/types.d.cts','src/upper.D.TS']) {
    write(f.root,name,'runtime-neighbor: '+name); write(f.app,name,'runtime-neighbor: '+name);
  }
  await asar.createPackage(f.app,path.join(f.runtime,'win-unpacked/resources/app.asar'));
  await zipRuntime(f.runtime,f.zipName);
  return {...f,pkg:JSON.parse(fs.readFileSync(path.join(f.root,'package.json')))};
}
test('builder-omitted source and vendor declarations pass without dropping runtime neighbors',async t=>{
  const f=await declarationFixture(t);
  await stage.verifyArtifacts(f.root,f.runtime,f.pkg);
});
test('declaration exclusion still rejects a missing implementation file',async t=>{
  const f=await declarationFixture(t);
  fs.unlinkSync(path.join(f.app,'src/types.d.ts.js'));
  await asar.createPackage(f.app,path.join(f.runtime,'win-unpacked/resources/app.asar'));
  await zipRuntime(f.runtime,f.zipName);
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,f.pkg),/ASAR source inventory mismatch/);
});
test('unexpected declarations inside ASAR are rejected rather than silently ignored',async t=>{
  const f=await declarationFixture(t);
  write(f.app,'src/types.d.ts','declare const value: string;');
  await asar.createPackage(f.app,path.join(f.runtime,'win-unpacked/resources/app.asar'));
  await zipRuntime(f.runtime,f.zipName);
  await assert.rejects(stage.verifyArtifacts(f.root,f.runtime,f.pkg),/ASAR source inventory mismatch/);
});
test('omitted declarations remain bound to candidate inputs and generated vendor identity',async t=>{
  const f=await declarationFixture(t);
  fs.unlinkSync(path.join(path.dirname(f.runtime),'manifest.json'));
  await stage.createStageManifest(f.root,f.id,stage.captureInputs(f.root));
  write(f.root,'src/types.d.ts','changed source declaration');
  await assert.rejects(stage.verifyStage(f.root,f.id),/stale/);
  write(f.root,'src/types.d.ts','declare const value: string;');
  write(f.root,'src/ui/vendor/nested/types.d.ts','changed vendor declaration');
  await assert.rejects(stage.verifyStage(f.root,f.id),/vendor changed/);
});