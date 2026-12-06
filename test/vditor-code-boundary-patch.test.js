'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {patchVditorCodeBoundary,repairCodeBoundaryCaret,installCodeBoundaryRepair,readCodeCopyText,keyupAnchor}=require('../scripts/vditor-code-boundary-patch');
function fixture(text='const answer = 42;\n'){
 const calls=[],classes=new Set(['vditor-ir__node']),node={nodeType:3,data:text},block={getAttribute:()=> 'code-block',classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}};
 const code={tagName:'CODE',scrollIntoView:options=>calls.push(['scroll',options])},source={firstElementChild:code,classList:{contains:x=>x==='vditor-ir__marker--pre'}},preview={parentElement:block,previousElementSibling:source};
 node.parentElement={closest:()=>preview};
 const selection={rangeCount:1,isCollapsed:true,focusNode:node,anchorNode:node,removeAllRanges:()=>calls.push(['clear']),addRange:r=>calls.push(['range',r])};
 const document={defaultView:{getSelection:()=>selection},createTreeWalker:()=>{let done=false;return {nextNode:()=>done?null:(done=true,node)};},createRange:()=>({getBoundingClientRect:()=>({height:19,top:10,bottom:29}),setStart:(n,o)=>calls.push(['start',n,o]),collapse:x=>calls.push(['collapse',x])})};
 const root={getBoundingClientRect:()=>({top:0,bottom:100}),scrollTop:0,ownerDocument:document,contains:n=>n===node};document.activeElement=root;
 return {root,node,code,selection,preview,source,block,classes,calls,event:{key:'End',ctrlKey:true}};
}
test('strictly limited to collapsed focused Ctrl/Meta End in IR code previews',()=>{
 for(const override of [{key:'Home'},{key:'ArrowDown'},{ctrlKey:false},{shiftKey:true},{altKey:true},{isComposing:true}]){
  const f=fixture();assert.equal(repairCodeBoundaryCaret(f.root,{...f.event,...override}),false);assert.deepEqual(f.calls,[]);
 }
 for(const mutate of [f=>f.selection.isCollapsed=false,f=>f.selection.rangeCount=0,f=>f.root.ownerDocument.activeElement={},f=>f.block.getAttribute=()=> 'math-block',f=>f.code.tagName='SPAN',f=>f.source.classList.contains=()=>false]){
  const f=fixture();mutate(f);assert.equal(repairCodeBoundaryCaret(f.root,f.event),false);assert.deepEqual(f.calls,[]);
 }
});
test('positions visible source endpoint without modifying text or dispatching input',()=>{
 for(const text of ['const answer = 42;\n','\n','plain','two\n\n']){
  const f=fixture(text);assert.equal(repairCodeBoundaryCaret(f.root,f.event),true);assert.equal(f.node.data,text);assert(f.classes.has('vditor-ir__node--expand'));
  assert.deepEqual(f.calls.find(x=>x[0]==='start'),['start',f.node,text.length-(text.endsWith('\n')?1:0)]);
 }
 const f=fixture();assert.equal(repairCodeBoundaryCaret(f.root,{key:'End',metaKey:true}),true);
});
test('pinned vendor patch composes existing loader repair, parses and rejects drift',()=>{
 const raw=fs.readFileSync(path.join(__dirname,'../node_modules/vditor/dist/index.min.js'));
 const patched=patchVditorCodeBoundary(raw);assert.equal(raw.toString().split(keyupAnchor).length,2);assert(patched.includes('repairCodeBoundaryCaret'));assert(patched.includes('createScriptLoader'));assert.doesNotThrow(()=>new vm.Script(patched));
 assert.throws(()=>patchVditorCodeBoundary(Buffer.concat([raw,Buffer.from('\n')])),/input changed/);
 assert.throws(()=>patchVditorCodeBoundary(Buffer.from(patched)),/input changed/);
});
test('captured CtrlEnd tolerates modifier-release order and initially expanded selection',()=>{
 for(const collapsed of [true,false])for(const firstUp of ['End','Control','Meta']){
  const f=fixture(),listeners=new Map(),calls=[];f.selection.isCollapsed=collapsed;f.root.addEventListener=(name,fn)=>listeners.set(name,fn);f.root.firstChild={};f.root.lastChild={};
  installCodeBoundaryRepair(f.root,(root,event)=>calls.push({root,event}));
  listeners.get('keydown')({key:'End',ctrlKey:true});listeners.get('keyup')({key:firstUp,ctrlKey:false});listeners.get('keyup')({key:'End'});
  assert.equal(calls.length,1);assert.equal(calls[0].root,f.root);assert.equal(calls[0].event.key,'End');
 }
});
test('pending navigation is cancelled by new interaction, composition, rebuild or prevented default',()=>{
 for(const cancel of ['pointerdown','blur','compositionstart','keydown','rebuild','prevented']){
  const f=fixture(),listeners=new Map(),calls=[];f.root.addEventListener=(name,fn)=>listeners.set(name,fn);f.root.firstChild={};f.root.lastChild={};installCodeBoundaryRepair(f.root,()=>calls.push(1));
  const event={key:'End',ctrlKey:true};listeners.get('keydown')(event);
  if(cancel==='rebuild')f.root.lastChild={};else if(cancel==='prevented')event.defaultPrevented=true;else listeners.get(cancel)({key:'ArrowLeft'});
  listeners.get('keyup')({key:'End'});assert.deepEqual(calls,[],cancel);
 }
});
test('copy text is layout-independent only for IR previews, including cleaned chroma clones',()=>{
 const parent={tagName:'PRE',classList:{contains:x=>x==='vditor-ir__preview'}};
 const code={parentElement:parent,textContent:'const x = 1;\n',innerText:''};assert.equal(readCodeCopyText(code),code.textContent);
 const clone={parentElement:null,textContent:'cleaned chroma\n',innerText:''};assert.equal(readCodeCopyText(clone,code),clone.textContent);
 for(const other of [{tagName:'PRE',classList:{contains:()=>false}},{tagName:'DIV',classList:{contains:()=>true}},null])assert.equal(readCodeCopyText({...code,parentElement:other,innerText:'legacy display'}),'legacy display');
});