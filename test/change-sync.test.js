'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const main=fs.readFileSync(path.join(__dirname,'../src/main.js'),'utf8').replace(/\r\n/g,'\n');
function harness({legacy=false,maxDocument=12*1024*1024,maxSession=48*1024*1024}={}){
 const counters={scans:0,schedules:0,cancels:0,writes:0,deletes:0,titles:0,errors:0},timers=new Map(),handlers=new Map(),snapshots=[];
 let serial=0,exists=false,fail=false;
 const doc={id:'a',text:'original',original:'original',dirty:false,path:null,bom:false,eol:'\n'},documents=new Map([[doc.id,doc]]);
 const webContents={mainFrame:{url:'mddoc://app/index.html'},send(){counters.errors++;}};
 const context={...require('../src/document-kind'),doc,documents,reservations:new Map(),monitor:{request(){},reconcile(){}},exclusive:fn=>fn(),safeDoc:()=>({}),MAX_DOCUMENT:maxDocument,MAX_SESSION:maxSession,recoveryTimer:undefined,recoveryRetryNeeded:false,recoveryFile:'recovery.json',path,
 Buffer:{byteLength(value){counters.scans++;return Buffer.byteLength(value);}},win:{webContents,isDestroyed:()=>false,setTitle(){counters.titles++;}},
 ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},console:{error(){}},
 fs:{realpathSync:file=>file,existsSync:()=>exists,unlinkSync(){if(fail)throw Error('disk failure');exists=false;counters.deletes++;}},
 atomicWrite(file,data){counters.writes++;if(fail)throw Error('disk failure');exists=true;snapshots.push(JSON.parse(data));},
 clearTimeout(id){if(timers.delete(id))counters.cancels++;},setTimeout(fn){counters.schedules++;timers.set(++serial,fn);return serial;}};
 let source=main.slice(main.indexOf('function writeRecovery('),main.indexOf('async function save('))+main.slice(main.indexOf('function register('),main.indexOf('// Export pages'));
 // Counterfactual: the previous change handler always continued after validation.
 if(legacy)source=source.replace(/ if\(doc.text===proposed&&doc.dirty===!!dirty\)\{[\s\S]*?\n \}\n/,'');
 vm.runInNewContext(source+'\nregisterIPC();',context);
 const event={sender:webContents,senderFrame:webContents.mainFrame};
 return {doc,documents,context,counters,timers,snapshots,load:file=>context.loadFile(file),activate:id=>handlers.get('mddoc:activate')(event,id),change:(id,text,dirty,e=event)=>handlers.get('mddoc:change')(e,id,text,dirty),fail(value){fail=value;},tick(){const pending=[...timers];timers.clear();for(const [,fn] of pending)fn();}};
}
test('unchanged clean and dirty sync keeps validation but skips scheduling, writes and title',async()=>{
 for(const dirty of [false,true]){
  const old=harness({legacy:true}),next=harness();
  for(const h of [old,next]){h.doc.dirty=dirty;for(let i=0;i<100;i++){assert.equal(await h.change('a','original',dirty),true);h.tick();}}
  assert.equal(next.counters.scans,old.counters.scans);assert.equal(next.counters.scans,200);
  assert.equal(old.counters.schedules,100);assert.equal(next.counters.schedules,0);assert.equal(old.counters.titles,100);assert.equal(next.counters.titles,0);
  assert.equal(old.counters.writes,dirty?100:0);assert.equal(next.counters.writes,0);
 }
});
test('duplicate sync does not postpone or cancel pending recovery snapshot',async()=>{
 const h=harness();await h.change('a','edited',true);const pending=[...h.timers.keys()];for(let i=0;i<100;i++)await h.change('a','edited',true);
 assert.deepEqual([...h.timers.keys()],pending);assert.equal(h.counters.schedules,1);assert.equal(h.counters.cancels,0);h.tick();assert.equal(h.snapshots[0].documents[0].text,'edited');
});
test('failed writes retry on identical sync, preserve pending retry, and stop after success',async()=>{
 const h=harness();h.fail(true);await h.change('a','edited',true);h.tick();assert.equal(h.counters.errors,1);
 await h.change('a','edited',true);const pending=[...h.timers.keys()];await h.change('a','edited',true);assert.deepEqual([...h.timers.keys()],pending);h.tick();assert.equal(h.counters.errors,2);
 h.fail(false);await h.change('a','edited',true);h.tick();assert.equal(h.counters.writes,3);await h.change('a','edited',true);assert.equal(h.timers.size,0);assert.equal(h.counters.titles,1);
});
test('same-text dirty transitions, undo, redo and clean normalization preserve state and recovery deletion',async()=>{
 const h=harness();await h.change('a','original',true);h.tick();assert.equal(h.doc.dirty,true);
 await h.change('a','renderer normalized',false);assert.equal(h.doc.text,'original');assert.equal(h.doc.dirty,false);h.fail(true);h.tick();assert.equal(h.counters.errors,1);
 h.fail(false);await h.change('a','different normalized payload',false);h.tick();assert.equal(h.counters.deletes,1);
 await h.change('a','edited',true);await h.change('a','original',false);await h.change('a','edited',true);h.tick();assert.equal(h.doc.text,'edited');assert.equal(h.doc.dirty,true);assert.equal(h.snapshots.at(-1).documents[0].text,'edited');
});
test('closed tabs, invalid callers, Unicode payload and session limits retain rejection semantics',async()=>{
 const h=harness({maxDocument:12,maxSession:16});h.doc.text=h.doc.original='\u4e2d\ud83d\ude00';
 assert.equal(await h.change('closed',{},true),false);await assert.rejects(h.change('a',{},false),/文档过大/);await assert.rejects(h.change('a','\ud83d\ude00'.repeat(4),false),/文档过大/);
 await assert.rejects(h.change('a',h.doc.text,false,{sender:{},senderFrame:{}}),/Unauthorized/);
 h.documents.set('b',{id:'b',text:'0123456789',dirty:false});await assert.rejects(h.change('a',h.doc.text,false),/48 MB/);assert.equal(h.counters.schedules,0);
 h.documents.get('b').text='123456789';assert.equal(await h.change('a',h.doc.text,false),true);assert.equal(h.counters.schedules,0);
});
test('inactive tabs retain their own dirty state and pending multi-tab recovery',async()=>{
 const h=harness();const b={...h.doc,id:'b',text:'second',original:'second'};h.documents.set('b',b);
 await h.change('b','second edit',true);await h.change('a','original',false);h.tick();assert.equal(h.doc.dirty,false);assert.equal(b.dirty,true);assert.equal(h.snapshots[0].documents[0].text,'second edit');
 h.documents.delete('b');assert.equal(await h.change('b','late update',true),false);assert.equal(h.documents.size,1);
});

test('switching settled dirty tabs updates recovery active without duplicate flush work',async()=>{
 const h=harness();const b={...h.doc,id:'b',text:'second',original:'second',dirty:true};h.documents.set('b',b);
 await h.change('a','first edit',true);h.tick();assert.equal(h.snapshots.at(-1).active,0);
 await h.change('a','first edit',true);assert.equal(h.timers.size,0);await h.activate('b');assert.equal(h.timers.size,1);
 h.tick();assert.equal(h.snapshots.at(-1).active,1);const count=h.counters.schedules;await h.activate('b');assert.equal(h.counters.schedules,count);
 await h.activate('a');h.tick();assert.equal(h.snapshots.at(-1).active,0);
});
test('another tab change after recovery failure keeps its pending snapshot through identical sync',async()=>{
 const h=harness();h.documents.set('b',{...h.doc,id:'b'});h.fail(true);await h.change('a','first edit',true);h.tick();
 await h.change('b','second edit',true);const pending=[...h.timers.keys()];await h.change('a','first edit',true);assert.deepEqual([...h.timers.keys()],pending);
 h.fail(false);h.tick();assert.equal(h.snapshots.at(-1).documents.length,2);await h.change('a','first edit',true);assert.equal(h.timers.size,0);
});

test('opening existing tabs and switching to clean tabs preserve recovery active fallback',async()=>{
 const h=harness();h.doc.path=path.resolve('first.md');h.documents.set('b',{...h.doc,id:'b',path:path.resolve('second.md'),text:'second',dirty:true});
 const clean={...h.doc,id:'c',path:path.resolve('clean.md'),text:'clean'};h.documents.set('c',clean);
 await h.change('a','first edit',true);h.tick();h.load(path.resolve('second.md'));h.tick();assert.equal(h.snapshots.at(-1).active,1);
 const count=h.counters.schedules;h.load(path.resolve('second.md'));assert.equal(h.counters.schedules,count);
 await h.activate('c');h.tick();assert.equal(h.snapshots.at(-1).active,0);assert.equal(h.snapshots.at(-1).documents.length,2);
 h.load(path.resolve('second.md'));h.tick();assert.equal(h.snapshots.at(-1).active,1);h.load(path.resolve('clean.md'));h.tick();assert.equal(h.snapshots.at(-1).active,0);
});
