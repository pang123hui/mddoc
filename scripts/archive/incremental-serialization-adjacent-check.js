'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {lute,cases,splitGenerated}=require('./incremental-serialization-check');const {createAdjacentBlockSerializer}=require('./incremental-serialization-prototype');
const report={method:'Mandatory oracle adjacent-context shadow experiment',pairs:0,candidates:0,fallBacks:0,mismatches:[],editChecks:0};
for(const [an,am] of Object.entries(cases))for(const [bn,bm]of Object.entries(cases)){
 const html=lute.Md2VditorIRDOM(am+'\n\n'+bm),blocks=splitGenerated(html),p=createAdjacentBlockSerializer(h=>lute.VditorIRDOM2Md(h)),r=p.evaluate(html,blocks);report.pairs++;assert.equal(r.output,lute.VditorIRDOM2Md(html));
 if(r.candidate!==null){report.candidates++;if(r.candidate!==r.output)report.mismatches.push({an,bn,candidate:r.candidate,full:r.output});}else report.fallBacks++;
 // Real cache invalidation cases: text edit, insertion, deletion, reordering.
 for(const edited of [blocks.map((b,i)=>i===0?b.replace(/中文/g,'修改后的中文'):b),['<p data-block="0">inserted</p>',...blocks],blocks.slice(1),blocks.toReversed()]){const h=edited.join(''),v=p.evaluate(h,edited);assert.equal(v.output,lute.VditorIRDOM2Md(h));if(v.candidate!==null)assert.equal(v.candidate,v.output,an+'/'+bn+' edited candidate');report.editChecks++;}
}
assert.deepEqual(report.mismatches,[],'Adjacent-context candidate differs');
for(const html of ['<p></p><p>b</p>','<p>a</p><p><br></p><p>b</p>','<p>a<wbr>b</p><p>b</p>']){const p=createAdjacentBlockSerializer(h=>lute.VditorIRDOM2Md(h));const r=p.evaluate(html,splitGenerated(html));assert.equal(r.output,lute.VditorIRDOM2Md(html));if(r.candidate!==null)assert.equal(r.candidate,r.output);}
const out=path.join(__dirname,'../test-output/incremental-serialization-adjacent.json');fs.writeFileSync(out,JSON.stringify(report,null,2));console.log(report);
