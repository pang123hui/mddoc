const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
let clock=0;const root={isConnected:true,getClientRects:()=>[{}],readOnly:false,disabled:false,value:'hello',selectionStart:1,selectionEnd:3,selectionDirection:'forward',focus(){c.document.activeElement=this;},getAttribute:()=>null};
const rich={...root,getAttribute:()=> 'true'},other={...root};let dialog=false,focused=true;
const listeners={};const c={window:{addEventListener(type,fn){listeners[type]=fn;}},loading:false,operation:false,documentState:{id:'1'},editRevision:0,sourceMode:true,editor:{vditor:{ir:{element:rich}}},$:()=>root,performance:{now:()=>clock},document:{activeElement:root,hasFocus:()=>focused,querySelector:()=>dialog?{}:null}};
vm.createContext(c);vm.runInContext(fs.readFileSync('prototypes/webview2/menu-selection.js','utf8'),c);const api=c.window.prototypeSelectAll,t='a'.repeat(32);
assert(api.prepare(t));assert(api.consume(t));assert(!api.consume(t));
for(const mutate of [()=>c.editRevision++,()=>c.documentState={id:'2'},()=>c.sourceMode=false,()=>root.selectionEnd++,()=>root.value+='!',()=>c.document.activeElement=other,()=>clock+=10001,()=>dialog=true,()=>c.operation=true,()=>root.readOnly=true]){
 c.sourceMode=true;c.operation=false;dialog=false;root.readOnly=false;c.document.activeElement=root;assert(api.prepare(t));mutate();assert(!api.consume(t));assert(!api.consume(t));
}
root.readOnly=false;c.operation=false;dialog=false;c.sourceMode=true;c.document.activeElement=root;assert(api.prepare(t));assert(!api.consume('b'.repeat(32)));assert(!api.consume(t));
assert(!api.prepare('invalid'));focused=false;assert(api.prepare(t));assert(!api.consume(t));
console.log('SelectAll handshake: one-use, TTL, identity/revision/mode/selection/focus/busy guards passed.');
// Extend fake input with transaction-specific behavior, without using OS clipboard.
root.setRangeText=function(text,start,end){this.value=this.value.slice(0,start)+text+this.value.slice(end);this.selectionStart=this.selectionEnd=start+text.length;};
let boundaries=0,inputs=0;c.TextEncoder=TextEncoder;c.Event=Event;c.captureSelection=()=>({});c.onInput=()=>{inputs++;c.editRevision++;};c.session={history:{boundary(){boundaries++;},select(){}}};
function reset(){focused=true;dialog=false;c.operation=false;c.sourceMode=true;c.document.activeElement=root;root.readOnly=false;root.value='alpha beta';root.selectionStart=0;root.selectionEnd=5;}
reset();assert(api.prepare(t));assert.equal(api.collect(t).text,'alpha');assert.equal(root.value,'alpha beta');assert.equal(boundaries,0);api.cancel(t);assert(!api.commitCut(t));assert.equal(root.value,'alpha beta');
reset();assert(api.prepare(t));api.collect(t);root.value='changed';assert(!api.commitCut(t));assert.equal(root.value,'changed');assert.equal(boundaries,0);
reset();assert(api.prepare(t));api.collect(t);assert(api.commitCut(t));assert.equal(root.value,' beta');assert.equal(boundaries,2);assert.equal(inputs,1);assert(!api.commitCut(t));
console.log('Cut transaction: collect/cancel/stale text do not mutate; one successful commit and one history boundary pair.');

// Plain-text paste performs capacity checks before any input/history mutation.
c.sessions=new Map();function budgets(){return [{id:c.documentState.id,bytes:0},...Array.from(c.sessions,([id,v])=>({id,bytes:Math.min(12*1024*1024,new TextEncoder().encode(v.history.text).length)}))];}reset();assert(api.prepare(t));assert(api.commitPaste(t,'safe',budgets()));assert.equal(root.value,'safe beta');
reset();assert(api.prepare(t));const pasteBoundary=boundaries;assert.throws(()=>api.commitPaste(t,'X'.repeat(12*1024*1024),budgets()));assert.equal(root.value,'alpha beta');assert.equal(boundaries,pasteBoundary);
reset();c.sessions.set('other',{history:{text:'Y'.repeat(24*1024*1024)}});assert(api.prepare(t));assert.throws(()=>api.commitPaste(t,'safe',budgets()));assert.equal(root.value,'alpha beta');c.sessions.clear();
reset();assert(api.prepare(t));root.selectionEnd++;assert(!api.commitPaste(t,'safe',budgets()));assert.equal(root.value,'alpha beta');
function key(extra={}){return {key:'x',ctrlKey:true,shiftKey:false,altKey:false,metaKey:false,isTrusted:true,repeat:false,isComposing:false,preventDefault(){},stopImmediatePropagation(){},...extra};}
reset();listeners.keydown(key());assert(api.prepareKeyboard(t));assert.equal(api.collect(t).text,'alpha');api.cancel(t);
reset();listeners.keydown(key());root.selectionEnd++;assert(!api.prepareKeyboard(t));
reset();listeners.keydown(key());c.editRevision++;assert(!api.prepareKeyboard(t));
reset();listeners.keydown(key({repeat:true}));assert(!api.prepareKeyboard(t));
reset();listeners.keydown(key({isTrusted:false}));assert(!api.prepareKeyboard(t));
reset();listeners.keydown(key());clock+=501;assert(!api.prepareKeyboard(t));
console.log('Plain-text paste budget/stale checks and synchronous keyboard snapshot expiry/change rejection passed.');

for(const mutation of [()=>{c.documentState={id:'different'};},()=>{c.sourceMode=false;},()=>{c.document.activeElement=other;}]){reset();listeners.keydown(key());mutation();assert(!api.prepareKeyboard(t));}
reset();listeners.keydown(key({isComposing:true}));assert(!api.prepareKeyboard(t));
reset();listeners.keydown(key({altKey:true}));assert(!api.prepareKeyboard(t));
reset();assert(api.prepare(t));assert(api.canPaste(t));root.selectionEnd++;assert(!api.canPaste(t));assert(!api.commitPaste(t,'plain',budgets()));assert.equal(root.value,'alpha beta');
console.log('Keyboard doc/mode/focus/composition/AltGr and paste preflight stale rejection passed.');

reset();root.value='A'.repeat(8*1024*1024);root.selectionStart=root.selectionEnd=0;assert(api.prepare(t));const unseenBoundary=boundaries;assert.throws(()=>api.commitPaste(t,'B'.repeat(1024*1024),[{id:c.documentState.id,bytes:8*1024*1024},{id:'unvisited1',bytes:8*1024*1024},{id:'unvisited2',bytes:8*1024*1024}]));assert.equal(root.value.length,8*1024*1024);assert.equal(boundaries,unseenBoundary);console.log('Unvisited host documents count toward the paste session budget.');

// Isolated callback simulation only: isTrusted here is a fake field, not real browser authorization.
let notices=[];c.window.toast=message=>notices.push(message);
function pasteEvent(options={}){let prevented=false,stopped=false,reads=0;const event={isTrusted:true,target:root,clipboardData:{types:['text/plain'],files:[],getData(){reads++;return 'P😀';}},preventDefault(){prevented=true;},stopImmediatePropagation(){stopped=true;},...options};listeners.paste(event);return {prevented,stopped,reads};}
function pasteReset(){reset();c.tabs=[{id:c.documentState.id,utf8Bytes:10}];notices=[];}
pasteReset();const beforePaste=inputs;let routed=pasteEvent();assert(routed.prevented&&routed.stopped);assert.equal(root.value,'P😀 beta');assert.equal(inputs,beforePaste+1);
for(const types of [['text/plain','text/html'],['text/plain','text/rtf'],['text/plain','Files'],['text/plain','unknown']]){pasteReset();const before=inputs;routed=pasteEvent({clipboardData:{types,files:[],getData(){throw Error('Non-plain format read');}}});assert(!routed.prevented);assert.equal(inputs,before);}
pasteReset();routed=pasteEvent({isTrusted:false});assert(!routed.prevented);assert.equal(root.value,'alpha beta');
for(const mutate of [()=>c.operation=true,()=>root.readOnly=true,()=>focused=false,()=>dialog=true,()=>c.document.activeElement=other]){pasteReset();mutate();const before=inputs;routed=pasteEvent();assert(routed.prevented);assert.equal(root.value,'alpha beta');assert.equal(inputs,before);assert(notices.length);}
for(const text of ['', 'bad\0text', 'bad\ud800']){pasteReset();const before=inputs;pasteEvent({clipboardData:{types:['text/plain'],files:[],getData:()=>text}});assert.equal(root.value,'alpha beta');assert.equal(inputs,before);assert(notices.length);}
pasteReset();c.tabs.push({id:'unvisited',utf8Bytes:12*1024*1024},{id:'other2',utf8Bytes:12*1024*1024});const beforeReject=inputs;pasteEvent();assert.equal(root.value,'alpha beta');assert.equal(inputs,beforeReject);
pasteReset();assert(api.prepare(t));pasteEvent();assert.equal(root.value,'alpha beta');api.cancel(t);
console.log('Simulated pure browser paste routes: synchronous source commit, mixed-format pass-through, no reads for mixed formats, focus/busy/invalid-text/session/pending rejection passed. Real trusted keyboard paste still requires native validation.');

// Expired native menu snapshots must not permanently occupy browser paste.
pasteReset();assert(api.prepare(t));clock+=10001;pasteEvent();assert.equal(root.value,'P😀 beta');assert(!notices.length);
// Exact TTL stays occupied; only expired state is removed.
pasteReset();assert(api.prepare(t));clock+=10000;pasteEvent();assert.equal(root.value,'alpha beta');assert(notices.length);clock++;pasteEvent();assert.equal(root.value,'P😀 beta');
// Validate the final replacement, including boundaries inside a surrogate pair.
for(const id of ['source','document-search-query','document-search-replacement'])for(const [start,end] of [[1,2],[2,3],[2,2]]){
 pasteReset();root.id=id;root.value='A😀B';root.selectionStart=start;root.selectionEnd=end;const beforeInputs=inputs,beforeBoundaries=boundaries;assert(api.prepare(t));assert.throws(()=>api.commitPaste(t,'X',budgets()),/Unicode/);assert.equal(root.value,'A😀B');assert.equal(inputs,beforeInputs);assert.equal(boundaries,beforeBoundaries);
 pasteEvent({clipboardData:{types:['text/plain'],files:[],getData:()=> 'X'}});assert.equal(root.value,'A😀B');assert.equal(inputs,beforeInputs);assert.equal(boundaries,beforeBoundaries);assert(notices.some(x=>/Unicode/.test(x)));
}
delete root.id;pasteReset();root.value='A😀B';root.selectionStart=1;root.selectionEnd=3;pasteEvent();assert.equal(root.value,'AP😀B');
console.log('Expired menu snapshots recover; exact TTL still rejects; source/search final Unicode split boundaries reject before mutation.');
