'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),markdownit=require('markdown-it');
const src=fs.readFileSync('src/ui/renderer.js','utf8'),start=src.indexOf('let calloutReferenceSource='),end=src.indexOf('async function renderCalloutPreview',start),code=src.slice(start,end);
test('callout reference reconstruction preserves escaped labels and titles',()=>{
 const text=String.raw`[a[b]\c]: https://example.com/ "Title"

[dollar$&]: https://example.org/ "Other"`;
 const scope={session:{history:{text}},markdownit};vm.createContext(scope);vm.runInContext(code,scope);const suffix=scope.calloutReferenceDefinitions();
 const first={},second={},md=markdownit();md.block.parse(text,md,first,[]);md.block.parse(suffix,md,second,[]);assert.deepEqual(second.references,first.references);assert.equal(scope.calloutReferenceDefinitions(),suffix);assert(!suffix.includes('async function'));
 scope.session.history.text='[a]: https://changed.example/';assert.match(scope.calloutReferenceDefinitions(),/changed\.example/);
});

function contextHarness(text=''){
 const counters={parses:0,refreshes:0};const scope={session:{history:{text}},sourceMode:false,markdownit(...args){const md=markdownit(...args),parse=md.block.parse;md.block.parse=function(...values){counters.parses++;return parse.apply(this,values);};return md;},calloutEditor:{refreshContext(){counters.refreshes++;}}};vm.createContext(scope);vm.runInContext(code,scope);return {scope,counters,cache:()=>vm.runInContext('({source:calloutReferenceSource,suffix:calloutReferenceSuffix})',scope)};
}
test('no callout skips full reference parse and drops an old single-entry cache',()=>{
 const h=contextHarness('[ref]: https://example.invalid/\n');h.scope.refreshCalloutReferences();assert.equal(h.counters.parses,0);h.scope.calloutReferenceDefinitions();assert.equal(h.counters.parses,1);h.scope.refreshCalloutReferences();assert.equal(h.counters.parses,1);assert.equal(h.cache().source,null);assert.equal(h.cache().suffix,'');assert.equal(h.counters.refreshes,0);
 assert(src.includes('flush().then(refreshCalloutReferences)'));
});
test('first preview after removal and changed definition resolves fresh references lazily',()=>{
 const h=contextHarness(':::callout !\n[link][ref]\n:::\n\n[ref]: https://old.invalid/\n');assert.match(h.scope.calloutReferenceDefinitions(),/old.invalid/);h.scope.session.history.text='[ref]: https://new.invalid/\n';h.scope.refreshCalloutReferences();assert.equal(h.cache().source,null);h.scope.session.history.text=':::callout !\n[link][ref]\n:::\n\n[ref]: https://new.invalid/\n';assert.match(h.scope.calloutReferenceDefinitions(),/new.invalid/);assert.equal(h.counters.parses,2);
});
test('live callout context updates once and definition removal clears previews',()=>{
 const h=contextHarness(':::callout !\n[link][ref]\n:::\n\n[ref]: https://old.invalid/\n');h.scope.calloutReferenceDefinitions();h.scope.session.history.text=h.scope.session.history.text.replace('old.invalid','new.invalid');h.scope.refreshCalloutReferences();assert.equal(h.counters.refreshes,1);h.scope.refreshCalloutReferences();assert.equal(h.counters.parses,2);assert.equal(h.counters.refreshes,1);h.scope.session.history.text=':::callout !\n[link][ref]\n:::\n';h.scope.refreshCalloutReferences();assert.equal(h.cache().suffix,'');assert.equal(h.counters.refreshes,2);
});
test('source mode and absent sessions do no eager reference work',()=>{
 const h=contextHarness(':::callout !\nx\n:::\n\n[ref]: https://example.invalid/');h.scope.sourceMode=true;h.scope.refreshCalloutReferences();h.scope.sourceMode=false;h.scope.session=null;h.scope.refreshCalloutReferences();assert.equal(h.counters.parses,0);assert.equal(h.counters.refreshes,0);
});
test('every accepted opener retains the fast-path literal, including BOM and marker whitespace',()=>{
 const syntax=require('../src/ui/callout-syntax');for(const opener of [':::callout',':::callout !',':::callout\tMarker','\ufeff:::callout ?']){const text=opener+'\nbody\n:::\n';assert.equal(syntax.scan(text).length,1);assert(text.includes(':::callout'));}for(const opener of [':::CALLOUT',':::Callout',' :::callout','::: callout'])assert.equal(syntax.scan(opener+'\nbody\n:::\n').length,0);
});
