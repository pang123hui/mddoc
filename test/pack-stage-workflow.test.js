'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main, parseArguments, buildStage, activateStage, replaceRelease } = require('../scripts/pack');
function root() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mddoc-stage-workflow-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '0.3.17', build: { directories: { output: 'dist' } } }));
  return dir;
}
const id = 'pack-12345678-1234-1234-1234-123456789abc';
test('CLI is explicit and rejects paths, force, ambiguous combinations', () => {
  assert.deepEqual(parseArguments([]), { mode: 'default' });
  assert.deepEqual(parseArguments(['--stage-only']), { mode: 'stage' });
  assert.deepEqual(parseArguments(['--activate', id]), { mode: 'activate', id });
  for (const args of [['--force'], ['--activate'], ['--activate', '../'+id], ['--activate', 'C:\\'+id], ['--stage-only','--activate',id]]) assert.throws(() => parseArguments(args), /Usage/);
});
test('stage build can use a local Electron distribution for offline builds', async () => {
  const dir=root(), calls=[], previous=process.env.MDDOC_ELECTRON_DIST;
  process.env.MDDOC_ELECTRON_DIST='C:/electron-dist';
  try {
    const identity={captureInputs:()=>[],stagePath:(r,id)=>path.join(r,'stage-'+id),createStageManifest:async()=>{}};
    await buildStage(dir,{version:'0.3.17'},{identity,run:(_exe,args)=>{calls.push(args);}});
    assert(calls.some(args=>args.includes('--config.electronDist=C:/electron-dist')));
  } finally {
    if(previous===undefined)delete process.env.MDDOC_ELECTRON_DIST;else process.env.MDDOC_ELECTRON_DIST=previous;
  }
});
test('stage-only never invokes installed guard or activation even when installed app is running', async () => {
  const dir = root(), events = [];
  const lock = { acquireBuildLock(r, op) { assert.equal(r,dir); assert.equal(op,'pack'); events.push('lock'); return {}; }, releaseBuildLock() { events.push('release'); } };
  // Trap every filesystem operation that could observe or alter installed state.
  const methods = ['lstatSync','statSync','existsSync','readdirSync','readFileSync','writeFileSync','mkdirSync','cpSync','renameSync','unlinkSync','rmSync'];
  const originals = Object.fromEntries(methods.map(name => [name, fs[name]]));
  const check = value => { if (typeof value === 'string' && (path.resolve(value) === path.join(dir,'dist') || path.resolve(value).startsWith(path.join(dir,'dist')+path.sep))) assert.fail('stage-only touched installed dist: '+value); };
  try {
    for (const name of methods) fs[name] = (...args) => { check(args[0]); if (name==='cpSync'||name==='renameSync') check(args[1]); return originals[name](...args); };
    const result = await main(['--stage-only'], { root: dir, lock, guard() { throw Error('installed app running'); }, build: async () => { events.push('build'); return id; }, activate() { assert.fail('activation'); } });
    assert.equal(result.status,'built');
  } finally { Object.assign(fs, originals); }
  assert.deepEqual(events,['lock','build','release']);
});
test('default and explicit activation reject running installed app before build/lock', async () => {
  for (const args of [[], ['--activate',id]]) {
    let called = false;
    await assert.rejects(main(args,{ root:root(), guard(){throw Error('running');}, build(){called=true;}, lock:{acquireBuildLock(){called=true;}} }),/running/);
    assert.equal(called,false);
  }
});
test('failed stage build releases same pack lock with failure', async () => {
  const failure = Error('build failed'); let released;
  await assert.rejects(main(['--stage-only'], {root:root(), build:async()=>{throw failure;}, lock:{ acquireBuildLock(){return 'owned';},releaseBuildLock(token,error){released=[token,error];} }}), /build failed/);
  assert.deepEqual(released,['owned',failure]);
});
test('default retains full build then activate contract under one lock', async () => {
  const events=[];
  await main([], {root:root(), guard(){events.push('guard');}, build:async()=>{events.push('build');return id;}, activate:async(r,value)=>{assert.equal(value,id);events.push('activate');},lock:{acquireBuildLock(){events.push('lock');return {};},releaseBuildLock(){events.push('release');}}});
  assert.deepEqual(events,['guard','lock','build','activate','release']);
});
test('every replacement rename failure restores old release without deleting evidence', () => {
  for (let failureAt=1; failureAt<=4; failureAt++) {
    const dir=root(), dist=path.join(dir,'dist'), stage=path.join(dir,'stage');fs.mkdirSync(dist);fs.mkdirSync(stage);
    for(const name of ['a','b']) {fs.writeFileSync(path.join(dist,name),'old-'+name);fs.writeFileSync(path.join(stage,name),'new-'+name);}
    fs.writeFileSync(path.join(dist,'unrelated.txt'),'keep');let n=0;
    assert.throws(()=>replaceRelease(stage,dist,['a','b'],['a','b'],(a,b)=>{if(++n===failureAt)throw Error('injected');fs.renameSync(a,b);}),/previous release restored/);
    for(const name of ['a','b']) {assert.equal(fs.readFileSync(path.join(dist,name),'utf8'),'old-'+name);assert.equal(fs.readFileSync(path.join(stage,name),'utf8'),'new-'+name);}
    assert.equal(fs.readFileSync(path.join(dist,'unrelated.txt'),'utf8'),'keep');
  }
});
test('rollback failure preserves all remaining evidence and reports uncertainty', () => {
  const dir=root(),dist=path.join(dir,'dist'),stage=path.join(dir,'stage');fs.mkdirSync(dist);fs.mkdirSync(stage);
  fs.writeFileSync(path.join(dist,'a'),'old');fs.writeFileSync(path.join(stage,'a'),'new');let n=0;
  assert.throws(()=>replaceRelease(stage,dist,['a'],['a'],(a,b)=>{if(++n>=2)throw Error('injected');fs.renameSync(a,b);}),/rollback failed.*No files were deleted/);
  assert.equal(fs.readFileSync(path.join(stage,'previous-release','a'),'utf8'),'old');assert.equal(fs.readFileSync(path.join(stage,'a'),'utf8'),'new');
});
function activationFixture() {
  const dir=root(), stage=path.join(dir,'test-output',id),runtime=path.join(stage,'runtime'),dist=path.join(dir,'dist'),zipName='MdDoc-0.3.17-Windows-x64.zip';
  fs.mkdirSync(path.join(runtime,'win-unpacked'),{recursive:true});fs.mkdirSync(path.join(dist,'win-unpacked','data'),{recursive:true});
  fs.mkdirSync(path.join(runtime,'win-unpacked','locales'),{recursive:true});fs.mkdirSync(path.join(dist,'win-unpacked','locales'),{recursive:true});
  fs.writeFileSync(path.join(runtime,'win-unpacked','MdDoc.exe'),'new');fs.writeFileSync(path.join(runtime,zipName),'new zip');
  fs.writeFileSync(path.join(runtime,'win-unpacked','locales','en-US.pak'),'new en');
  fs.writeFileSync(path.join(dist,'win-unpacked','locales','en-US.pak'),'old en');fs.writeFileSync(path.join(dist,'win-unpacked','locales','fr.pak'),'old fr');fs.writeFileSync(path.join(dist,'win-unpacked','locales','notes.txt'),'user note');
  fs.writeFileSync(path.join(dist,'win-unpacked','MdDoc.exe'),'old');fs.writeFileSync(path.join(dist,'win-unpacked','data','draft'),'fresh');fs.writeFileSync(path.join(dist,'win-unpacked','extra.txt'),'extra');fs.writeFileSync(path.join(dist,'unrelated.txt'),'keep');
  let consumed=false;
  const identity={verifyStage:async()=>{assert.equal(consumed,false);return {stage,runtime,zipName,manifest:{}};},verifyArtifactDirectory(){},verifyArtifactFiles(){},markConsumed(){consumed=true;}};
  return {dir,stage,runtime,dist,identity,consumed:()=>consumed};
}
test('synthetic activation clones pristine stage, preserves fresh profile/extras, leaves unrelated dist, reports recycle failure',async()=>{
  const f=activationFixture();let recycled=false;
  const result=await activateStage(f.dir,id,{identity:f.identity,guard(){},recycle(){recycled=true;throw Error('recycle denied');}});
  assert.equal(f.consumed(),true);assert.equal(recycled,true);
  assert.equal(fs.readFileSync(path.join(f.dist,'win-unpacked','MdDoc.exe'),'utf8'),'new');
  assert.equal(fs.readFileSync(path.join(f.dist,'win-unpacked','data','draft'),'utf8'),'fresh');
  assert.equal(fs.readFileSync(path.join(f.dist,'win-unpacked','extra.txt'),'utf8'),'extra');
  assert.equal(fs.readFileSync(path.join(f.dist,'win-unpacked','locales','en-US.pak'),'utf8'),'new en');
  assert.equal(fs.existsSync(path.join(f.dist,'win-unpacked','locales','fr.pak')),false);
  assert.equal(fs.readFileSync(path.join(f.dist,'win-unpacked','locales','notes.txt'),'utf8'),'user note');
  assert.equal(fs.readFileSync(path.join(f.dist,'unrelated.txt'),'utf8'),'keep');
  assert.equal(fs.existsSync(path.join(f.runtime,'win-unpacked','data')),false);
  assert.equal(fs.readFileSync(path.join(result.backup,'win-unpacked','MdDoc.exe'),'utf8'),'old');
  assert.equal(fs.readFileSync(path.join(result.backup,'win-unpacked','locales','fr.pak'),'utf8'),'old fr');
});
test('activation refuses target-stage process and installed restart at each later guard',async()=>{
  for(const failAt of [2,3,4,5,6,7,8]) {
    const f=activationFixture();let calls=0;
    await assert.rejects(activateStage(f.dir,id,{identity:f.identity,guard(){if(++calls===failAt)throw Error('running');},recycle(){assert.fail('recycle');}}),/running/);
    assert.equal(fs.readFileSync(path.join(f.dist,'win-unpacked','MdDoc.exe'),'utf8'),'old');assert.equal(f.consumed(),false);
  }
});
test('failed precommit activation retries with a new fresh preservation snapshot',async()=>{
  const f=activationFixture(), real=require('../scripts/pack-preservation');let changed=false;
  const preservation={...real,copyPreservation(snapshot,old,next){real.copyPreservation(snapshot,old,next);if(!changed){changed=true;fs.writeFileSync(path.join(old,'data','draft'),'newest');}}};
  await assert.rejects(activateStage(f.dir,id,{identity:f.identity,preservation,guard(){}}),/changed|mismatch/i);
  assert.equal(f.consumed(),false);
  await activateStage(f.dir,id,{identity:f.identity,guard(){},recycle(){}});
  assert.equal(fs.readFileSync(path.join(f.dist,'win-unpacked','data','draft'),'utf8'),'newest');
});
test('post-install mismatch retains old backup and changed installation without recycling or blind rollback',async()=>{
  const f=activationFixture();let backup;
  await assert.rejects(activateStage(f.dir,id,{identity:f.identity,guard(){},replace(stage,dist,names,old){backup=replaceRelease(stage,dist,names,old);fs.writeFileSync(path.join(dist,'win-unpacked','data','draft'),'newly changed after rename');return backup;},recycle(){assert.fail('must retain backup');}}),/Post-install verification failed.*both releases retained/);
  assert.equal(fs.readFileSync(path.join(backup,'win-unpacked','data','draft'),'utf8'),'fresh');
  assert.equal(fs.readFileSync(path.join(f.dist,'win-unpacked','data','draft'),'utf8'),'newly changed after rename');
  assert.equal(f.consumed(),true);
});

test('late old-tree changes before rename retain both releases without recycling',async()=>{
  for(const change of ['write','add','delete']) {
    const f=activationFixture();let backup;
    await assert.rejects(activateStage(f.dir,id,{identity:f.identity,guard(){},replace(stage,dist,names,old){
      if(change==='write')fs.writeFileSync(path.join(dist,'win-unpacked','data','draft'),'late draft');
      if(change==='add')fs.writeFileSync(path.join(dist,'win-unpacked','late-extra.txt'),'late extra');
      if(change==='delete')fs.unlinkSync(path.join(dist,'win-unpacked','extra.txt'));
      backup=replaceRelease(stage,dist,names,old);return backup;
    },recycle(){assert.fail('changed old tree must not be recycled');}}),/Post-install verification failed.*both releases retained/);
    assert.equal(f.consumed(),true);
    assert.equal(fs.readFileSync(path.join(f.dist,'win-unpacked','MdDoc.exe'),'utf8'),'new');
    assert.equal(fs.readFileSync(path.join(backup,'win-unpacked','MdDoc.exe'),'utf8'),'old');
    if(change==='write')assert.equal(fs.readFileSync(path.join(backup,'win-unpacked','data','draft'),'utf8'),'late draft');
    if(change==='add')assert.equal(fs.readFileSync(path.join(backup,'win-unpacked','late-extra.txt'),'utf8'),'late extra');
    if(change==='delete')assert.equal(fs.existsSync(path.join(backup,'win-unpacked','extra.txt')),false);
  }
});