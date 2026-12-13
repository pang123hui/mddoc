const assert=require('node:assert/strict');const {lute,cases,splitGenerated}=require('./incremental-serialization-check');const {createAdjacentBlockSerializer}=require('./incremental-serialization-prototype');
let seed=7123;function rand(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}
const fragments=Object.entries(cases).filter(([k])=>!['footnotes','references','math','html','toc','breaks'].includes(k)).map(x=>x[1]);let candidates=0,fallbacks=0;
for(let n=0;n<250;n++){let md=Array.from({length:1+rand(7)},()=>fragments[rand(fragments.length)]).join('\n\n'),h=lute.Md2VditorIRDOM(md),r=createAdjacentBlockSerializer(s=>lute.VditorIRDOM2Md(s)).evaluate(h,splitGenerated(h));assert.equal(r.output,lute.VditorIRDOM2Md(h));if(r.candidate!==null){assert.equal(r.candidate,r.output,'seeded case '+n);candidates++;}else fallbacks++;}
console.log({seed:7123,cases:250,candidates,fallbacks});
