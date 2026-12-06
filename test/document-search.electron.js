'use strict';
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const out=path.resolve('test-output','search-async-'+Date.now()); fs.mkdirSync(out,{recursive:true});
let app;
(async()=>{
  app=await electron.launch({args:['.'],env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});
  const page=await app.firstWindow(); await page.waitForFunction(()=>window.appReady);
  await page.evaluate(fs.readFileSync(path.resolve('src/ui/document-search.js'),'utf8'));
  const result=await page.evaluate(async()=>{
    const tick=()=>new Promise(r=>setTimeout(r,0));
    let text='alpha alpha', release, calls=[], edits=[], errors=[];
    const source=document.createElement('textarea'); document.body.append(source); source.focus();
    const ctrl=MdDocSearch.createController({getText:()=>text,onError:e=>errors.push(e.message),
      revealMatch:async(match,{isCurrent})=>{calls.push(match.start); await new Promise(r=>release=r); if(isCurrent())source.focus();},
      applyTextEdit:async(next)=>{edits.push(next);text=next;return true;}});
    ctrl.open({replace:true});
    const panel=document.querySelectorAll('#document-search'); const p=panel[panel.length-1];
    const q=p.querySelector('#document-search-query'), r=p.querySelector('#document-search-replacement');
    q.value='alpha'; q.dispatchEvent(new Event('input')); await tick();
    const first=release; ctrl.next(); first(); await tick();
    release(); await tick();
    const focusRestored=document.activeElement===q;
    // Replacement must wait for the outstanding navigation.
    ctrl.previous(); await tick(); r.value='beta'; r.focus();
    const replacing=ctrl.replaceCurrent(); await tick(); const waited=edits.length===0;
    release(); await tick(); await tick(); if(release)release(); await replacing;
    const singleEdit=edits.length===1 && text==='beta alpha';
    // Close cancels an in-flight reveal and queued replacement.
    q.value='alpha'; q.dispatchEvent(new Event('input')); await tick();
    const canceled=ctrl.replaceAll(); ctrl.close(); release(); await canceled; await tick();
    const canceledEdit=edits.length===1;
    // Async failure is observed, not an unhandled promise rejection.
    ctrl.destroy();
    const failed=MdDocSearch.createController({getText:()=>text,applyTextEdit:()=>{},revealMatch:async()=>{throw Error('expected reveal failure');},onError:e=>errors.push(e.message)});
    failed.open(); const panels=document.querySelectorAll('#document-search'); const fq=panels[panels.length-1].querySelector('#document-search-query');
    fq.value='alpha'; fq.dispatchEvent(new Event('input')); await tick(); await tick(); failed.destroy(); source.remove();
    return {focusRestored,waited,singleEdit,canceledEdit,calls,errors};
  });
  assert.equal(result.focusRestored,true); assert.equal(result.waited,true); assert.equal(result.singleEdit,true); assert.equal(result.canceledEdit,true);
  assert.deepEqual(result.errors,['expected reveal failure']);
  console.log('PASS async reveal sequencing, focus, replacement wait, close cancellation, and error handling',result);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(app)await app.close();});
