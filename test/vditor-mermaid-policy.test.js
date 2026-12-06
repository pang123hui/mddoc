'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {strictMermaidConfig,patchVditorMermaidPolicy}=require('../scripts/vditor-mermaid-policy-patch');
test('lazy Mermaid initialization enforces the existing strict policy without mutation',()=>{
 const input={securityLevel:'loose',htmlLabels:true,startOnLoad:true,maxTextSize:1e9,maxEdges:1e9,secure:[],theme:'dark',flowchart:{htmlLabels:true,useMaxWidth:true},sequence:{showSequenceNumbers:true}};
 const original=structuredClone(input),out=strictMermaidConfig(input);
 assert.deepEqual(input,original);assert.equal(out.securityLevel,'strict');assert.equal(out.htmlLabels,false);assert.equal(out.startOnLoad,false);assert.equal(out.maxTextSize,50000);assert.equal(out.maxEdges,1000);assert.deepEqual(out.flowchart,{htmlLabels:false,useMaxWidth:true});assert.equal(out.theme,'dark');assert.deepEqual(out.sequence,input.sequence);assert.deepEqual(out.secure,['securityLevel','startOnLoad','maxTextSize','maxEdges','htmlLabels']);
});
test('guarded Mermaid adapter composes existing patches and produces valid JavaScript',()=>{
 const bytes=fs.readFileSync(require.resolve('vditor/dist/index.min.js'));
 const out=patchVditorMermaidPolicy(bytes);new vm.Script(out);
 assert.equal(out.split('mermaid.initialize((function strictMermaidConfig').length,2);
 assert.ok(out.includes('function createScriptLoader'));assert.ok(out.includes('function installCodeBoundaryRepair'));
 assert.throws(()=>patchVditorMermaidPolicy(Buffer.concat([bytes,Buffer.from(' ')])),/changed/);
});
test('plain application startup does not eagerly include Mermaid',()=>{
 const html=fs.readFileSync('src/ui/index.html','utf8');assert.ok(!html.includes('mermaid.min.js'));
});
