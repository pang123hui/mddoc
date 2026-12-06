'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=path.join(__dirname,'../src');
const main=fs.readFileSync(path.join(src,'main.js'),'utf8'),renderer=fs.readFileSync(path.join(src,'ui/renderer.js'),'utf8'),preload=fs.readFileSync(path.join(src,'preload.js'),'utf8');
const {createLaunchQueue}=require('../src/launch-open.js');
const rn=renderer.slice(renderer.indexOf('// Native launch requests'),renderer.indexOf('// End native launch requests.'));
const probeStart=main.indexOf("register('has-pending-launch',"),openEnd=main.indexOf("register('new',",probeStart);
assert(probeStart>=0&&openEnd>probeStart);assert.match(preload,/hasPendingLaunch:\s*\(\)=>ipcRenderer\.invoke\('mddoc:has-pending-launch'\)/);
function harness(){
 const timers=new Map(),calls=[],messages=[];let n=0;
 const c={window:{appReady:true},session:{},operation:false,loading:false,composition:null,externalUncertain:false,
  setTimeout:fn=>{const id=++n;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),
  flush:async()=>calls.push('flush'),rememberSession:()=>calls.push('remember'),desktop:{
   hasPendingLaunch:async()=>{calls.push('probe');return false;},openLaunch:async()=>{calls.push('consume');return null;}},
  loadDocument:async()=>calls.push('load'),toast:x=>messages.push(x),run:async fn=>{calls.push('run');if(c.operation)return;try{await fn();}catch(e){messages.push(e.message);}}};
 vm.createContext(c);vm.runInContext(rn,c);
 return {c,timers,calls,messages,schedule:()=>c.scheduleLaunchOpen(),tick:async()=>{assert.equal(timers.size,1);const [id,f]=timers.entries().next().value;timers.delete(id);await f();},state:()=>JSON.parse(vm.runInContext('JSON.stringify({launchPending,launchDraining})',c))};
}
test('mount with empty queue performs only read probe, no edit lock or serialization',async()=>{const h=harness();h.schedule();await h.tick();assert.deepEqual(h.calls,['probe']);assert.equal(h.timers.size,0);assert.deepEqual(h.state(),{launchPending:false,launchDraining:false});});
test('native event after the main empty snapshot but before renderer reply is not lost',async()=>{
 const h=harness();let release;h.c.desktop.hasPendingLaunch=()=>new Promise(r=>{h.calls.push('probe');release=r;});
 h.schedule();const draining=h.tick();assert(h.state().launchDraining);h.schedule();h.schedule();assert.equal(h.timers.size,0);release(false);await draining;
 h.c.desktop.hasPendingLaunch=async()=>{h.calls.push('probe');return true;};
 h.c.desktop.openLaunch=async()=>{h.calls.push('consume');return {document:{id:'native'},pending:false};};
 await h.tick();assert.deepEqual(h.calls,['probe','probe','run','flush','remember','consume','load']);assert.equal(h.timers.size,0);
});
test('new editing operation, composition, or uncertain refresh during positive probe defers consumption',async()=>{
 for(const field of ['operation','loading','composition','externalUncertain']){
  const h=harness();let release;h.c.desktop.hasPendingLaunch=()=>new Promise(r=>{release=r;});
  h.schedule();const draining=h.tick();h.c[field]=true;release(true);await draining;
  assert.deepEqual(h.calls,[]);h.c[field]=false;h.c.desktop.hasPendingLaunch=async()=>true;
  await h.tick();assert.deepEqual(h.calls,['run','flush','remember','consume']);assert.equal(h.timers.size,0);
 }
});
test('probe rejection or flush rejection preserves resume-on-notification without retries or consumes',async()=>{
 for(const phase of ['probe','flush']){
  const h=harness();const good=h.c.flush;h.c.desktop.hasPendingLaunch=async()=>{if(phase==='probe')throw Error('probe failed');return true;};
  if(phase==='flush')h.c.flush=async()=>{throw Error('flush failed');};
  h.schedule();await h.tick();assert(!h.calls.includes('consume'));assert.equal(h.timers.size,0);assert(h.state().launchPending);assert.deepEqual(h.messages,[phase+' failed']);
  h.c.desktop.hasPendingLaunch=async()=>true;h.c.flush=good;h.schedule();await h.tick();
  assert.deepEqual(h.calls.slice(-4),['run','flush','remember','consume']);assert.equal(h.timers.size,0);
 }
});
test('positive probe retries through main close-cancel/busy, without consuming unsynchronized edits',async()=>{
 const h=harness();let closing=true;h.c.desktop.hasPendingLaunch=async()=>true;
 h.c.desktop.openLaunch=async()=>{h.calls.push(closing?'main-busy':'consume');return closing?{busy:true}:{document:{id:'kept'},pending:false};};
 h.schedule();await h.tick();assert.deepEqual(h.calls,['run','flush','remember','main-busy']);
 closing=false;await h.tick();assert.deepEqual(h.calls.slice(-5),['run','flush','remember','consume','load']);assert.equal(h.timers.size,0);
});
test('trusted main probe is read-only even with real queued entries and notice',async()=>{
 const handlers={},calls=[],q=createLaunchQueue(Array.from({length:41},(_,i)=>'C:\\'+i+'.md'));
 vm.runInNewContext(main.slice(probeStart,openEnd),{launchQueue:q,register:(name,fn)=>handlers[name]=fn,busy:false,closing:false,closeRequested:false,reservations:new Set(),exclusive:async f=>f(),openDroppedFiles:([p])=>{calls.push(p);return {document:{id:p},errors:[]};}});
 for(const _ of [1,2,3])assert.equal(handlers['has-pending-launch'](),true);
 assert.deepEqual(calls,[]);
 const first=await handlers['open-launch']();assert.equal(first.document.id,'C:\\0.md');assert.match(first.errors[0],/40/);
 for(let i=1;i<40;i++)assert.equal((await handlers['open-launch']()).document.id,'C:\\'+i+'.md');
 assert.equal(handlers['has-pending-launch'](),false);
});
