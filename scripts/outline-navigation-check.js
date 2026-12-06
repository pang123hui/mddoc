'use strict';
// Fresh hidden Electron, generated document only. Geometry/read counts are
// deterministic regression budgets; timings are diagnostic, never cold-start SLA.
const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),label=process.argv.includes('--baseline')?'baseline':'candidate';
const out=path.join(root,'test-output','outline-navigation-'+label+'-'+Date.now());
fs.mkdirSync(out,{recursive:true});
const text='# Outline fixture\n\n'+Array.from({length:1500},(_,i)=>'## '+(i%3?'Section '+i:'Duplicate')+'\n\n'+('Stable **paragraph** for scrolling. '.repeat(9))+'\n\n').join('');
const file=path.join(out,'fixture.md');fs.writeFileSync(file,text);
const report={label,results:[]};let app;
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[file]}:{args:[process.env.MDDOC_PERF_APP||root,file]}),env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'}});
 report.runtime=await app.evaluate(({app})=>({version:app.getVersion(),isPackaged:app.isPackaged}));
 const page=await app.firstWindow();page.setDefaultTimeout(60000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
 await page.waitForFunction(()=>window.appReady);await page.evaluate(()=>toggleSource(false));await page.waitForTimeout(500);
 const textExtraction=await page.evaluate(()=>{
   const headings=[...mdEditor.vditor.ir.element.querySelectorAll('h1,h2,h3,h4,h5,h6')];
   const template=document.createElement('template');
   template.innerHTML='<h1> plain 😀 <!-- ignored --> text </h1>'+
     '<h2><span class="vditor-ir__marker">##<em>skip child</em></span>'+
     '<strong>中文 <code>code</code><span data-type="em-marker">**</span></strong>'+
     ' <a href="#local"><em>and</em> link</a><button class="vditor-copy">copy</button>'+
     '<br><span> tail</span></h2><h3><span class="vditor-copy">hidden</span></h3>';
   headings.push(...template.content.children);
   const excluded='.vditor-ir__marker,[data-type$="-marker"],.vditor-copy';
   let cloneCalls=0, exact=true, unchanged=true;
   const labels=headings.map(h=>{
     const clone=h.cloneNode(true);
     clone.querySelectorAll(excluded).forEach(node=>node.remove());
     const before=h.innerHTML;
     const wrapped=Object.getOwnPropertyDescriptor(h,'cloneNode');
     h.cloneNode=()=>{cloneCalls++;throw Error('Must not clone headings');};
     let actual;
     try { actual=MdDocEditorTools.richHeadingText(h); }
     finally{if(wrapped)Object.defineProperty(h,'cloneNode',wrapped);else delete h.cloneNode;}
     exact&&=actual===clone.textContent;
     unchanged&&=h.innerHTML===before;
     return actual;
   });
   return {headings:headings.length,fixtureLabels:labels.slice(-3),exact,unchanged,cloneCalls};
 });
 assert.equal(textExtraction.exact,true);
 assert.equal(textExtraction.unchanged,true);
 assert.equal(textExtraction.cloneCalls,0);
 assert.deepEqual(textExtraction.fixtureLabels,[' plain 😀  text ','中文 code and link tail','']);
 report.results.push({name:'Rich heading labels agree with clone/remove oracle without cloning',...textExtraction});
 const measurement=await page.evaluate(async()=>{
   const root=mdEditor.vditor.ir.element,before=current(),rows=[];
   for(const ratio of [0,0.1,0.5,0.95,1,0.5,0]){
     root.scrollTop=ratio*(root.scrollHeight-root.clientHeight);
     await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
     const nativeActual=[...document.querySelectorAll('#outline button')].findIndex(b=>b.classList.contains('active'));
     const top=root.getBoundingClientRect().top+36;
     let expected=-1;outlineItems.forEach((h,i)=>{if(h.element.getBoundingClientRect().top<=top)expected=i;});
     let reads=0;const restores=outlineItems.map(h=>{const old=h.element.getBoundingClientRect;h.element.getBoundingClientRect=function(){reads++;return old.call(this);};return ()=>{delete h.element.getBoundingClientRect;};});
     const nav=document.querySelector('#outline'),observer=new MutationObserver(()=>{});
     observer.observe(nav,{subtree:true,attributes:true});
     try {
       const t=performance.now();updateActiveOutline();const ms=performance.now()-t;
       const actual=[...nav.querySelectorAll('button')].findIndex(b=>b.classList.contains('active'));
       const firstMutations=observer.takeRecords().length;
       reads=0;const t2=performance.now();updateActiveOutline();const repeatedMs=performance.now()-t2;
       rows.push({ratio,headings:outlineItems.length,expected,nativeActual,actual,firstMutations,repeatedMutations:observer.takeRecords().length,reads,ms,repeatedMs});
     }finally{observer.disconnect();restores.forEach(fn=>fn());}
   }
   return {rows,unchanged:current()===before,allTopLevel:outlineItems.every(h=>h.element.parentElement===root)};
 });
 assert(measurement.unchanged);assert(measurement.allTopLevel);
 for(const row of measurement.rows){assert.equal(row.nativeActual,row.expected,'Native scroll selection before warming geometry must match oracle');assert.equal(row.actual,row.expected);if(label==='candidate'){assert(row.reads<=Math.ceil(Math.log2(row.headings+1)));assert.equal(row.repeatedMutations,0);}}
 report.results.push({name:'Top-level rich outline agrees with exhaustive geometry oracle',...measurement});
 const pendingEdit=await page.evaluate(()=>{
   const root=mdEditor.vditor.ir.element;outlineItems[Math.floor(outlineItems.length/2)].element.remove();onInput();
   const invalidated=typeof outlineTopLevel==='undefined'||outlineTopLevel===false,top=root.getBoundingClientRect().top+36;
   let expected=-1;outlineItems.forEach((h,i)=>{if(h.element.getBoundingClientRect().top<=top)expected=i;});updateActiveOutline();
   const actual=[...document.querySelectorAll('#outline button')].findIndex(b=>b.classList.contains('active'));outline();
   return {invalidated,expected,actual};
 });assert(pendingEdit.invalidated);assert.equal(pendingEdit.actual,pendingEdit.expected);report.results.push({name:'Pending structural edit uses exhaustive fallback',...pendingEdit});
 const source=await page.evaluate(async()=>{
   await toggleSource(true);const el=document.querySelector('#source');const rows=[];
   for(const item of outlineItems.filter((_,i)=>i%173===0)){el.setSelectionRange(item.start,item.start);updateActiveOutline();rows.push({expected:outlineItems.indexOf(item),actual:[...document.querySelectorAll('#outline button')].findIndex(b=>b.classList.contains('active'))});}
   return rows;
 });source.forEach(r=>assert.equal(r.actual,r.expected));report.results.push({name:'Source exact offsets and duplicates',rows:source});
 // Nested headings intentionally keep exhaustive geometry; no monotonic-layout assumption.
 const nested=path.join(out,'nested.md');fs.writeFileSync(nested,'# Top\n\n> ## Nested quote\n>\n> Text\n\n- item\n\n  ### Nested list\n\n## End\n');
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},nested);
 await page.evaluate(()=>command('open'));await page.waitForTimeout(200);
 const nestedResult=await page.evaluate(()=>{
   const root=mdEditor.vditor.ir.element,top=root.getBoundingClientRect().top+36;let expected=-1;
   outlineItems.forEach((h,i)=>{if(h.element.getBoundingClientRect().top<=top)expected=i;});updateActiveOutline();
   return {count:outlineItems.length,nested:outlineItems.some(h=>h.element.parentElement!==root),expected,actual:[...document.querySelectorAll('#outline button')].findIndex(b=>b.classList.contains('active'))};
 });assert(nestedResult.nested);assert.equal(nestedResult.actual,nestedResult.expected);report.results.push({name:'Nested-heading fallback',...nestedResult});
 // Rebuild after an edit, mode change and undo must not retain detached active buttons.
 await page.evaluate(async()=>{await toggleSource(true);await applyTextEdit('# Replacement\n\n## Fresh\n\nBody\n');await toggleSource(false);outline();});
 assert.equal(await page.locator('#outline button').first().textContent(),'Replacement');
 await page.evaluate(async()=>{await command('undo');outline();});
 assert.equal(await page.locator('#outline button').first().textContent(),'Top');
 assert.deepEqual(fs.readFileSync(file,'utf8'),text);assert.deepEqual(errors,[]);
 report.completed=true;console.log(JSON.stringify(report));
})().catch(e=>{report.failure=e.stack;process.exitCode=1;console.error(e);}).finally(async()=>{
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT',path.join(out,'report.json'));
 if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});}
});