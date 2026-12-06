'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
// Exercise the actual renderer function without Electron/layout timing noise.
const renderer=fs.readFileSync(path.join(__dirname,'../src/ui/renderer.js'),'utf8');
const start=renderer.indexOf('function captureSelection('),end=renderer.indexOf('function restoreSelection(',start);
assert(start>=0&&end>start);const capture=renderer.slice(start,end);
function harness(sourceMode){let reads=0,scroll=420;const element={selectionStart:7,selectionEnd:12,get scrollTop(){reads++;return scroll;},contains:()=>false};const context={viewportLayout:null,sourceMode,sourceScroll:90,richScroll:180,$:()=>element,editor:{vditor:{ir:{element}}},getSelection:()=>({rangeCount:0})};vm.createContext(context);vm.runInContext(capture,context);return {context,get reads(){return reads;},set scroll(value){scroll=value;},capture:fresh=>vm.runInContext(`captureSelection(${!!fresh})`,context)};}
test('source edit selection snapshots use cached viewport without reading scrollTop',()=>{const h=harness(true);for(let i=0;i<10;i++){const view=h.capture(false);assert.equal(view.start,7);assert.equal(view.end,12);assert.equal(view.scroll,90);}assert.equal(h.reads,0);assert.equal(h.capture(true).scroll,420);assert.equal(h.reads,1);h.scroll=600;assert.equal(h.capture(false).scroll,420);assert.equal(h.reads,1);});
test('rich edit selection snapshots also avoid geometry; explicit navigation refreshes it',()=>{const h=harness(false);assert.equal(h.capture(false).scroll,180);assert.equal(h.reads,0);assert.equal(h.capture(true).scroll,420);assert.equal(h.reads,1);assert.equal(h.capture(false).scroll,420);assert.equal(h.reads,1);});

test('only explicit rich navigation captures a viewport anchor',()=>{const h=harness(false);let calls=0;h.context.viewportLayout={cached(){return null;},capture(){calls++;return {index:4,offset:-12};}};h.capture(false);assert.equal(calls,0);assert.equal(h.capture(true).viewportAnchor.index,4);assert.equal(calls,1);h.capture(false);assert.equal(calls,1);});
