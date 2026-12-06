'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const history=require('../src/ui/document-history');
const renderer=fs.readFileSync(require('node:path').join(__dirname,'../src/ui/renderer.js'),'utf8');
function definition(name){const start=renderer.indexOf('function '+name+'('),end=renderer.indexOf('\nfunction ',start+1);return renderer.slice(start,end<0?undefined:end);}
function harness(initial=''){
 const owner={history:history.create(initial)},target={value:initial,closest:()=>true,blur(){end();}};
 const context={session:owner,composition:null,loading:false,sourceMode:true,cleanText:initial,documentState:{dirty:false},changedTimer:null,queueMicrotask,setTimeout,clearTimeout,syncCommitted:async()=>{},toast:()=>{},captureSelection:()=>({mode:'source',start:target.value.length,end:target.value.length}),current:()=>target.value,historyIcons:()=>{},onInput:()=>{context.captureEdit(target.value,true);}};
 vm.createContext(context);
 for(const name of ['captureEdit','finishComposition','startComposition','endComposition','guardCompositionControl'])vm.runInContext(definition(name),context);
 const begin=()=>context.startComposition({target}),end=()=>context.endComposition({target});
 const input=value=>{target.value=value;context.onInput();};
 return {context,owner,target,begin,end,input,tick:()=>context.composition?.done||Promise.resolve()};
}
test('cancelled spelling never enters history; previous committed candidate undoes atomically',async()=>{
 const h=harness();h.begin();h.input('n');h.input('ni');assert.equal(h.owner.history.text,'');h.input('尼');h.end();await h.tick();assert.equal(h.owner.history.text,'尼');
 h.begin();h.input('尼h');h.input('尼ha');h.input('尼hao');h.context.captureEdit('尼hao');assert.equal(h.owner.history.text,'尼');h.input('尼');h.end();await h.tick();
 assert.equal(h.owner.history.stats.undo,1);assert.equal(h.owner.history.undo().text,'');assert.equal(h.owner.history.redo().text,'尼');
});
test('separate committed compositions stay separate from adjacent typing',async()=>{
 const h=harness();h.input('a');h.begin();h.input('ani');h.input('a你');h.end();await h.tick();h.begin();h.input('a你hao');h.input('a你好');h.end();await h.tick();h.input('a你好!');
 for(const expected of ['a你好','a你','a',''])assert.equal(h.owner.history.undo().text,expected);
});
test('cancelled replacement preserves redo and baseline dirty state',async()=>{
 const h=harness('原文');h.input('改写');h.owner.history.undo();h.target.value='原文';h.begin();h.input('hao');h.input('原文');h.end();await h.tick();
 assert.equal(h.owner.history.text,'原文');assert.equal(h.context.documentState.dirty,false);assert.equal(h.owner.history.redo().text,'改写');
});
test('composition completion cannot write to a different session',async()=>{
 const h=harness('A');h.begin();h.input('Ahao');h.end();const next={history:history.create('B')};h.context.session=next;await h.tick();assert.equal(next.history.text,'B');assert.equal(h.owner.history.text,'A');assert.equal(h.context.composition,null);
});
test('compositionend reads final DOM after synchronous end listeners, not event data',async()=>{
 const h=harness();h.begin();h.input('ni');h.end();h.target.value='你';await h.tick();assert.equal(h.owner.history.text,'你');assert.equal(h.owner.history.stats.undo,1);
});

test('duplicate final input in a later task creates no additional undo entry',async()=>{
 const h=harness();h.begin();h.input('ni');h.target.value='你';h.end();await h.tick();await new Promise(resolve=>setTimeout(resolve,0));h.input('你');assert.equal(h.owner.history.stats.undo,1);assert.equal(h.owner.history.undo().text,'');
});
test('settlement refuses an unended composition without persisting provisional text',async()=>{
 const h=harness('原文');h.context.document={activeElement:h.target,body:{}};h.target.blur=()=>{};h.target.focus=()=>{};h.begin();h.input('原文hao');await assert.rejects(h.context.settleComposition(),/输入法/);assert.equal(h.owner.history.text,'原文');assert.equal(h.owner.history.stats.undo,0);
});

test('next-task final value replaces provisional spelling before history capture',async()=>{
 const h=harness();h.begin();h.input('ni');h.end();setTimeout(()=>h.input('你'),0);await h.tick();assert.equal(h.owner.history.text,'你');assert.equal(h.owner.history.stats.undo,1);assert.equal(h.owner.history.undo().text,'');
});
test('immediate second composition closes first without merging or stale callback',async()=>{
 const h=harness();h.begin();h.input('你');h.end();h.begin();h.input('你好');h.end();await h.tick();assert.equal(h.owner.history.stats.undo,2);assert.equal(h.owner.history.undo().text,'你');assert.equal(h.owner.history.undo().text,'');
});

test('ordinary beforeinput after a candidate closes it, composition final beforeinput does not',async()=>{
 const h=harness(),events={};Object.assign(h.context,{editor:{vditor:{undo:{}}},document:{addEventListener:(name,fn)=>events[name]=fn},historyAction:()=>{}});vm.runInContext(renderer.split('\n').find(line=>line.startsWith('function installHistory('))+'\ninstallHistory();',h.context);
 h.begin();h.input('你');h.end();events.beforeinput({target:h.target,inputType:'insertFromComposition',isComposing:false});assert(h.context.composition);events.beforeinput({target:h.target,inputType:'insertText',isComposing:false});assert.equal(h.context.composition,null);h.input('你!');assert.equal(h.owner.history.undo().text,'你');assert.equal(h.owner.history.undo().text,'');
});
test('finalization errors reach a waiting operation without hanging or global throws',async()=>{
 const h=harness();h.context.document={activeElement:h.target,body:{}};h.begin();h.target.value='你';h.context.onInput=()=>{throw Error('Synthetic finalization failure');};h.end();await assert.rejects(h.context.settleComposition(),/Synthetic finalization/);assert.equal(h.context.composition,null);
});

test('rich candidate guards control pointerdown mousedown and click once, not editor or finished input',()=>{
 const h=harness(),control={},notifications=[];h.begin();h.context.sourceMode=false;h.target.contains=node=>node===h.target;h.context.toast=message=>notifications.push(message);let prevented=0,stopped=0;
 const event={target:{closest:()=>control},preventDefault:()=>prevented++,stopImmediatePropagation:()=>stopped++};
 for(const type of ['pointerdown','mousedown','click'])h.context.guardCompositionControl({...event,type});assert.equal(prevented,3);assert.equal(stopped,3);assert.equal(notifications.length,1);
 h.context.guardCompositionControl({...event,target:{closest:()=>h.target}});assert.equal(prevented,3);
 h.context.composition.ended=true;h.context.guardCompositionControl(event);assert.equal(prevented,3);
 h.context.composition.ended=false;h.context.sourceMode=true;h.context.guardCompositionControl(event);assert.equal(prevented,3);
});
