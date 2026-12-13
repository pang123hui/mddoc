'use strict';
// Recompute diagnostic conversion medians from preserved original observations.
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const ids=['1794229921519','1794229948802','1794230571344','1794230586415','1794230610381','1794230631577'];
const root=path.resolve(__dirname,'..');const order=['original','patched','patched','original','original','patched'];
const rows=ids.map((id,i)=>{const file=path.join(root,'test-output','webview2-frontend-home-'+id,'report.json'),r=JSON.parse(fs.readFileSync(file)),c=r.cases[0];assert(c.complete&&c.correctDocument);assert.equal(c.page.length,102400);assert.equal(c.page.mode,'rich');assert.deepEqual(c.page.window,{innerWidth:1304,innerHeight:835,devicePixelRatio:1,visibility:'visible',focus:true});const stage=n=>c.page.stages.find(x=>x.name===n).duration;return {pair:Math.floor(i/2)+1,kind:order[i],file,fixtureHash:c.hash,luteHash:r.luteSha256,setRichValueMs:stage('setRichValue'),loadDocumentMs:stage('loadDocument')};});
assert.equal(new Set(rows.map(r=>r.fixtureHash)).size,1);
const median=v=>v.sort((a,b)=>a-b)[Math.floor(v.length/2)];
const groups=Object.fromEntries(['original','patched'].map(kind=>{const x=rows.filter(r=>r.kind===kind);assert.equal(new Set(x.map(r=>r.luteHash)).size,1);return[kind,{count:x.length,setRichValueMedianMs:median(x.map(r=>r.setRichValueMs)),loadDocumentMedianMs:median(x.map(r=>r.loadDocumentMs))}]}));
const report={scope:'Home 100KiB repeated-heading conversion diagnostic, three pairs with original/patched then patched/original then original/patched order. Same-process instrumented reload, NOT cold startup or general app speed. First-pair host snapshot frozen for later pairs; subsequent warning UI fix separately regression-tested.',rows,medians:groups};
const dest=path.join(root,'test-output','webview2-frontend-home-1794230631577','three-pair-summary.json');fs.writeFileSync(dest,JSON.stringify(report,null,2));console.log(JSON.stringify(groups));console.log(dest);
