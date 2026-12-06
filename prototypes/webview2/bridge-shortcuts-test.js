'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
let keydown,click;const sent=[],commands=[];const document={addEventListener(name,fn){if(name==='keydown')keydown=fn;if(name==='click')click=fn;},querySelector(){return null;}};
const window={addEventListener(){}};window.top=window;
vm.runInNewContext(fs.readFileSync('prototypes/webview2/bridge.js','utf8'),{window,document,chrome:{webview:{addEventListener(){},postMessage(message){sent.push(message);}}},Set,Map,Promise,Uint8Array});window.desktop.onCommand(c=>commands.push(c));
function key(key,flags={}){const event={key,ctrlKey:true,shiftKey:false,altKey:false,metaKey:false,isComposing:false,repeat:false,getModifierState(){return false;},preventDefault(){},stopImmediatePropagation(){},...flags};keydown(event);}
key('p');assert.deepEqual(commands.splice(0),['export-pdf']);key('P',{shiftKey:true});assert.deepEqual(commands.splice(0),['palette']);key('s');assert.deepEqual(commands.splice(0),['save']);key('S',{shiftKey:true});assert.deepEqual(commands.splice(0),['save-as']);
for(const flags of [{isComposing:true},{repeat:true},{metaKey:true},{getModifierState(){return true;}},{shiftKey:true,altKey:true}])key('p',flags);assert.equal(commands.length,0);
key('N',{shiftKey:true});key('z');key('y');assert.equal(commands.length,0);
key('Tab');key('Tab',{shiftKey:true});key('f',{altKey:true});assert.deepEqual(commands.splice(0),['next-tab','previous-tab','replace']);key('F11',{ctrlKey:false});assert.equal(sent.at(-1).name,'view');assert.deepEqual(Array.from(sent.at(-1).args),['fullscreen']);
console.log('Prototype exact shortcuts: 14 mappings/guards passed.');

const marker={classList:{contains:c=>c==='vditor-ir__marker--link'},textContent:'https://example.com/a?x=1'};
const target={closest:s=>({children:[marker]})};const event={target,button:0,ctrlKey:false,shiftKey:false,altKey:false,metaKey:false,preventDefault(){},stopImmediatePropagation(){}};
let before=sent.length;click(event);assert.equal(sent.length,before);
click({...event,ctrlKey:true});assert.equal(sent.at(-1).name,'openLink');assert.equal(sent.at(-1).args[0],marker.textContent);
before=sent.length;for(const flags of [{shiftKey:true},{altKey:true},{metaKey:true},{button:2}])click({...event,ctrlKey:true,...flags});assert.equal(sent.length,before);
console.log('IR explicit Ctrl-click and ordinary editing guards passed.');
