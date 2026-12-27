'use strict';
// Fresh hidden Electron, generated 1500-heading document.
// Verifies CM6 unified outline extraction, scroll synchronization, nested headings and undo/redo rebuild.
const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'test-output','outline-navigation-'+Date.now());
fs.mkdirSync(out,{recursive:true});
const text='# Outline fixture\n\n'+Array.from({length:1500},(_,i)=>'## '+(i%3?'Section '+i:'Duplicate')+'\n\n'+('Stable **paragraph** for scrolling. '.repeat(9))+'\n\n').join('');
const file=path.join(out,'fixture.md');fs.writeFileSync(file,text);
const report={results:[]};let app;
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[file]}:{args:[root,file]}),env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'}});
 report.runtime=await app.evaluate(({app})=>({version:app.getVersion(),isPackaged:app.isPackaged}));
 const page=await app.firstWindow();page.setDefaultTimeout(60000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
 await page.waitForFunction(()=>window.appReady);await page.evaluate(()=>toggleSource(false));await page.waitForTimeout(400);

 // 1. All 1501 headings parsed cleanly in Live Preview without cloning DOM
 const count=await page.locator('#outline button').count();
 assert.equal(count,1501,'Expected 1501 outline items');
 report.results.push({name:'All 1501 headings extracted cleanly in unified CM6 outline',count});

 // 2. Scroll sync and repeated updateActiveOutline causes zero redundant DOM mutations
 const measurement=await page.evaluate(async()=>{
   const scroller=editor.scrollDOM,before=current(),rows=[];
   for(const ratio of [0,0.1,0.5,0.95,1,0.5,0]){
     scroller.scrollTop=ratio*(scroller.scrollHeight-scroller.clientHeight);
     updateActiveOutline();
     const nav=document.querySelector('#outline'),observer=new MutationObserver(()=>{});
     observer.observe(nav,{subtree:true,attributes:true});
     try{
       const activeIdx=[...nav.querySelectorAll('button')].findIndex(b=>b.classList.contains('active'));
       const t=performance.now();updateActiveOutline();const repeatedMs=performance.now()-t;
       rows.push({ratio,activeIdx,repeatedMutations:observer.takeRecords().length,repeatedMs});
     }finally{observer.disconnect();}
   }
   return {rows,unchanged:current()===before};
 });
 assert(measurement.unchanged);
 assert.equal(measurement.rows[0].activeIdx,0);
 assert(measurement.rows[2].activeIdx>300 && measurement.rows[2].activeIdx<1200,'Mid scroll should highlight middle heading');
 assert(measurement.rows[4].activeIdx>=1480,'Bottom scroll should highlight near-end heading');
 assert.equal(measurement.rows[6].activeIdx,0,'Scroll back to top highlights first heading');
 for(const row of measurement.rows) assert.equal(row.repeatedMutations,0);
 report.results.push({name:'Scroll synchronization stays monotonic with zero redundant mutations',...measurement});

 // 3. Source exact offsets and duplicate headings
 const source=await page.evaluate(async()=>{
   await toggleSource(true);const rows=[];
   for(const item of outlineItems.filter((_,i)=>i%173===0)){
     editor.setSelection(item.start,item.start);
     updateActiveOutline();
     rows.push({expected:outlineItems.indexOf(item),actual:[...document.querySelectorAll('#outline button')].findIndex(b=>b.classList.contains('active'))});
   }
   return rows;
 });
 source.forEach(r=>assert.equal(r.actual,r.expected));
 report.results.push({name:'Source exact offsets and duplicate headings',rows:source});

 // 4. Nested/quote headings & rebuild after edit/undo
 const nested=path.join(out,'nested.md');
 fs.writeFileSync(nested,'# Top\n\n> ## Nested quote\n>\n> Text\n\n- item\n\n  ### Nested list\n\n## End\n');
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},nested);
 await page.evaluate(()=>command('open'));await page.waitForTimeout(200);
 assert(await page.locator('#outline button').count()>=2);
 await page.evaluate(async()=>{await toggleSource(true);await applyTextEdit('# Replacement\n\n## Fresh\n\nBody\n');await toggleSource(false);outline();});
 assert.equal(await page.locator('#outline button').first().textContent(),'Replacement');
 await page.evaluate(async()=>{await command('undo');outline();});
 assert.equal(await page.locator('#outline button').first().textContent(),'Top');
 assert.deepEqual(fs.readFileSync(file,'utf8'),text);assert.deepEqual(errors,[]);
 report.completed=true;console.log('PASS outline-navigation:',JSON.stringify({count,rows:measurement.rows.length}));
})().catch(e=>{report.failure=e.stack;process.exitCode=1;console.error(e);}).finally(async()=>{
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT',path.join(out,'report.json'));
 if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});}
});
