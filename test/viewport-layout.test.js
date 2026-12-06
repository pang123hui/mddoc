'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{create,CLASS_NAME}=require('../src/ui/viewport-layout');
function fixture(supported=true){const classes=new Set(),changes=[],handlers={},frames=new Map();let counter=0,reads=0;return {handlers,frames,get reads(){return reads;},element:{addEventListener(name,fn){handlers[name]=fn;},removeEventListener(name){delete handlers[name];},get scrollHeight(){reads++;return 1000;},ownerDocument:{defaultView:{CSS:{supports:()=>supported},requestAnimationFrame(fn){frames.set(++counter,fn);return counter;},cancelAnimationFrame(id){frames.delete(id);}}},classList:{toggle(name,on){changes.push([name,on]);if(on)classes.add(name);else classes.delete(name);},remove(name){classes.delete(name);}}},classes,changes};}
test('offscreen layout only enables above the existing large-document threshold',()=>{const f=fixture(),c=create(f.element);c.update(400000);assert.equal(c.enabled,false);c.update(400001);assert.equal(c.enabled,true);assert(f.classes.has(CLASS_NAME));c.update(500000);assert.equal(f.changes.length,1);c.update(0);assert.equal(c.enabled,false);assert.equal(f.classes.size,0);});
test('unsupported browsers preserve full layout without changing DOM content',()=>{const f=fixture(false),c=create(f.element);c.update(1048576);assert.equal(c.supported,false);assert.equal(c.enabled,false);assert.equal(f.changes.length,0);});
test('viewport controller validates sizes and can release its class',()=>{const f=fixture();assert.throws(()=>create(f.element,{threshold:-1}));const c=create(f.element,{threshold:2});assert.throws(()=>c.update(NaN));c.update(3);c.destroy();assert.equal(c.enabled,false);assert.equal(f.classes.size,0);});

test("whole-document selection resolves layout before default and restores after two frames",()=>{const f=fixture(),c=create(f.element);c.update(1000000);f.handlers.keydown({key:"ArrowDown"});assert.equal(f.reads,0);f.handlers.keydown({key:"a",ctrlKey:true});assert.equal(c.suspended,true);assert.equal(f.classes.has(CLASS_NAME),false);assert.equal(f.reads,1);let fn=f.frames.values().next().value;f.frames.clear();fn();assert.equal(c.suspended,true);fn=f.frames.values().next().value;f.frames.clear();fn();assert.equal(c.suspended,false);assert(f.classes.has(CLASS_NAME));});
test("document replacement and destroy cancel pending restoration",()=>{const f=fixture(),c=create(f.element);c.update(1000000);f.handlers.keydown({key:"a",ctrlKey:true});c.reset(1);assert.equal(f.frames.size,0);assert.equal(c.suspended,false);assert.equal(c.enabled,false);c.reset(1000000);f.handlers.keydown({key:"a",ctrlKey:true});c.destroy();assert.equal(f.frames.size,0);assert.equal(f.handlers.keydown,undefined);assert.equal(f.classes.size,0);});

test("word navigation with no selection does not force full-document geometry",()=>{const f=fixture(),c=create(f.element);c.update(1000000);for(const key of ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"])f.handlers.keydown({key,ctrlKey:true});assert.equal(f.reads,0);assert.equal(c.suspended,false);assert(f.classes.has(CLASS_NAME));});

test('navigation context is bounded, outside editable content and released on reset',()=>{
 const f=fixture(),r=f.element,styles=[],doc=r.ownerDocument;doc.activeElement=r;
 r.children=Array.from({length:1000},()=>({nodeType:1,parentElement:r}));
 const selection={anchorNode:r.children[100],focusNode:r.children[900]};
 doc.defaultView.getSelection=()=>selection;doc.head={append:s=>styles.push(s)};
 doc.createElement=tag=>({tag,textContent:'',remove(){this.removed=true;}});
 const c=create(r);c.update(1000000);f.handlers.keydown({key:'ArrowUp',ctrlKey:true});
 assert.equal(styles.length,1);assert.match(styles[0].textContent,/:nth-child\(n\+69\):nth-child\(-n\+133\)/);
 assert.match(styles[0].textContent,/:nth-child\(n\+869\):nth-child\(-n\+933\)/);
 assert.equal(f.reads,1);assert.equal(c.suspended,false);assert(f.classes.has(CLASS_NAME));
 f.handlers.keydown({key:'ArrowDown',ctrlKey:true});assert.equal(f.reads,1,'unchanged endpoints do not force layout again');
 c.reset(1);assert.equal(styles[0].textContent,'');assert.equal(r.children.length,1000);
 c.update(1000000);selection.anchorNode=selection.focusNode=r.children[0];f.handlers.keydown({key:'ArrowLeft',ctrlKey:true});
 assert.match(styles[0].textContent,/:nth-child\(n\+1\):nth-child\(-n\+33\)/);assert.equal(styles.length,1);
 c.destroy();assert.equal(styles[0].removed,true);
});

test('page navigation preserves containment and schedules focus visibility',()=>{const f=fixture(),c=create(f.element);c.update(1000000);f.handlers.keydown({key:'PageDown'});assert.equal(c.suspended,false);assert.equal(f.reads,0);assert(f.classes.has(CLASS_NAME));assert.equal(f.frames.size,1);});

test('tab anchor uses one hit-tested block and restores relative position without DOM references',()=>{
 const f=fixture(),r=f.element,doc=r.ownerDocument;let blockY=1150;const styles=[];r.scrollTop=1000;
 r.getBoundingClientRect=()=>({top:100,left:0,width:500,height:400});
 const b={nodeType:1,tagName:'P',textContent:'stable',parentElement:r,getBoundingClientRect:()=>({top:blockY-r.scrollTop})};r.children=[b];
 doc.elementFromPoint=()=>b;doc.head={append:s=>styles.push(s)};doc.createElement=()=>({textContent:'',remove(){}});
 const c=create(r);assert.equal(c.capture(),null);c.update(1000000);const anchor=c.capture();assert.deepEqual(anchor,{index:0,offset:50,signature:["P",6,"stable","stable"]});assert.deepEqual(c.cached(),anchor);
 blockY=4000;c.restore(anchor);assert.equal(r.scrollTop,3850);assert.equal(styles.length,1);assert.equal(c.suspended,false);
 blockY+=40;const fn=f.frames.values().next().value;f.frames.clear();fn();assert.equal(r.scrollTop,3890);
 c.restore(anchor);assert.equal(f.frames.size,1);f.handlers.pointerdown();assert.equal(f.frames.size,0);
 c.restore(anchor);f.handlers.keydown({key:'x'});assert.equal(f.frames.size,0);
 c.restore(anchor);f.handlers.wheel();assert.equal(f.frames.size,0);
 c.restore(anchor);c.reset(1);assert.equal(f.frames.size,0);assert.equal(c.restore(anchor),false);
});

test('cached history anchors are passive, coalesced, and fail closed after replacement',()=>{
 const f=fixture(),r=f.element,doc=r.ownerDocument;let geometry=0;const b={nodeType:1,tagName:'P',textContent:'anchor',parentElement:r,getBoundingClientRect:()=>{geometry++;return {top:150};}};r.children=[b];
 r.getBoundingClientRect=()=>{geometry++;return {top:100,left:0,width:500,height:400};};doc.elementFromPoint=()=>b;
 doc.head={append(){}};doc.createElement=()=>({textContent:'',remove(){}});
 const c=create(r);c.update(1000000);c.scheduleCapture();c.scheduleCapture();assert.equal(f.frames.size,1);assert.equal(geometry,0);
 const fn=f.frames.values().next().value;f.frames.clear();fn();const anchor=c.cached();assert.equal(anchor.index,0);const reads=geometry;
 for(let i=0;i<100;i++)assert.equal(c.cached().index,0);assert.equal(geometry,reads,'history snapshots do not read geometry');
 r.children[0]={...b};assert.equal(c.cached(),null,'detached/replaced block is not reused');r.children[0]=b;
 b.textContent='changed';r.scrollTop=900;c.restore(anchor);assert.equal(r.scrollTop,900,'changed target signature cannot use old position');
 c.scheduleCapture();c.reset(1);assert.equal(f.frames.size,0);assert.equal(c.cached(),null);
});

test('new input cannot strand full-layout suspension or run a stale navigation callback',()=>{const f=fixture(),c=create(f.element);c.update(1000000);f.handlers.keydown({key:'a',ctrlKey:true});assert(c.suspended);f.handlers.keydown({key:'PageDown'});assert.equal(c.suspended,false);assert(f.classes.has(CLASS_NAME));assert.equal(f.frames.size,1);f.handlers.pointerdown();assert.equal(f.frames.size,0);f.handlers.keydown({key:'a',ctrlKey:true});f.handlers.wheel();assert.equal(c.suspended,false);assert(f.classes.has(CLASS_NAME));assert.equal(f.frames.size,0);});

test('boundary navigation keeps offscreen layout instead of globally suspending',()=>{const f=fixture(),c=create(f.element);c.update(1000000);for(const key of ['Home','End']){f.handlers.keydown({key,ctrlKey:true});assert.equal(c.suspended,false);assert(f.classes.has(CLASS_NAME));}assert.equal(f.reads,0);});

test('crossing below the threshold cancels all old navigation work',()=>{const f=fixture(),c=create(f.element);c.update(1000000);f.handlers.keydown({key:'a',ctrlKey:true});assert(c.suspended);c.scheduleCapture();c.update(1);assert.equal(f.frames.size,0);assert.equal(c.suspended,false);assert.equal(c.enabled,false);c.update(1000000);assert(f.classes.has(CLASS_NAME));assert.equal(f.frames.size,0);});

test('external pointer and wheel cancel stale document navigation and listeners are released',()=>{const f=fixture(),events={},doc=f.element.ownerDocument;doc.addEventListener=(name,fn)=>{events[name]=fn;};doc.removeEventListener=name=>{delete events[name];};const c=create(f.element);c.update(1000000);f.handlers.keydown({key:'a',ctrlKey:true});events.pointerdown();assert.equal(f.frames.size,0);assert.equal(c.suspended,false);f.handlers.keydown({key:'End',ctrlKey:true});events.wheel();assert.equal(f.frames.size,0);c.destroy();assert.deepEqual(Object.keys(events),[]);});


test('late boundary frames reveal an existing empty LF line without changing selection',()=>{
 const f=fixture(),r=f.element,doc=r.ownerDocument;r.scrollTop=0;r.getBoundingClientRect=()=>({top:100,bottom:500});
 const block={nodeType:1,parentElement:r,closest:selector=>selector==='pre.vditor-ir__marker--pre'?block:null},node={nodeType:3,parentElement:block,data:'last\n\n'};r.children=[block];r.firstElementChild=r.lastElementChild=block;r.contains=n=>n===node;doc.activeElement=r;
 const selection={anchorNode:node,focusNode:node,focusOffset:5};doc.defaultView.getSelection=()=>selection;
 doc.head={append(){}};doc.createElement=()=>({textContent:'',remove(){}});let probes=0;
 doc.createRange=()=>({setStart(n,offset){assert.equal(n,node);assert.equal(offset,5);},collapse(value){assert.equal(value,true);},getBoundingClientRect:()=>({height:0}),cloneRange:()=>({setEnd(n,offset){assert.equal(n,node);assert.equal(offset,6);probes++;},getBoundingClientRect:()=>({height:20,top:900-r.scrollTop,bottom:920-r.scrollTop})})});
 const c=create(r);c.update(1000000);f.handlers.keydown({key:'End',ctrlKey:true});
 while(f.frames.size){const fn=f.frames.values().next().value;f.frames.clear();fn();}
 assert.equal(probes,2);assert.equal(r.scrollTop,792);assert.equal(node.data,'last\n\n');assert.equal(selection.focusNode,node);assert.equal(selection.focusOffset,5);assert.equal(c.suspended,false);
});
