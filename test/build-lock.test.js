'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { acquireBuildLock, releaseBuildLock, TOKEN_ENV } = require('../scripts/build-lock');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-build-lock-'));
const cleanEnv = () => { const env = { ...process.env }; for(const key of Object.keys(env))if(key.toUpperCase()===TOKEN_ENV)delete env[key]; return env; };
const lockPath = root => path.join(root, 'test-output', 'build.lock');
const child = (root, operation, env = cleanEnv()) => spawnSync(process.execPath, ['-e', `const { acquireBuildLock }=require(${JSON.stringify(require.resolve('../scripts/build-lock'))}); const lock=acquireBuildLock(process.argv[1],process.argv[2]); lock.release();`, root, operation], { env, encoding: 'utf8', windowsHide: true });

test('update and standalone pack share one exclusive lock across real processes', () => {
  for (const operation of ['update', 'pack']) {
    const root=temp(), lock=acquireBuildLock(root,operation,cleanEnv()), before=fs.readFileSync(lockPath(root));
    try {
      for (const contender of ['update','pack']) {
        const result=child(root,contender); assert.notEqual(result.status,0); assert.match(result.stderr,/Another update or pack/);
        assert.deepEqual(fs.readFileSync(lockPath(root)),before);
      }
    } finally { lock.release(); }
    assert.equal(fs.existsSync(lockPath(root)),false);
    assert.equal(child(root,'pack').status,0);
  }
});
test('only explicitly delegated pack joins a live update and cannot remove its parent lock', () => {
  const root=temp(),lock=acquireBuildLock(root,'update',cleanEnv()), before=fs.readFileSync(lockPath(root));
  try {
    const result=child(root,'pack',lock.env); assert.equal(result.status,0,result.stderr);
    assert.deepEqual(fs.readFileSync(lockPath(root)),before);
    assert.notEqual(child(root,'update',lock.env).status,0);
    assert.notEqual(child(root,'pack',{...lock.env,[TOKEN_ENV]:'wrong-token'}).status,0);
  } finally { lock.release(); }
});
test('pack ownership cannot authorize a second pack and token without a lock cannot create one', () => {
  const root=temp(),lock=acquireBuildLock(root,'pack',cleanEnv());
  try { assert.notEqual(child(root,'pack',lock.env).status,0); } finally { lock.release(); }
  assert.notEqual(child(root,'pack',{...cleanEnv(),[TOKEN_ENV]:'orphan-token'}).status,0);
  assert.equal(fs.existsSync(lockPath(root)),false);
});
test('owner exit without cleanup leaves a lock which is never automatically reclaimed', () => {
  const root=temp();
  const result=spawnSync(process.execPath,['-e',`const {acquireBuildLock}=require(${JSON.stringify(require.resolve('../scripts/build-lock'))});acquireBuildLock(process.argv[1],'update');`,root],{env:cleanEnv(),encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
  const before=fs.readFileSync(lockPath(root)),owner=JSON.parse(before);
  assert.notEqual(child(root,'update').status,0);
  assert.notEqual(child(root,'pack',{...cleanEnv(),[TOKEN_ENV]:owner.token}).status,0);
  assert.deepEqual(fs.readFileSync(lockPath(root)),before);
});
for (const name of ['update-windows.lock','pack.lock']) {
  test('legacy '+name+' blocks both commands and remains untouched', () => {
    const root=temp(),file=path.join(root,'test-output',name); fs.mkdirSync(path.dirname(file)); fs.writeFileSync(file,'historical sentinel');
    for(const operation of ['update','pack']) assert.throws(()=>acquireBuildLock(root,operation,cleanEnv()),/Lock retained/);
    assert.equal(fs.readFileSync(file,'utf8'),'historical sentinel'); assert.equal(fs.existsSync(lockPath(root)),false);
  });
}
test('cleanup preserves a modified lock instead of removing another owner marker', () => {
  const root=temp(),lock=acquireBuildLock(root,'update',cleanEnv());
  fs.writeFileSync(lockPath(root),'replacement sentinel');
  assert.throws(()=>lock.release(),/could not be safely removed/);
  assert.equal(fs.readFileSync(lockPath(root),'utf8'),'replacement sentinel');
  assert.doesNotThrow(()=>lock.release());
});
test('cleanup preserves an identical-content lock at a different file identity', () => {
  const root=temp(),lock=acquireBuildLock(root,'update',cleanEnv()),file=lockPath(root),bytes=fs.readFileSync(file);
  fs.renameSync(file,file+'.original'); fs.writeFileSync(file,bytes);
  assert.throws(()=>lock.release(),/ownership changed/); assert.deepEqual(fs.readFileSync(file),bytes); assert.deepEqual(fs.readFileSync(file+'.original'),bytes);
});
test('corrupt, large and directory locks are retained without claiming stale ownership', () => {
  for (const kind of ['corrupt','large','directory']) {
    const root=temp(),file=lockPath(root);fs.mkdirSync(path.dirname(file));
    if(kind==='directory')fs.mkdirSync(file);else fs.writeFileSync(file,kind==='large'?'x'.repeat(8192):'{');
    assert.notEqual(child(root,'pack',{...cleanEnv(),[TOKEN_ENV]:'token'}).status,0);
    assert.notEqual(child(root,'update').status,0); assert(fs.existsSync(file));
  }
});
test('linked lock is rejected without modifying its external target', {skip:process.platform!=='win32'},()=>{
  const root=temp(),target=temp(),file=lockPath(root);fs.mkdirSync(path.dirname(file));fs.writeFileSync(path.join(target,'sentinel'),'untouched');fs.symlinkSync(target,file,'junction');
  assert.notEqual(child(root,'pack',{...cleanEnv(),[TOKEN_ENV]:'token'}).status,0);assert.equal(fs.readFileSync(path.join(target,'sentinel'),'utf8'),'untouched');
});
test('standalone pack refuses an active update before generating vendor assets', () => {
  const root=temp();fs.mkdirSync(path.join(root,'scripts'));fs.mkdirSync(path.join(root,'test-output'));
  for(const name of ['pack.js','build-lock.js'])fs.copyFileSync(path.join(__dirname,'..','scripts',name),path.join(root,'scripts',name));
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({version:'1.0.0',build:{directories:{output:'dist'}}}));
  fs.writeFileSync(path.join(root,'scripts','build.js'),"require('node:fs').writeFileSync('build-was-run','bad');");
  const lock=acquireBuildLock(root,'update',cleanEnv());
  try {
    const result=spawnSync(process.execPath,[path.join(root,'scripts','pack.js')],{cwd:root,env:cleanEnv(),encoding:'utf8',windowsHide:true});
    assert.notEqual(result.status,0);assert.match(result.stderr,/Another update or pack/);assert.equal(fs.existsSync(path.join(root,'build-was-run')),false);
  } finally {lock.release();}
  assert.equal(require('../package.json').scripts.pack,'node scripts/pack.js');
});
test('copied owner metadata or unknown lock version cannot delegate another root', () => {
  const root=temp(),other=temp(),lock=acquireBuildLock(root,'update',cleanEnv());
  try {
    fs.mkdirSync(path.join(other,'test-output'));fs.copyFileSync(lockPath(root),lockPath(other));
    assert.notEqual(child(other,'pack',lock.env).status,0);
    const record=JSON.parse(fs.readFileSync(lockPath(other)));record.root=fs.realpathSync(other);record.version=99;fs.writeFileSync(lockPath(other),JSON.stringify(record));
    assert.notEqual(child(other,'pack',lock.env).status,0);
  } finally {lock.release();}
});
test('case-insensitive token names fail closed instead of being ignored on Windows', () => {
  const root=temp();
  assert.throws(()=>acquireBuildLock(root,'update',{mddoc_build_lock_token:'orphan'}),/Cannot join/);
  assert.throws(()=>acquireBuildLock(root,'update',{mddoc_build_lock_token:'a',MDDOC_BUILD_LOCK_TOKEN:'b'}),/Ambiguous/);
  assert.equal(fs.existsSync(lockPath(root)),false);
});
test('cleanup failure does not hide an existing command failure or its exit code', () => {
  const original=new Error('primary install failure');original.exitCode=17;const logs=[],old=console.error;console.error=message=>logs.push(message);
  try {assert.doesNotThrow(()=>releaseBuildLock({release(){throw Error('lock changed');}},original));}finally{console.error=old;}
  assert.equal(original.exitCode,17);assert.match(logs[0],/lock changed/);
  assert.throws(()=>releaseBuildLock({release(){throw Error('lock changed');}}),/lock changed/);
});
test('real nested npm pack borrows the updater lock through npm and preserves parent ownership', {skip:process.platform!=='win32'},()=>{
  const root=temp(),builder=path.join(root,'node_modules','electron-builder','out','cli');fs.mkdirSync(builder,{recursive:true});fs.mkdirSync(path.join(root,'scripts'));
  for(const name of ['pack.js','build-lock.js'])fs.copyFileSync(path.join(__dirname,'..','scripts',name),path.join(root,'scripts',name));
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({name:'mddoc-lock-fixture',version:'1.0.0',scripts:{pack:'node scripts/pack.js'},build:{directories:{output:'dist'}}}));
  fs.writeFileSync(path.join(root,'scripts','build.js'),"require('node:fs').writeFileSync('build-was-run','fixture');");
  fs.writeFileSync(path.join(builder,'cli.js'),`const fs=require('node:fs'),path=require('node:path');const dir=process.argv.find(a=>a.startsWith('--config.directories.output=')).split('=').slice(1).join('=');fs.mkdirSync(path.join(dir,'win-unpacked'));fs.writeFileSync(path.join(dir,'win-unpacked','MdDoc.exe'),'synthetic runtime');fs.writeFileSync(path.join(dir,'MdDoc-1.0.0-Windows-x64.zip'),'synthetic zip');`);
  // This fixture exercises real npm/process lock delegation, not artifact validity.
  // Its deliberately synthetic EXE/ZIP use a local identity double; production
  // integrity is independently covered by pack-stage-manifest tests.
  fs.copyFileSync(path.join(__dirname,'..','scripts','pack-preservation.js'),path.join(root,'scripts','pack-preservation.js'));
  fs.writeFileSync(path.join(root,'scripts','pack-stage-manifest.js'),`const path=require('node:path');module.exports={captureInputs:()=>({}),stagePath:(r,id)=>path.join(r,'test-output',id),createStageManifest:async()=>{},verifyStage:async(r,id)=>({stage:path.join(r,'test-output',id),runtime:path.join(r,'test-output',id,'runtime'),manifest:{},zipName:'MdDoc-1.0.0-Windows-x64.zip'}),markConsumed:()=>{},verifyArtifactDirectory:()=>{},verifyArtifactFiles:()=>{}};`);
  const lock=acquireBuildLock(root,'update',cleanEnv()),before=fs.readFileSync(lockPath(root));
  try {
    const result=spawnSync(process.env.ComSpec||'cmd.exe',['/d','/c','npm.cmd run pack'],{cwd:root,env:lock.env,encoding:'utf8',windowsHide:true});
    assert.equal(result.status,0,result.stdout+'\n'+result.stderr);assert.equal(fs.readFileSync(path.join(root,'build-was-run'),'utf8'),'fixture');
    assert.equal(fs.readFileSync(path.join(root,'dist','win-unpacked','MdDoc.exe'),'utf8'),'synthetic runtime');
    assert.deepEqual(fs.readFileSync(lockPath(root)),before);
  } finally {lock.release();}
  assert.equal(fs.existsSync(lockPath(root)),false);
});
