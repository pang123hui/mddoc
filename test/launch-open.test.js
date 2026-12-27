'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {parseLaunchFiles,secondLaunchFiles,createLaunchQueue,MAX_PENDING}=require('../src/launch-open');
const win=path.win32,cwd='C:\\工作 目录';
const parse=(argv,packaged=true)=>parseLaunchFiles(argv,cwd,packaged,win);
test('Windows packaged/dev argv offsets do not depend on executable basename',()=>{
 assert.deepEqual(parse(['renamed.exe','a # 中文.md','..\\b.JSON','--flag']),[win.resolve(cwd,'a # 中文.md'),win.resolve(cwd,'..\\b.JSON')]);
 assert.deepEqual(parse(['electron.exe','C:\\app.md','a.md'],false),[win.resolve(cwd,'a.md')]);
 assert.deepEqual(parse(['something.md','a.md']),[win.resolve(cwd,'a.md')]);
 assert.deepEqual(parseLaunchFiles(['app','a.md'],'relative',true,win),[]);
});
test('launch path validation rejects UNC, ADS, URL, NUL, unsupported and oversized names',()=>{
 const invalid=['\\\\server\\share\\a.md','//server/share/a.md','C:\\a:stream.md','file:///C:/a.md','https://example/a.md','a\0.md','a.exe','x'.repeat(32769)+'.md','\\\\?\\C:\\a.md'];
 for(const p of invalid){assert.deepEqual(parse(['app',p]),[],p);assert.deepEqual(secondLaunchFiles([],cwd,true,{mddocLaunch:1,files:[p]},win),[],p);}
 assert.deepEqual(parse(['app',null,42,{},'-a.md']),[]);
});
test('additionalData exact paths and authoritative empty list never fall back to argv',()=>{
 const argv=['app','fallback.md'],exact='D:\\中文 #\\chosen.md';
 assert.deepEqual(secondLaunchFiles(argv,cwd,true,{mddocLaunch:1,files:[exact]},win),[exact]);
 assert.deepEqual(secondLaunchFiles(argv,cwd,true,{mddocLaunch:1,files:[]},win),[]);
 for(const data of [{mddocLaunch:2,files:[exact]},{mddocLaunch:1,files:'bad'},{mddocLaunch:1}])assert.deepEqual(secondLaunchFiles(argv,cwd,true,data,win),[]);
 assert.deepEqual(secondLaunchFiles(argv,cwd,true,undefined,win),[win.resolve(cwd,'fallback.md')]);
 assert.deepEqual(secondLaunchFiles(argv,cwd,true,{mddocLaunch:1,files:[null,{},'relative.md',exact]},win),[exact]);
});
test('queue FIFO capacity 40 and overflow notice are bounded and consumed once',()=>{
 assert.equal(MAX_PENDING,40);const files=Array.from({length:45},(_,i)=>`C:\\${i}.md`),q=createLaunchQueue(files);
 assert.ok(q.hasPending());for(let i=0;i<40;i++)assert.equal(q.shift(),files[i]);assert.equal(q.shift(),undefined);
 assert.ok(q.hasPending());assert.match(q.takeNotice(),/40/);assert.equal(q.takeNotice(),'');assert.equal(q.hasPending(),false);
 q.enqueue(['next']);assert.equal(q.shift(),'next');assert.equal(q.hasPending(),false);
});
const main=fs.readFileSync(path.join(__dirname,'../src/main.js'),'utf8');
function mainHarness(){
 const start=main.indexOf("register('open-launch',"),end=main.indexOf("register('new',",start);assert.ok(start>=0&&end>start);
 let handler;const calls=[];const c={busy:false,closeRequested:false,closing:false,reservations:new Set(),launchQueue:createLaunchQueue(['C:\\a.md','C:\\b.md']),register:(name,fn)=>{handler=fn;},exclusive:async fn=>fn(),openDroppedFiles:files=>{calls.push(files);return {document:{id:files[0]},errors:[]};}};
 vm.runInNewContext(main.slice(start,end),c);return {c,calls,invoke:()=>handler()};
}
for(const guard of ['busy','closeRequested','closing','reservations'])test(`main ${guard} does not consume launch queue`,async()=>{
 const h=mainHarness();if(guard==='reservations')h.c.reservations.add('held');else h.c[guard]=true;
 assert.equal((await h.invoke()).busy,true);assert.equal(h.calls.length,0);
 if(guard==='reservations')h.c.reservations.clear();else h.c[guard]=false;
 const r=await h.invoke();assert.equal(r.document.id,'C:\\a.md');assert.equal(r.pending,true);
 assert.equal((await h.invoke()).document.id,'C:\\b.md');assert.equal(await h.invoke(),null);
});
const renderer=fs.readFileSync(path.join(__dirname,'../src/ui/renderer.js'),'utf8');
const start=renderer.indexOf('// Native launch requests'),end=renderer.indexOf('// End native launch requests.');assert.ok(start>=0&&end>start);
function rendererHarness(){
 const timers=new Map(),calls=[],errors=[];let serial=0;
 const c={window:{appReady:true},session:{},operation:false,loading:false,composition:null,externalUncertain:false,
 setTimeout:fn=>{const id=++serial;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),
 flush:async()=>{calls.push('flush');},rememberSession:()=>calls.push('remember'),desktop:{openLaunch:async()=>{calls.push('ipc');return null;}},loadDocument:async()=>calls.push('load'),toast:()=>{},
 run:async action=>{if(c.operation)return;try{await action();}catch(e){errors.push(e);}}};
 vm.createContext(c);vm.runInContext(renderer.slice(start,end),c);
 return {c,calls,errors,timers,schedule:()=>c.scheduleLaunchOpen(),state:()=>vm.runInContext('({launchPending,launchDraining})',c),tick:async()=>{assert.equal(timers.size,1,'one coalesced timer');const [id,fn]=timers.entries().next().value;timers.delete(id);await fn();}};
}
for(const guard of ['notReady','session','operation','loading','composition','externalUncertain'])test(`renderer defers ${guard} without consuming or forcing edits`,async()=>{
 const h=rendererHarness();if(guard==='notReady')h.c.window.appReady=false;else h.c[guard]=guard==='session'?null:true;
 h.schedule();h.schedule();await h.tick();assert.deepEqual(h.calls,[]);assert.equal(h.timers.size,1);
 if(guard==='notReady')h.c.window.appReady=true;else h.c[guard]=guard==='session'?{}:false;
 await h.tick();assert.deepEqual(h.calls,['flush','remember','ipc']);assert.equal(h.timers.size,0);
});
test('renderer run busy early return retains pending request',async()=>{
 const h=rendererHarness(),run=h.c.run;h.c.run=async()=>{};h.schedule();await h.tick();assert.deepEqual(h.calls,[]);assert.equal(h.state().launchPending,true);
 h.c.run=run;await h.tick();assert.deepEqual(h.calls,['flush','remember','ipc']);
});
test('renderer swallowed flush rejection never consumes main queue or hot retries; next notification retries',async()=>{
 const h=rendererHarness(),flush=h.c.flush;h.c.flush=async()=>{throw Error('flush rejected');};h.schedule();await h.tick();
 assert.deepEqual(h.calls,[]);assert.equal(h.errors.length,1);assert.equal(h.state().launchPending,true);assert.equal(h.timers.size,0);
 h.c.flush=flush;h.schedule();await h.tick();assert.deepEqual(h.calls,['flush','remember','ipc']);
});
test('main busy response schedules retry after successful flush',async()=>{
 const h=rendererHarness();let count=0;h.c.desktop.openLaunch=async()=>{h.calls.push('ipc');return ++count===1?{busy:true}:null;};
 h.schedule();await h.tick();assert.equal(h.timers.size,1);await h.tick();assert.equal(count,2);assert.equal(h.timers.size,0);
});
test('delayed hydration serializes drain and preserves notification arriving during load',async()=>{
 const h=rendererHarness();let resolveLoad,enteredLoad;const entered=new Promise(r=>enteredLoad=r),gate=new Promise(r=>resolveLoad=r);let count=0;
 h.c.desktop.openLaunch=async()=>{h.calls.push('ipc');return ++count===1?{document:{id:'a'},pending:false}:null;};
 h.c.loadDocument=async()=>{h.calls.push('load-start');enteredLoad();await gate;h.calls.push('load-end');};
 h.schedule();const draining=h.tick();await entered;h.schedule();h.schedule();assert.equal(h.timers.size,0);assert.equal(count,1);assert.equal(h.state().launchDraining,true);
 resolveLoad();await draining;assert.equal(h.timers.size,1);await h.tick();assert.equal(count,2);assert.equal(h.timers.size,0);
 assert.deepEqual(h.calls,['flush','remember','ipc','load-start','load-end','flush','remember','ipc']);
});
test('remaining queue drains without requiring a second notification',async()=>{
 const h=rendererHarness();let count=0;h.c.desktop.openLaunch=async()=>({pending:++count<3});h.schedule();await h.tick();await h.tick();await h.tick();assert.equal(count,3);assert.equal(h.timers.size,0);
});
test('launch entry remains parameterless and boot, command and teardown hooks exist',()=>{
 assert.match(renderer,/if\s*\(\s*id\s*===\s*'open-launch'\s*\)\s*\{\s*scheduleLaunchOpen\(\);\s*return;\s*\}/);
 assert.match(renderer,/window\.appReady\s*=\s*true;[\s\S]*if\s*\(\s*typeof desktop\.openLaunch\s*===\s*'function'\s*\)\s*scheduleLaunchOpen\(\)/);
 assert.match(renderer,/clearTimeout\(launchTimer\)/);
 const preload=fs.readFileSync(path.join(__dirname,'../src/preload.js'),'utf8');assert.match(preload,/openLaunch:\s*\(\)=>ipcRenderer\.invoke\('mddoc:open-launch'\)/);
});
test('mixed Windows UNC separators are rejected in argv and additionalData',()=>{
 for(const file of ['/\\server/share/a.md','\\/server/share/a.md']){
  assert.deepEqual(parse(['app',file]),[],file);
  assert.deepEqual(secondLaunchFiles([],cwd,true,{mddocLaunch:1,files:[file]},win),[],file);
 }
});
test('additionalData requires fully qualified Windows paths, not drive-less roots',()=>{
 for(const file of ['\\a.md','/a.md','C:a.md'])assert.deepEqual(secondLaunchFiles(['app','fallback.md'],cwd,true,{mddocLaunch:1,files:[file]},win),[],file);
 // Native argv can resolve a root-relative name against the invoking process cwd.
 assert.deepEqual(parse(['app','\\a.md']),['C:\\a.md']);
 assert.deepEqual(secondLaunchFiles([],cwd,true,{mddocLaunch:1,files:['C:/a.md']},win),['C:/a.md']);
});
