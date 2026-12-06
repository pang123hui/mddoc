'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {patch}=require('./patch-heading-ids');
const bytes=fs.readFileSync('src/ui/vendor/vditor/dist/js/lute/lute.min.js');
function load(code){const c={console,setTimeout,clearTimeout,TextDecoder,TextEncoder};vm.createContext(c);vm.runInContext(code,c);return c.Lute.New();}
const a=load(bytes.toString()),b=load(patch(bytes));
assert.throws(()=>patch(Buffer.concat([bytes,Buffer.from('\n')])),/input changed/);
let count=0;
function check(md){
 const original=a.Md2VditorIRDOM(md),adapted=b.Md2VditorIRDOM(md);assert.equal(adapted,original);
 const spinA=a.SpinVditorIRDOM(original),spinB=b.SpinVditorIRDOM(original);assert.equal(spinB,spinA);
 assert.equal(b.VditorIRDOM2Md(spinB),a.VditorIRDOM2Md(spinA));
 assert.equal(b.Md2HTML(md),a.Md2HTML(md));count++;
}
const titles=['A','A-','A--','A---','中文','中文-','é','é','😀','--','constructor','__proto__','a b','a-b','a_b','', 'A {#same}','B {#same}'];
a.SetHeadingID(true);b.SetHeadingID(true);
check('');check(Array(500).fill('# Section\n\ntext').join('\n\n'));
for(const t of titles)check([t,t+'-',t,t+'--',t].map(x=>'# '+x).join('\n\n'));
let seed=20261109;const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
for(let round=0;round<70;round++){
 const headings=Array.from({length:5+Math.floor(rnd()*45)},()=>`${'#'.repeat(1+Math.floor(rnd()*6))} ${titles[Math.floor(rnd()*titles.length)]}`);
 check(headings.join('\n\n'));check(headings.reverse().join('\n\n'));
}
check('> # A\n>\n> ## A\n\n- item\n\n  ### A\n\n# A\n\n[TOC]\n\n# A-\n');
// Fresh and reused engines both must be independent of prior calls.
const fresh=load(patch(bytes));assert.equal(fresh.Md2VditorIRDOM('# A\n\n# A'),b.Md2VditorIRDOM('# A\n\n# A'));
console.log(`Lute heading full-output equivalence passed: ${count} fixtures, IR/spin/Markdown/HTML, seeded permutations and repeated calls.`);
