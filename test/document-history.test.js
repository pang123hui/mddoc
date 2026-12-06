'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create,change}=require('../src/ui/document-history');
test('history deltas preserve Unicode and exact Markdown across undo/redo',()=>{const start='# 原始\n\n**字**\n',h=create(start);h.select({mode:'source',start:3,end:3});h.record(start+'追加😀',{mode:'source',start:19,end:19});assert.equal(h.undo().text,start);assert.equal(h.redo().text,start+'追加😀');assert.equal(h.stats.undo,1);});
test('save and mode boundaries do not reset history, and new edits invalidate redo',()=>{const h=create('base');h.record('base one');h.boundary();h.record('base two');assert.equal(h.undo().text,'base one');h.boundary();assert.equal(h.undo().text,'base');assert.equal(h.undo(),null);h.redo();h.record('other');assert.equal(h.redo(),null);assert.equal(h.undo().text,'base one');});
test('adjacent typing groups, replace-all is a single separate transaction',()=>{const h=create('');h.record('a',null,true);h.record('ab',null,true);h.record('abc',null,true);assert.equal(h.stats.undo,1);h.boundary();h.record('replacement');assert.equal(h.undo().text,'abc');assert.equal(h.undo().text,'');});
test('history trims oldest entries, keeping latest oversized operation undoable',()=>{const h=create('initial',{maxBytes:400,maxEntries:2});h.record('one');h.record('two');h.record('three');assert(h.stats.trimmed);assert.equal(h.undo().text,'two');assert.equal(h.undo().text,'one');assert.equal(h.undo(),null);h.record('x'.repeat(5000));assert.equal(h.stats.undo,1);assert.equal(h.undo().text,'one');});
test('unchanged normalization and selection are not editing operations',()=>{const h=create('a');assert.equal(h.record('a',{mode:'source',start:1,end:1}),false);assert.equal(h.canUndo,false);assert.deepEqual(change('abc','abXc'),{start:2,removed:'',inserted:'X'});});
function referenceChange(before,after){let start=0,end=before.length,tail=after.length;while(start<end&&start<tail&&before[start]===after[start])start++;while(end>start&&tail>start&&before[end-1]===after[tail-1]){end--;tail--;}return {start,removed:before.slice(start,end),inserted:after.slice(start,tail)};}
function assertDelta(before,after){const delta=change(before,after);assert.deepEqual(delta,referenceChange(before,after));assert.equal(before.slice(0,delta.start)+delta.inserted+before.slice(delta.start+delta.removed.length),after);const h=create(before);h.record(after);if(before!==after){assert.equal(h.undo().text,before);assert.equal(h.redo().text,after);}}
test('chunk boundaries retain exact deltas, including split UTF-16 surrogate pairs',()=>{for(const length of [0,1,8191,8192,8193,16383,16384,16385]){const before='x'.repeat(length)+'😀\r\n汉字e\u0301'+'tail'.repeat(5000);for(const at of [0,Math.max(0,length-1),length,length+1,length+2,before.length]){for(const removed of [0,1,3,8192])assertDelta(before,before.slice(0,at)+'🧪new\n'+before.slice(at+removed));}assertDelta(before,before);assertDelta(before,'');assertDelta('',before);}});
test('randomized multi-span edits match the original minimal delta and undo exactly',()=>{let seed=0x12345678;const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};const atoms=['abc','汉字','😀','\r\n','\t','e\u0301','**x**'];for(let i=0;i<240;i++){const before=Array.from({length:30+random(120)},()=>atoms[random(atoms.length)].repeat(1+random(60))).join('');let after=before;for(let edit=0;edit<1+random(5);edit++){const at=random(after.length+1),count=random(Math.min(8194,after.length-at)+1);after=after.slice(0,at)+atoms[random(atoms.length)].repeat(random(200))+after.slice(at+count);}assertDelta(before,after);}});
test('multi-MiB delta detection bounds JavaScript character reads to boundary chunks',()=>{const before='0123456789abcdef'.repeat(131072);for(const at of [0,1,8191,8192,1048576,before.length-1,before.length]){for(const removed of [0,1,20]){const after=before.slice(0,at)+'NEW😀'+before.slice(at+removed);let reads=0;const counted=text=>new Proxy(new String(text),{get(target,key){if(typeof key==='string'&&/^\d+$/.test(key))reads++;const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});assert.deepEqual(change(counted(before),counted(after)),referenceChange(before,after));assert(reads<=32772,`Expected bounded boundary reads, got ${reads} at ${at}`);}}});

test('bounded detached slices preserve threshold edges and arbitrary UTF-16 units',()=>{
 for(const parent of [65535,65536,65537,1048576])for(const length of [0,1,12,13,32,64,4095,4096,4097]){
  const prefix='x'.repeat(100),tail='y'.repeat(parent-100-length);
  const a='\ud800\udc00\udfff\ud800\u4e2d\u6587\r\n'.repeat(Math.ceil(length/8)).slice(0,length);
  const b='\ud801\udc01\udffe\ud802\u6587\u4e2d\n\r'.repeat(Math.ceil(length/8)).slice(0,length);
  assertDelta(prefix+a+tail,prefix+b+tail);
 }
 const large='x'.repeat(65536);assertDelta(large+'\ud83d\ude00',large+'\ud83d\ude01');
 assertDelta(large+'\ud800',large+'\udfff');assertDelta(large,'z'.repeat(large.length));
});
test('large-parent grouped inserts retain selections, boundaries and redo invalidation',()=>{
 const initial='x'.repeat(65536),h=create(initial),at=100;let expected=initial;
 const before={mode:'source',start:at,end:at};h.select(before);
 for(let i=0;i<6;i++){const addition=('\ud800\u4e2d'+String(i)).repeat(8);const pos=at+i*addition.length;expected=expected.slice(0,pos)+addition+expected.slice(pos);h.record(expected,{mode:'source',start:pos+addition.length,end:pos+addition.length},true);}
 assert.equal(h.stats.undo,1);assert.equal(h.stats.bytes,128+2*(expected.length-initial.length));
 const after=h.undo();assert.equal(after.text,initial);assert.deepEqual(after.selection,before);
 assert.equal(h.redo().text,expected);h.boundary();h.record(expected+'end',null,true);assert.equal(h.stats.undo,2);
 h.undo();h.undo();assert.equal(h.stats.redo,2);h.record(initial+'new');assert.equal(h.stats.redo,0);assert.equal(h.stats.bytes,134);assert.equal(h.undo().text,initial);
});
test('detached deltas keep entry/byte trimming and latest oversized undo contracts',()=>{
 const initial='x'.repeat(65536);let text=initial;const h=create(initial,{maxBytes:520,maxEntries:3}),states=[initial];
 for(let i=0;i<6;i++){const pos=100+i*64;text=text.slice(0,pos)+String.fromCharCode(65+i).repeat(32)+text.slice(pos+32);states.push(text);h.record(text);}
 assert.equal(h.stats.undo,2);assert.equal(h.stats.bytes,512);assert.equal(h.stats.trimmed,true);
 assert.equal(h.undo().text,states[5]);assert.equal(h.undo().text,states[4]);assert.equal(h.undo(),null);
 assert.equal(h.redo().text,states[5]);assert.equal(h.redo().text,states[6]);assert.equal(h.stats.bytes,512);
 const huge='z'.repeat(100000);h.record(huge);assert.equal(h.stats.undo,1);assert(h.stats.bytes>h.stats.maxBytes);
 assert.equal(h.undo().text,states[6]);assert.equal(h.redo().text,huge);
 const entries=create(initial,{maxEntries:1});entries.record(initial+'one');entries.record(initial+'two');assert.equal(entries.stats.undo,1);assert.equal(entries.undo().text,initial+'one');
});
