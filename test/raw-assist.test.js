'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../src/ui/raw-assist'),'utf8');
function fixture(options={}){
 const nodes=new Map(['#raw-assist','#raw-diagnostic','#raw-preview-open'].map(id=>[id,{hidden:false,textContent:'',disabled:false,title:''}])),timers=new Map(),workers=[];let serial=0,state={id:'a',kind:'json'},text='{}';
 class Worker{constructor(url){assert.equal(url,'code-analysis.js');if(options.constructorError)throw Error('worker construction failed');this.terminated=0;workers.push(this);}postMessage(payload){if(options.postError)throw Error('worker send failed');this.payload=payload;}terminate(){this.terminated++;}}
 function node(tag){return {tag,children:[],isConnected:true,textContent:'',listeners:{},setAttribute(){},append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},addEventListener(type,fn){this.listeners[type]=fn;},showModal(){},close(){this.closed=true;},remove(){this.isConnected=false;},focus(){},querySelector(selector){return this.children.find(n=>'.'+n.className===selector);}};}
 const body=node('body'),document={querySelector:s=>nodes.get(s),createElement:node,createTextNode:text=>({textContent:text}),createDocumentFragment:()=>node('fragment'),body,activeElement:node('button')};
 const c={Worker,document,clearTimeout:id=>timers.delete(id),setTimeout:(fn,ms)=>{const id=++serial;timers.set(id,{fn,ms});return id;}};
 vm.createContext(c);vm.runInContext(source,c);const api=c.MdDocRawAssist.create({getState:()=>state,getText:()=>text});
 return {api,nodes,workers,timers,body,update(next=state,value=text){state=next;text=value;api.update(state,text);},runDelay(ms){const entry=[...timers].find(([,timer])=>timer.ms===ms);assert(entry,'expected pending '+ms);timers.delete(entry[0]);entry[1].fn();},get note(){return nodes.get('#raw-diagnostic').textContent;}};
}
test('JSON checks debounce and dispose stops the single worker; Markdown does not create a worker',()=>{
 const h=fixture();h.update();assert.equal(h.workers.length,0);h.runDelay(450);assert.equal(h.workers.length,1);assert.equal(h.workers[0].payload.text,'{}');h.api.dispose();assert.equal(h.workers[0].terminated,1);assert.equal(h.timers.size,0);h.update({id:'md',kind:'markdown'},'# Heading');assert.equal(h.nodes.get('#raw-assist').hidden,true);assert.equal(h.workers.length,1);
});
test('oversized JSON remains editable without posting content or enabling huge previews',()=>{
 const h=fixture();h.update({id:'large',kind:'json'},' '.repeat(1024*1024+1));assert.equal(h.workers.length,0);assert.equal(h.timers.size,0);assert.match(h.note,/已跳过/);assert.equal(h.nodes.get('#raw-preview-open').disabled,true);
});
test('old message cannot replace current diagnostic after switching documents',()=>{
 const h=fixture();h.update();h.runDelay(450);const old=h.workers[0];h.update({id:'b',kind:'json'},'{');h.runDelay(450);const next=h.workers[1];old.onmessage({data:{diagnostic:'OLD'}});assert.notEqual(h.note,'OLD');assert.equal(next.terminated,0);next.onmessage({data:{diagnostic:'CURRENT'}});assert.equal(h.note,'CURRENT');assert.equal(next.terminated,1);
});
test('queued stale worker error cannot terminate the newer worker or overwrite its status',()=>{
 const h=fixture();h.update();h.runDelay(450);const old=h.workers[0];h.update({id:'b',kind:'json'},'{');h.runDelay(450);const next=h.workers[1],before=h.note;old.onerror();assert.equal(next.terminated,0);assert.equal(h.note,before);next.onmessage({data:{diagnostic:'CURRENT'}});assert.equal(h.note,'CURRENT');
});
test('queued stale timeout cannot terminate the newer worker or overwrite its status',()=>{
 const h=fixture();h.update();h.runDelay(450);const timeout=[...h.timers.values()].find(t=>t.ms===2000).fn;h.update({id:'b',kind:'json'},'{');h.runDelay(450);const next=h.workers[1],before=h.note;timeout();assert.equal(next.terminated,0);assert.equal(h.note,before);
});

test('preview close removes its DOM and terminates only its worker; repeated preview starts fresh',()=>{
 const h=fixture();h.update({id:'c',kind:'c'},'int x;');h.nodes.get('#raw-preview-open').onclick();const first=h.workers[0],dialog=h.body.children.at(-1);assert.equal(first.payload.preview,true);const exit=dialog.children[0].children[1];exit.onclick();assert.equal(first.terminated,1);assert.equal(dialog.isConnected,false);assert.equal(h.timers.size,0);
 h.nodes.get('#raw-preview-open').onclick();const next=h.workers[1];first.onerror();assert.equal(next.terminated,0);next.onmessage({data:{diagnostic:'current',tokens:[[0,3,'keyword']]}});assert.equal(next.terminated,1);assert.equal(h.note,'current');h.api.dispose();assert.equal(h.body.children.at(-1).isConnected,false);
});


test('closing a pending JSON preview settles cancellation for click and Escape without restarting checks',()=>{
 for(const escape of [false,true]){
  const h=fixture();h.update();h.runDelay(450);h.nodes.get('#raw-preview-open').onclick();const active=h.workers.at(-1),dialog=h.body.children.at(-1),timeout=[...h.timers.values()].find(t=>t.ms===2000).fn;
  if(escape){let prevented=false;dialog.listeners.cancel({preventDefault(){prevented=true;}});assert.equal(prevented,true);}else dialog.children[0].children[1].onclick({type:'click'});
  assert.equal(active.terminated,1);assert.equal(dialog.isConnected,false);assert.match(h.note,/已取消/);assert.equal(h.timers.size,0);const before=h.note;
  h.update();assert.equal(h.timers.size,0);active.onmessage({data:{diagnostic:'STALE'}});active.onmessageerror();timeout();assert.equal(h.note,before);assert.equal(h.timers.size,0);
 }
});

test('closing a completed JSON preview preserves its diagnostic',()=>{
 const h=fixture();h.update();h.nodes.get('#raw-preview-open').onclick();h.workers[0].onmessage({data:{diagnostic:'JSON valid',tokens:[]}});h.body.children.at(-1).children[0].children[1].onclick({type:'click'});assert.equal(h.note,'JSON valid');assert.equal(h.timers.size,0);
});

test('internal switch and dispose do not schedule checks; obsolete dialog controls cannot close its replacement',()=>{
 const h=fixture();h.update();h.nodes.get('#raw-preview-open').onclick();const old=h.body.children.at(-1);h.update({id:'c',kind:'c'},'int x;');assert.equal(h.timers.size,0);assert.equal(old.isConnected,false);
 h.nodes.get('#raw-preview-open').onclick();const active=h.workers.at(-1),dialog=h.body.children.at(-1);old.children[0].children[1].onclick({type:'click'});old.listeners.cancel({preventDefault(){}});assert.equal(active.terminated,0);assert.equal(dialog.isConnected,true);assert.equal(h.timers.size,1);
 h.api.dispose();assert.equal(active.terminated,1);assert.equal(dialog.isConnected,false);assert.equal(h.timers.size,0);
});

test('worker analysis error replaces preview loading text and clears its deadline',()=>{
 const h=fixture();h.update({id:'c',kind:'c'},'int x;');h.nodes.get('#raw-preview-open').onclick();const active=h.workers[0],pre=h.body.children.at(-1).children[2];active.onmessage({data:{error:'分析未完成，原文仍可编辑和保存。'}});
 assert.equal(active.terminated,1);assert.equal(h.timers.size,0);assert.match(h.note,/未完成/);assert.equal(pre.textContent,'int x;');assert.match(h.body.children.at(-1).children[1].textContent,/未着色原文/);assert.notEqual(pre.textContent,'正在生成…');
});

test('messageerror settles current preview while stale messageerror cannot affect the next owner',()=>{
 const h=fixture();h.update({id:'a',kind:'c'},'int a;');h.nodes.get('#raw-preview-open').onclick();const old=h.workers[0];h.update({id:'b',kind:'c'},'int b;');h.nodes.get('#raw-preview-open').onclick();const active=h.workers[1],pre=h.body.children.at(-1).children[2];old.onmessageerror();assert.equal(active.terminated,0);assert.equal(h.timers.size,1);
 active.onmessageerror();assert.equal(active.terminated,1);assert.equal(h.timers.size,0);assert.match(h.note,/不可用/);assert.equal(pre.textContent,'int b;');
});

test('synchronous worker construction and post failures leave no timeout that can overwrite the failure',()=>{
 for(const options of [{constructorError:true},{postError:true}]){
  const h=fixture(options);h.update({id:'c',kind:'c'},'int x;');h.nodes.get('#raw-preview-open').onclick();assert.equal(h.timers.size,0);assert.match(h.note,/不可用/);assert.equal(h.body.children.at(-1).children[2].textContent,'int x;');if(options.postError)assert.equal(h.workers[0].terminated,1);
 }
});


test('queued callbacks from an already completed worker cannot overwrite the settled result',()=>{
 const h=fixture();h.update();h.runDelay(450);const active=h.workers[0],timeout=[...h.timers.values()].find(t=>t.ms===2000).fn;active.onmessage({data:{diagnostic:'COMPLETE'}});assert.equal(h.note,'COMPLETE');assert.equal(h.timers.size,0);
 active.onerror();active.onmessageerror();timeout();active.onmessage({data:{diagnostic:'LATE'}});assert.equal(h.note,'COMPLETE');assert.equal(h.timers.size,0);
});


test('timeout fallback preserves exact bounded text and ignores stale completion',()=>{
 const prefix='<img src=x onerror=alert(1)>\n',text=prefix+'x'.repeat(256*1024-prefix.length);
 const h=fixture();h.update({id:'c',kind:'c'},text);h.nodes.get('#raw-preview-open').onclick();const w=h.workers[0];h.runDelay(2000);
 const dialog=h.body.children.at(-1);assert.equal(dialog.children[2].textContent,text);assert.match(dialog.children[1].textContent,/超时.*未着色原文/);assert.equal(h.timers.size,0);assert.equal(w.terminated,1);
 w.onmessage({data:{diagnostic:'LATE',tokens:[]}});assert.match(h.note,/超时/);assert.equal(dialog.children[2].textContent,text);
 h.api.dispose();assert.equal(dialog.isConnected,false);
});

test('oversized manual preview bypass cannot create worker or fallback text',()=>{
 const h=fixture(),text='x'.repeat(256*1024+1);h.update({id:'c',kind:'c'},text);h.nodes.get('#raw-preview-open').onclick();assert.equal(h.workers.length,0);assert.notEqual(h.body.children.at(-1).children[2].textContent,text);assert.equal(h.timers.size,0);
});

test('JSON error location reveals jump button and forwards location on click, then hides when valid',()=>{
 const nodes=new Map(['#raw-assist','#raw-diagnostic','#raw-preview-open','#raw-jump-error'].map(id=>[id,{hidden:true,textContent:'',disabled:false,title:''}]));
 const timers=new Map(),workers=[],jumps=[];let serial=0,state={id:'j',kind:'json'},text='{"a":}';
 class Worker{constructor(){workers.push(this);}postMessage(){}terminate(){}}
 const c={Worker,document:{querySelector:s=>nodes.get(s)},clearTimeout:id=>timers.delete(id),setTimeout:(fn,ms)=>{const id=++serial;timers.set(id,{fn,ms});return id;}};
 vm.createContext(c);vm.runInContext(source,c);
 const api=c.MdDocRawAssist.create({getState:()=>state,getText:()=>text,onJumpError:loc=>jumps.push(loc)});
 api.update(state,text);[...timers.values()][0].fn();
 workers[0].onmessage({data:{diagnostic:'JSON 语法未通过',errorLocation:{line:1,column:6,offset:5}}});
 assert.equal(nodes.get('#raw-jump-error').hidden,false);
 nodes.get('#raw-jump-error').onclick();
 assert.deepEqual(jumps,[{line:1,column:6,offset:5}]);
 text='{"a":1}';api.update(state,text);
 assert.equal(nodes.get('#raw-jump-error').hidden,true);
 api.dispose();
});
