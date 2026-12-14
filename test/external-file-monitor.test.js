'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {readStable,createMonitor,fingerprint}=require('../src/external-file-monitor');
const {hash}=require('../src/file-utils');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await sleep(30);}assert.fail('monitor did not settle');}
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mddoc-monitor-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('stable reads preserve BOM/mixed TXT and distinguish missing, directories and invalid UTF-8',async t=>{
 const dir=fixture(t),file=path.join(dir,'a.txt');fs.writeFileSync(file,'\ufeffa\r\nb\nc\r');const read=await readStable(file,{wait:async()=>{}});assert.equal(read.text,'a\r\nb\nc\r');assert.equal(read.bom,true);assert.equal(read.readOnly,true);
 fs.unlinkSync(file);assert.equal((await readStable(file,{wait:async()=>{}})).status,'missing');fs.mkdirSync(file);await assert.rejects(readStable(file,{wait:async()=>{}}),/普通文件/);fs.rmdirSync(file);fs.writeFileSync(file,Buffer.from([255]));await assert.rejects(readStable(file,{wait:async()=>{}}));
});
test('read stabilization retries changed metadata boundedly rather than accepting partial snapshot',async()=>{
 let stats=0,reads=0;const io={realpath:async p=>p,stat:async()=>({dev:1,ino:1,size:1,mtimeMs:stats++,ctimeMs:0,isFile:()=>true}),readFile:async()=>{reads++;return Buffer.from('a');}};
 await assert.rejects(readStable(path.resolve('a.md'),{io,wait:async()=>{}}),/仍在写入/);assert.equal(reads,3);
});
test('one directory watcher for 20 tabs; idle metadata performs no content reads and disposal releases all',async t=>{
 const dir=fixture(t),documents=Array.from({length:20},(_,i)=>{const file=path.join(dir,i+'.md');fs.writeFileSync(file,'same');return {id:String(i),path:file,diskHash:hash('same')};});let opens=0,closes=0;
 const monitor=createMonitor({getDocuments:()=>documents,onCandidate(){},debounce:1,interval:100000,watch:()=>{opens++;return {on(){},close(){closes++;}};}});t.after(()=>monitor.dispose());monitor.reconcile();await until(()=>monitor.stats().reads===20&&!monitor.stats().running);assert.equal(opens,1);assert.equal(monitor.stats().candidateBytes,0);const reads=monitor.stats().reads;for(const d of documents)monitor.request(d.id,false);await sleep(100);assert.equal(monitor.stats().reads,reads);documents.splice(0);monitor.reconcile();assert.equal(closes,1);assert.equal(monitor.stats().documents,0);monitor.dispose();assert.equal(monitor.stats().directories,0);
});
test('coalesced events detect same-size atomic replacement, own exact hash only, missing and recreation',async t=>{
 const dir=fixture(t),file=path.join(dir,'a.md');fs.writeFileSync(file,'aaaa');const documents=[{id:'a',path:file,diskHash:hash('aaaa')}],events=[];let listener;
 const monitor=createMonitor({getDocuments:()=>documents,onCandidate:(_id,c)=>events.push(c),debounce:5,interval:100000,watch:(_p,_o,fn)=>{listener=fn;return {on(){},close(){}};}});t.after(()=>monitor.dispose());monitor.reconcile();await until(()=>events.length===1);assert.equal(events[0].status,'unchanged');
 fs.writeFileSync(file+'.tmp','bbbb');fs.renameSync(file+'.tmp',file);for(let i=0;i<100;i++)listener('rename','A.MD');await until(()=>events.at(-1).text==='bbbb');assert.equal(events.length,2);
 documents[0].diskHash=hash('bbbb');monitor.accepted('a');fs.writeFileSync(file,'cccc');listener('change','a.md');await until(()=>events.at(-1).text==='cccc');
 fs.unlinkSync(file);listener('rename',null);await until(()=>events.at(-1).status==='missing');fs.writeFileSync(file,'restored');listener('rename','a.md');await until(()=>events.at(-1).text==='restored');assert.ok(monitor.stats().reads<8);
});
test('candidate memory budget and retargeted stale reads never replace existing document state',async t=>{
 const dir=fixture(t),a=path.join(dir,'a.md'),b=path.join(dir,'b.md');fs.writeFileSync(a,'12345');fs.writeFileSync(b,'67890');const docs=[{id:'a',path:a,diskHash:'old'},{id:'b',path:b,diskHash:'old'}],events=[];
 const monitor=createMonitor({getDocuments:()=>docs,onCandidate:(id,c)=>events.push([id,c]),maxCandidateBytes:6,debounce:1,interval:100000,watch:()=>({on(){},close(){}})});t.after(()=>monitor.dispose());monitor.reconcile();await until(()=>events.length===2);assert.equal(monitor.stats().candidateBytes,5);assert.equal(events[1][1].status,'error');docs.splice(0);monitor.reconcile();assert.equal(monitor.stats().candidateBytes,0);
});
test('initial diskFingerprint and accepted fingerprint skip redundant full-file reads on reconcile and focus checkAll',async t=>{
 const dir=fixture(t),file=path.join(dir,'clean.md');fs.writeFileSync(file,'initial');
 const docs=[{id:'a',path:file,diskHash:hash('initial'),diskFingerprint:fingerprint(fs.statSync(file))}],events=[];
 const monitor=createMonitor({getDocuments:()=>docs,onCandidate:(_id,c)=>events.push(c),debounce:1,interval:100000,watch:()=>({on(){},close(){}})});
 t.after(()=>monitor.dispose());
 monitor.reconcile();await sleep(80);
 monitor.checkAll();await sleep(80);
 assert.equal(monitor.stats().reads,0);assert.equal(monitor.stats().hashes,0);assert.equal(events.length,0);
 fs.writeFileSync(file,'updated-bytes');
 monitor.checkAll();await until(()=>events.length===1&&events[0].text==='updated-bytes');
 docs[0].diskHash=events[0].hash;
 monitor.accepted('a',events[0].fingerprint);await sleep(80);
 const readsAfterAccept=monitor.stats().reads;
 monitor.checkAll();await sleep(80);
 assert.equal(monitor.stats().reads,readsAfterAccept);
});
