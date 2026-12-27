'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {strictMermaidConfig,patchVditorMermaidPolicy}=require('../scripts/vditor-mermaid-policy-patch');
test('lazy Mermaid initialization enforces strict policy and themed defaults without mutation',()=>{
 const input={securityLevel:'loose',htmlLabels:true,startOnLoad:true,maxTextSize:1e9,maxEdges:1e9,secure:[],theme:'dark',themeCSS:'*{fill:red}',flowchart:{htmlLabels:true,useMaxWidth:true},sequence:{showSequenceNumbers:true}};
 const original=structuredClone(input),out=strictMermaidConfig(input);
 assert.deepEqual(input,original);
 assert.equal(out.securityLevel,'strict');
 assert.equal(out.htmlLabels,false);
 assert.equal(out.startOnLoad,false);
 assert.equal(out.suppressErrorRendering,false);
 assert.equal(out.maxTextSize,50000);
 assert.equal(out.maxEdges,1000);
 assert.equal(out.theme,'base');
 assert.equal(out.fontSize,16);
 assert.ok(out.fontFamily.includes('Microsoft YaHei'));
 assert.equal(out.themeVariables.darkMode,true);
 assert.equal(out.themeVariables.primaryColor,'#303831');
 assert.equal(out.themeVariables.edgeLabelBackground,'#272d28');
 assert.ok(out.themeCSS.includes('rx:6px'));
 assert.notEqual(out.themeCSS,input.themeCSS);
 assert.equal(out.flowchart.htmlLabels,false);
 assert.equal(out.flowchart.useMaxWidth,true);
 assert.equal(out.flowchart.wrappingWidth,210);
 assert.deepEqual(out.sequence,input.sequence);
 assert.deepEqual(out.secure,['secure','securityLevel','startOnLoad','maxTextSize','suppressErrorRendering','maxEdges','htmlLabels','themeCSS']);
});
test('light mode and export Mermaid initialization uses warm paper neutral palette',()=>{
 const out=strictMermaidConfig({flowchart:{useMaxWidth:true}});
 assert.equal(out.theme,'base');
 assert.equal(out.themeVariables.darkMode,false);
 assert.equal(out.themeVariables.primaryColor,'#f6f7f5');
 assert.equal(out.themeVariables.primaryBorderColor,'#cfd5cd');
 assert.equal(out.themeVariables.edgeLabelBackground,'#fffefa');
 assert.equal(out.flowchart.htmlLabels,false);
 assert.equal(out.flowchart.useMaxWidth,true);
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
