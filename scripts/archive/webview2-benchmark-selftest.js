'use strict';
// Pure validation tests: no GUI, processes, ports, profiles, or output files.
const assert=require('node:assert/strict');
const {fixture,parseMetrics,compareRows}=require('./webview2-benchmark');
for(const n of [256,102400,1048576])assert.equal(Buffer.byteLength(fixture(n)),n);
assert.deepEqual(parseMetrics('[{"pid":1,"workingSetBytes":100,"privateBytes":50}]\r\n[ANOMALY] host diagnostic'),[{pid:1,workingSetBytes:100,privateBytes:50}]);
assert.throws(()=>parseMetrics('[ANOMALY] only diagnostic'),/JSON not found/);
assert.throws(()=>parseMetrics('[]'),/empty/);
const target={width:1304,height:835};
const row=()=>({completed:true,processCoverageVerified:true,loadedSha256:'same',window:{innerWidth:1304,innerHeight:835,devicePixelRatio:1,visibility:'visible',hasFocus:true,mode:'rich',documentLength:256}});
assert.equal(compareRows(row(),row(),target).comparable,true);
for(const key of ['innerWidth','innerHeight','devicePixelRatio','visibility','hasFocus','mode','documentLength']){const a=row(),b=row();b.window[key]='different';assert.equal(compareRows(a,b,target).comparable,false,key);}
for(const key of ['completed','processCoverageVerified','loadedSha256']){const a=row(),b=row();b[key]=false;assert.equal(compareRows(a,b,target).comparable,false,key);}
const a=row(),b=row();a.window.innerHeight=b.window.innerHeight=861;assert(compareRows(a,b,target).mismatches.includes('requestedViewportNotMet'));
assert.equal(compareRows(undefined,undefined,target).comparable,false);
console.log('PASS: exact fixtures, noisy metrics parser, matched-view comparison and rejection boundaries. No app launched.');
