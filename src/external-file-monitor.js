'use strict';
const fs=require('node:fs'),path=require('node:path');
const {hash,decodeDocument,MAX_DOCUMENT}=require('./file-utils');
const {documentKind,textCapabilities}=require('./document-kind');
const fingerprint=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function boundedRead(io,file,before){
 if(!io.open)return io.readFile(file); // Deterministic injected filesystem tests.
 const handle=await io.open(file,'r');
 try{
  if(fingerprint(await handle.stat())!==fingerprint(before))return null;
  const buffer=Buffer.allocUnsafe(before.size+1);let used=0;
  while(used<buffer.length){const {bytesRead}=await handle.read(buffer,used,buffer.length-used,used);if(!bytesRead)break;used+=bytesRead;}
  if(used!==before.size||fingerprint(await handle.stat())!==fingerprint(before))return null;
  return buffer.subarray(0,used);
 }finally{await handle.close();}
}
// A quiet interval reduces partial reads, but cannot prove an arbitrary writer
// has finished. No buffer is installed until the renderer acknowledges it.
async function readStable(file,{io=fs.promises,wait=delay,attempts=3}={}){
 for(let attempt=0;attempt<attempts;attempt++){
  try{
   const real=await io.realpath(file);
   if(path.resolve(real).toLowerCase()!==path.resolve(file).toLowerCase())throw Error('文件的实际路径已改变，已保留当前内容。');
   const before=await io.stat(file);if(!before.isFile())throw Error('原路径不再是普通文件。');
   if(before.size>MAX_DOCUMENT)throw Error('外部文件超过 12 MiB，已保留当前内容。');
   const bytes=await boundedRead(io,file,before);if(!bytes){await wait(100);continue;}const after=await io.stat(file);
   if(bytes.length>MAX_DOCUMENT)throw Error('外部文件超过 12 MiB，已保留当前内容。');
   if(!after.isFile())throw Error('原路径不再是普通文件。');
   if(fingerprint(before)!==fingerprint(after)){await wait(100);continue;}
   await wait(100);const settled=await io.stat(file);
   if(!settled.isFile())throw Error('原路径不再是普通文件。');
   if(fingerprint(after)!==fingerprint(settled))continue;
   if(path.resolve(await io.realpath(file)).toLowerCase()!==path.resolve(file).toLowerCase())throw Error('文件的实际路径已改变，已保留当前内容。');
   const parsed=decodeDocument(bytes),kind=documentKind(real);
   return {status:'changed',hash:hash(bytes),fingerprint:fingerprint(settled),...parsed,...textCapabilities(parsed.text,kind)};
  }catch(error){
   if(error.code==='ENOENT'){await wait(150);try{await io.stat(file);}catch(second){if(second.code==='ENOENT')return {status:'missing'};throw second;}continue;}
   if(['EBUSY','EPERM','EACCES'].includes(error.code)&&attempt+1<attempts){await wait(150);continue;}
   throw error;
  }
 }
 throw Error('文件仍在写入，稍后会重新检查；当前内容已保留。');
}
function createMonitor({getDocuments,onCandidate,watch=fs.watch,io=fs.promises,interval=30000,debounce=350,maxCandidateBytes=48*1024*1024}){
 const records=new Map(),directories=new Map(),queue=new Set();let running=false,disposed=false,serial=0;
 const counts={reads:0,hashes:0,stats:0};const countedIO={realpath:(...args)=>io.realpath(...args),stat:(...args)=>{counts.stats++;return io.stat(...args);},readFile:(...args)=>{counts.reads++;return io.readFile(...args);}};if(io.open)countedIO.open=(...args)=>{counts.reads++;return io.open(...args);};
 function valid(r){return !disposed&&records.get(r.id)===r&&getDocuments().some(d=>d.id===r.id&&d.path===r.path);}
 function publish(r,candidate){if(!valid(r))return;if(candidate.status==='changed'){counts.hashes++;const d=getDocuments().find(d=>d.id===r.id);if(candidate.hash===d?.diskHash)candidate={status:'unchanged',hash:candidate.hash,fingerprint:candidate.fingerprint};else if([...records.values()].reduce((n,item)=>n+(item===r?0:Buffer.byteLength(item.candidate?.text||'')),Buffer.byteLength(candidate.text))>maxCandidateBytes)candidate={status:'error',message:'外部更新缓存已达 48 MiB，已保留当前内容。'};}const key=candidate.status+':'+(candidate.hash||candidate.message||'');r.fingerprint=candidate.fingerprint||null;if(r.key===key)return;r.key=key;r.candidate={...candidate,version:++serial};onCandidate(r.id,r.candidate);}
 async function drain(){if(running||disposed)return;running=true;try{while(queue.size&&!disposed){const r=queue.values().next().value;queue.delete(r);if(!valid(r))continue;try{const forced=r.force;r.force=false;const stat=await countedIO.stat(r.path);if(!forced&&fingerprint(stat)===r.fingerprint)continue;const candidate=await readStable(r.path,{io:countedIO});if(valid(r))publish(r,candidate);}catch(error){if(!valid(r))continue;if(error.code==='ENOENT'){try{publish(r,await readStable(r.path,{io:countedIO}));}catch(e){publish(r,{status:'error',message:e.message});}}else publish(r,{status:'error',message:error.message});}}}finally{running=false;}}
 function request(id,force=true){const r=records.get(id);if(!r)return;r.force=r.force||force;clearTimeout(r.timer);r.timer=setTimeout(()=>{r.timer=null;queue.add(r);void drain();},debounce);r.timer.unref?.();}
 function reconcile(){if(disposed)return;const live=getDocuments().filter(d=>d.path);for(const [id,r]of records)if(!live.some(d=>d.id===id&&d.path===r.path)){clearTimeout(r.timer);queue.delete(r);records.delete(id);}for(const d of live)if(!records.has(d.id)){const initialFp=typeof d.diskFingerprint==='string'&&d.diskFingerprint?d.diskFingerprint:null;records.set(d.id,{id:d.id,path:d.path,force:false,key:null,fingerprint:initialFp,candidate:null});request(d.id,!initialFp);}
  const wanted=new Set(live.map(d=>path.dirname(d.path).toLowerCase()));for(const [key,entry]of directories)if(!wanted.has(key)){entry.watcher?.close();directories.delete(key);}
  for(const d of live){const dir=path.dirname(d.path),key=dir.toLowerCase();if(directories.has(key))continue;const entry={watcher:null};directories.set(key,entry);try{entry.watcher=watch(dir,{persistent:false},(_type,name)=>{for(const r of records.values())if(path.dirname(r.path).toLowerCase()===key&&(!name||path.basename(r.path).toLowerCase()===String(name).toLowerCase()))request(r.id);});entry.watcher.on('error',()=>{entry.watcher.close();directories.delete(key);for(const r of records.values())if(path.dirname(r.path).toLowerCase()===key)request(r.id);});}catch{directories.delete(key);}}
 }
 const timer=setInterval(()=>{reconcile();for(const id of records.keys())request(id,false);},interval);timer.unref?.();
 return {reconcile,request,checkAll(force=false){reconcile();for(const id of records.keys()){const r=records.get(id);if(r.candidate)onCandidate(id,r.candidate);request(id,force||!r.fingerprint||r.candidate?.status==='missing'||r.candidate?.status==='error');}},candidate(id){return records.get(id)?.candidate;},accepted(id,nextFingerprint=null){const r=records.get(id);if(r){r.key=null;r.candidate=null;if(typeof nextFingerprint==='string'&&nextFingerprint){r.fingerprint=nextFingerprint;request(id,false);}else request(id,true);}},dispose(){disposed=true;clearInterval(timer);for(const r of records.values())clearTimeout(r.timer);for(const e of directories.values())e.watcher?.close();records.clear();directories.clear();queue.clear();},stats(){return {...counts,documents:records.size,directories:directories.size,queued:queue.size,running,candidateBytes:[...records.values()].reduce((n,r)=>n+Buffer.byteLength(r.candidate?.text||''),0)};}};
}
module.exports={readStable,createMonitor,fingerprint};
