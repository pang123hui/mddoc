'use strict';
// Counterfactual comparison from current product source. Does not modify product files.
// Run: node test/statistics-ascii-benchmark.js
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),os=require('node:os'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {scan:productScan}=require('../src/ui/document-statistics');
const productSource=productScan.toString();
const oldPredicate='if(!whitespace.test(String.fromCodePoint(point)))count++;';
const newPredicate='if(point<=0x7f ? !(point===0x20||(point>=0x09&&point<=0x0d)) : !whitespace.test(String.fromCodePoint(point)))count++;';
const isOld=productSource.split(oldPredicate).length===2,isNew=productSource.split(newPredicate).length===2;
assert.notEqual(isOld,isNew,'Expected exactly one recognized product predicate');
const original=isOld?productSource:productSource.replace(newPredicate,oldPredicate);
const candidateSource=isNew?productSource:productSource.replace(oldPredicate,newPredicate);
// Both sides are built identically. Only the recognized predicate differs.
const oldScan=Function('whitespace','return ('+original+');')(/\s/u);
const candidate=Function('whitespace','return ('+candidateSource+');')(/\s/u);
const report={createdAt:new Date().toISOString(),node:process.version,v8:process.versions.v8,cpu:os.cpus()[0]?.model,sourceSha256:crypto.createHash('sha256').update(productSource).digest('hex'),productSource,productPredicate:isOld?'old':'ascii-fast-path',original,candidateSource,method:'Counterfactual baseline/candidate: exact recognized old/new predicate replacement in the full current scan, both compiled with identical Function construction. CPU-only same-process paired/alternating 9 rounds after warmup; no GUI. Fixed-clock and real 4 ms budget runs include full scan functions. Not an allocation, process-memory, native input or UI benchmark.',equivalence:[],results:[]};
function trace(fn,text,limit,ticks=false){let index=0,count=0,clock=0,steps=[];const now=()=>ticks?clock++:0;while(index<text.length){const next=fn(text,index,count,limit,now,4);assert(next.index>index);({index,count}=next);steps.push({index,count});}return {steps,clock,index,count};}
const ascii=Array.from({length:128},(_,i)=>String.fromCharCode(i)).join('');
const boundaries='A\t\n\r\v\f \u00a0\u1680\u2000\u200a\u2028\u2029\u202f\u205f\u3000\ufeff\u0085\u200b\u180e\ud800X\udc00\ud83d\ude00e\u0301';
for(const text of ['',ascii,boundaries,(ascii+boundaries).repeat(70)])for(const limit of [1,2,3,127,1023,1024,4097,65536])for(const ticking of [false,true])assert.deepEqual(trace(candidate,text,limit,ticking),trace(oldScan,text,limit,ticking));
report.equivalence.push('128 ASCII, Unicode whitespace/near-neighbours, lone surrogates and pairs, 8 chunk sizes, fixed/ticking fake clocks: identical per-slice indices/counts/clock calls');
for(let start=0;start<boundaries.length;start++)assert.deepEqual(candidate(boundaries,start,17,3,()=>0),oldScan(boundaries,start,17,3,()=>0));
report.equivalence.push('All starting UTF-16 offsets including inside a pair preserve original behavior');
// Full scalar-domain check in bounded chunks, rather than one huge temporary string.
for(let base=0;base<=0x10ffff;base+=2048){let text='';for(let point=base;point<Math.min(base+2048,0x110000);point++)text+=String.fromCodePoint(point);assert.deepEqual(trace(candidate,text,127),trace(oldScan,text,127));}
report.equivalence.push('All U+0000..U+10FFFF values and surrogate code units match original in bounded chunks');
let oldCalls=0,newCalls=0;const instrumentOld=Function('whitespace','return ('+original+');')({test:c=>{oldCalls++;return /\s/u.test(c);}}),instrumentNew=Function('whitespace','return ('+candidateSource+');')({test:c=>{newCalls++;return /\s/u.test(c);}});
trace(instrumentOld,ascii,65536);trace(instrumentNew,ascii,65536);assert.equal(oldCalls,128);assert.equal(newCalls,0);report.asciiPredicateCalls={old:oldCalls,candidate:newCalls};
const units={ascii:'int value = 123;\n',mixed:'abc \u4e2d\u6587\nvalue=12;\t',emoji:'\ud83d\ude00\ud83d\ude42\ud83d\ude80 x\n',whitespace:' \t\n\r\v\f    a ',unicode:boundaries};
function consume(fn,text,mode){let index=0,count=0,segments=0;const now=mode==='fixed'?()=>0:()=>performance.now();while(index<text.length){({index,count}=fn(text,index,count,65536,now,4));segments++;}return {count,index,segments};}
for(const [name,unit] of Object.entries(units))for(const size of [65536,1048576]){
 const text=unit.repeat(Math.ceil(size/unit.length)).slice(0,size);const expected=consume(oldScan,text,'fixed').count;
 for(const mode of ['fixed','budgeted']){
  for(let i=0;i<2;i++){consume(oldScan,text,mode);consume(candidate,text,mode);}
  const rows={old:[],candidate:[]};for(let round=0;round<9;round++)for(const label of (round%2?['candidate','old']:['old','candidate'])){const start=performance.now(),result=consume(label==='old'?oldScan:candidate,text,mode),ms=performance.now()-start;assert.equal(result.count,expected);rows[label].push({round,ms,...result});}
  const stats=items=>{const values=items.map(x=>x.ms).sort((a,b)=>a-b);return {medianMs:values[4],minMs:values[0],maxMs:values.at(-1)};};
  const entry={name,utf16Units:text.length,utf8Bytes:Buffer.byteLength(text),mode,rows,old:stats(rows.old),candidate:stats(rows.candidate)};report.results.push(entry);console.log(JSON.stringify({name,size,mode,old:entry.old,candidate:entry.candidate}));
 }
}
report.passed=true;const out=path.resolve(__dirname,'..','test-output','statistics-ascii-'+Date.now());fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('OUTPUT',out);
