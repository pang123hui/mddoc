'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {readStable,createMonitor}=require('../src/external-file-monitor'),{MAX_DOCUMENT,hash}=require('../src/file-utils');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check){for(let i=0;i<200;i++){if(check())return;await pause(25);}assert.fail('monitor timeout');}
const stat={dev:1,ino:1,size:1,mtimeMs:1,ctimeMs:1,isFile:()=>true};
test('stable reader rejects post-read realpath swap, oversized returned buffer and permissions rather than treating them as deletion',async()=>{
 const file=path.resolve('review.md');let realpaths=0;
 await assert.rejects(readStable(file,{wait:async()=>{},io:{realpath:async()=>++realpaths===1?file:path.resolve('elsewhere.md'),stat:async()=>stat,readFile:async()=>Buffer.from('a')}}));assert.equal(realpaths,2);
 await assert.rejects(readStable(file,{wait:async()=>{},io:{realpath:async()=>file,stat:async()=>stat,readFile:async()=>Buffer.alloc(MAX_DOCUMENT+1)}}),/12 MiB/);
 let denied=0;await assert.rejects(readStable(file,{wait:async()=>{},io:{realpath:async()=>{denied++;throw Object.assign(Error('denied'),{code:'EACCES'});}}}),/denied/);assert.equal(denied,3);
});
test('20 independent directories close and retarget with exact watcher disposal and no idle reads or hashes',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mddoc-monitor-review-'));let opens=0,closes=0;const docs=Array.from({length:20},(_,i)=>{const dir=path.join(root,String(i));fs.mkdirSync(dir);const file=path.join(dir,'a.txt');fs.writeFileSync(file,'a');return {id:String(i),path:file,diskHash:hash('a')};});
 const monitor=createMonitor({getDocuments:()=>docs,onCandidate(){},interval:100000,debounce:1,watch:()=>{opens++;let closed=false;return {on(){},close(){assert.equal(closed,false);closed=true;closes++;}};}});t.after(()=>{monitor.dispose();fs.rmSync(root,{recursive:true,force:true});});monitor.reconcile();await until(()=>monitor.stats().reads===20&&!monitor.stats().running);assert.equal(opens,20);const before=monitor.stats();for(const doc of docs)monitor.request(doc.id,false);await pause(100);assert.equal(monitor.stats().reads,before.reads);assert.equal(monitor.stats().hashes,before.hashes);
 docs.splice(1);monitor.reconcile();assert.equal(closes,19);const newDir=path.join(root,'retarget');fs.mkdirSync(newDir);docs[0].path=path.join(newDir,'new.txt');fs.writeFileSync(docs[0].path,'a');monitor.reconcile();assert.equal(opens,21);assert.equal(closes,20);await until(()=>!monitor.stats().running&&monitor.stats().reads===21);monitor.dispose();assert.equal(closes,21);assert.equal(monitor.stats().documents,0);assert.equal(monitor.stats().candidateBytes,0);assert.equal(monitor.stats().queued,0);
});
test('closed document read completing late does not publish or retain candidate bytes',async t=>{
 const file=path.resolve('late.md'),docs=[{id:'a',path:file,diskHash:hash('old')}],events=[];let release,entered=false;
 const monitor=createMonitor({getDocuments:()=>docs,onCandidate:(...args)=>events.push(args),interval:100000,debounce:1,watch:()=>({on(){},close(){}}),io:{realpath:async()=>file,stat:async()=>stat,readFile:async()=>{entered=true;await new Promise(resolve=>release=resolve);return Buffer.from('a');}}});t.after(()=>monitor.dispose());monitor.reconcile();await until(()=>entered);docs.length=0;monitor.reconcile();release();await until(()=>!monitor.stats().running);assert.equal(events.length,0);assert.equal(monitor.stats().candidateBytes,0);
});
