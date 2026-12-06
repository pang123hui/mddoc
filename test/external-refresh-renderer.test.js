'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const renderer=fs.readFileSync(require.resolve('../src/ui/renderer.js'),'utf8'),history=require('../src/ui/document-history');
function definition(name){const start=renderer.search(new RegExp('^(?:async )?function '+name+'\\(','m'));assert(start>=0);const rest=renderer.slice(start),end=rest.slice(1).search(/\n(?:async )?function /);return end<0?rest:rest.slice(0,end+1);}
function harness(){
 const state={id:'a',generation:0,text:'raw',dirty:false},owner={state,history:history.create('raw'),cleanText:'raw'},calls=[];
 const c={externalRetained:new Map(),externalPending:new Map(),externalNotices:new Map(),changeRequests:new Set(),externalRunning:false,externalUncertain:false,externalRetry:null,externalTimer:null,changedTimer:null,session:owner,sessions:new Map([['a',owner]]),tabs:[state],documentState:state,cleanText:'raw',sourceMode:true,editor:{},loading:false,operation:false,composition:null,document:{activeElement:null},setTimeout:()=>1,clearTimeout(){},captureEdit(){},renderExternalNotice(){},toast(){},renderTabs(){},setEditLocked(value){calls.push(['lock',value]);},syncCommitted:async()=>{},desktop:{externalPrepare:async()=>{calls.push(['prepare']);return {token:'t',document:{...state,generation:1,text:'new'}};},externalFinish:async(_id,_token,applied)=>{calls.push(['finish',applied]);return {...state,generation:1,text:'new'};}},captureSelection:()=>null,applyExternalDocument(next,target){calls.push(['apply']);target.state=next;},restoreExternalView(){},restoreExternalSnapshot(){calls.push(['restore']);},Promise};
 vm.createContext(c);vm.runInContext(renderer.split('\n').filter(line=>/^const (isRaw|rawLabel)=/.test(line)).join('\n'),c);for(const name of ['retainExternalVersion','queueExternalChange','scheduleExternalChanges','externalSessionDirty','drainExternalChanges','reloadExternal'])vm.runInContext(definition(name),c);
 return {c,owner,calls,event:{id:'a',generation:0,version:1,status:'changed'}};
}
test('external events wait for active and ended-but-unsettled composition without blur or settlement',async()=>{
 for(const ended of [false,true]){const h=harness();h.c.composition={ended};h.c.externalPending.set('a',h.event);await h.c.drainExternalChanges();assert.equal(h.c.externalPending.size,1);assert.deepEqual(h.calls,[]);}
});
test('busy and loading operations queue events without preparing or applying',async()=>{
 for(const key of ['operation','loading']){const h=harness();h.c[key]=true;h.c.externalPending.set('a',h.event);await h.c.drainExternalChanges();assert.equal(h.c.externalPending.size,1);assert.deepEqual(h.calls,[]);}
});
test('actual final live edit prevents clean auto reload even when main metadata still says clean',async()=>{
 const h=harness();h.c.captureEdit=()=>h.owner.history.record('last keystroke');h.c.externalPending.set('a',h.event);await h.c.drainExternalChanges();assert.equal(h.c.externalNotices.get('a').version,1);assert.deepEqual(h.calls,[]);assert.equal(h.owner.history.text,'last keystroke');assert.equal(h.owner.history.canUndo,true);
});
test('clean reload waits for older change acknowledgement before reserving and commits after apply',async()=>{
 const h=harness();let release;h.c.changeRequests.add(new Promise(resolve=>release=resolve));const reload=h.c.reloadExternal(h.event,false);await Promise.resolve();assert.deepEqual(h.calls,[['lock',true]]);release();await reload;assert.deepEqual(h.calls,[['lock',true],['prepare'],['apply'],['finish',true],['lock',false]]);assert.equal(h.owner.state.generation,1);
});
test('reload cancels pending debounce before reserving any candidate',async()=>{
 const h=harness(),cleared=[];h.c.changedTimer={debounce:true};h.c.clearTimeout=value=>cleared.push(value);h.c.desktop.externalPrepare=async()=>{assert(cleared.includes(h.c.changedTimer));return {busy:true};};await h.c.reloadExternal(h.event,false);assert(cleared.includes(h.c.changedTimer));
});
test('inactive reload captures and synchronizes active last-keystroke before reservation without blocking on its dirty state',async()=>{
 const h=harness(),active=h.owner,inactive={state:{id:'b',generation:0,text:'disk B',dirty:false},history:history.create('disk B'),cleanText:'disk B'},order=[];
 h.c.sessions.set('b',inactive);h.c.changedTimer={pending:true};
 h.c.captureEdit=()=>{order.push('capture A');active.history.record('A last keystroke');active.state.dirty=true;};
 h.c.syncCommitted=async()=>{order.push('sync A');assert.equal(h.c.session,active);assert.equal(active.history.text,'A last keystroke');};
 h.c.desktop.externalPrepare=async id=>{order.push('reserve B');assert.equal(id,'b');assert.deepEqual(order,['capture A','sync A','reserve B']);return {token:'b-token',document:{...inactive.state,generation:1,text:'new B'}};};
 h.c.desktop.externalFinish=async(id,token,applied)=>{assert.equal(id,'b');assert.equal(token,'b-token');assert.equal(applied,true);return {...inactive.state,generation:1,text:'new B'};};
 await h.c.reloadExternal({...h.event,id:'b'},false);assert.deepEqual(order,['capture A','sync A','reserve B']);assert.equal(h.c.session,active);assert.equal(active.history.text,'A last keystroke');assert.equal(active.history.canUndo,true);assert.equal(inactive.state.generation,1);
});
test('Keep ignores exact-version replay but allows newer versions without altering content baseline',()=>{
 const h=harness();h.c.externalNotices.set('a',h.event);h.c.retainExternalVersion();h.c.queueExternalChange(h.event);assert.equal(h.c.externalPending.size,0);assert.equal(h.c.externalNotices.size,0);assert.equal(h.owner.cleanText,'raw');assert.equal(h.owner.history.text,'raw');h.c.queueExternalChange({...h.event,version:2});assert.equal(h.c.externalPending.get('a').version,2);assert.equal(h.c.externalRetained.size,0);
});
test('Keep suppression is scoped to document generation and bounded to twenty entries',()=>{
 const h=harness();for(let i=0;i<21;i++){h.c.documentState={id:String(i)};h.c.externalNotices.set(String(i),{...h.event,id:String(i)});h.c.retainExternalVersion();}assert.equal(h.c.externalRetained.size,20);assert.equal(h.c.externalRetained.has('0'),false);h.c.queueExternalChange({...h.event,id:'20',generation:1});assert.equal(h.c.externalPending.get('20').generation,1);assert.equal(h.c.externalRetained.has('20'),false);
});
test('render failure restores local snapshot and cancels reservation without accepting new baseline',async()=>{
 const h=harness();h.c.applyExternalDocument=()=>{throw Error('render failed');};await h.c.reloadExternal(h.event,false);assert.equal(h.owner.state.generation,0);assert(h.calls.some(c=>c[0]==='restore'));assert(h.calls.some(c=>c[0]==='finish'&&c[1]===false));assert(!h.calls.some(c=>c[0]==='finish'&&c[1]===true));
});
test('uncertain applied acknowledgement retries once and retains editing lock',async()=>{
 const h=harness();let n=0;h.c.desktop.externalFinish=async()=>{n++;throw Error('transport');};await h.c.reloadExternal(h.event,false);assert.equal(n,2);assert.equal(h.c.externalUncertain,true);assert.equal(h.c.operation,true);assert(!h.calls.some(c=>c[0]==='lock'&&c[1]===false));assert(!h.calls.some(c=>c[0]==='restore'));
});
test('old generation and closed-tab notifications cannot reload current sessions',async()=>{
 const h=harness();h.c.externalPending.set('a',{...h.event,generation:9});h.c.externalPending.set('closed',{...h.event,id:'closed'});await h.c.drainExternalChanges();assert.equal(h.c.externalPending.size,0);assert.deepEqual(h.calls,[]);
});
test('uncertain acknowledgement exposes exact-token retry without applying content twice',async()=>{
 const h=harness();let n=0;h.c.desktop.externalFinish=async(id,token,applied)=>{assert.equal(id,'a');assert.equal(token,'t');assert.equal(applied,true);if(++n<3)throw Error('transport');return {...h.owner.state,generation:1};};await h.c.reloadExternal(h.event,false);assert.equal(typeof h.c.externalRetry,'function');await h.c.externalRetry();assert.equal(n,3);assert.equal(h.calls.filter(c=>c[0]==='apply').length,1);assert.equal(h.owner.state.generation,1);
});
test('persistent display restoration failure keeps lock and reservation until explicit retry',async()=>{
 const h=harness();h.c.applyExternalDocument=()=>{throw Error('render');};let failed=true;h.c.restoreExternalSnapshot=()=>{if(failed)throw Error('restore');};await h.c.reloadExternal(h.event,false);assert.equal(h.c.externalUncertain,true);assert.equal(h.c.operation,true);assert(!h.calls.some(c=>c[0]==='finish'));failed=false;await h.c.externalRetry();assert(h.calls.some(c=>c[0]==='finish'&&c[1]===false));
});
test('newer notifications coalesce and unchanged clears only notices, not a content baseline',()=>{
 const h=harness();h.c.queueExternalChange(h.event);h.c.queueExternalChange({...h.event,version:3});h.c.queueExternalChange({...h.event,version:2});assert.equal(h.c.externalPending.get('a').version,3);h.c.queueExternalChange({...h.event,version:4,status:'unchanged'});assert.equal(h.c.externalPending.size,0);assert.equal(h.owner.history.text,'raw');
});
test('inactive candidate replacement is text-only and does not construct editor DOM or activate it',()=>{
 const h=harness();Object.assign(h.c,{MdDocHistory:history});vm.runInContext(definition('applyExternalDocument'),h.c);const inactive={state:{id:'b'},history:history.create('before')};h.c.applyExternalDocument({id:'b',kind:'txt',text:'x\r\ny\r',readOnly:true},inactive,null,null);assert.equal(inactive.history.text,'x\ny\n');assert.equal(inactive.state.text,'x\r\ny\r');assert.equal(h.c.documentState.id,'a');assert.equal(inactive.history.canUndo,false);
});
