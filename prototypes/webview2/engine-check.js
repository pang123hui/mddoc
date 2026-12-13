'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {launch}=require('../../scripts/archive/webview2-benchmark');
async function main(){
 const root=path.resolve(__dirname,'../..'),out=path.join(root,'test-output/webview2','stage2-engine-'+Date.now());fs.mkdirSync(out,{recursive:true});
 const report={timestamp:new Date().toISOString(),nativeDialogsVerified:false,mode:'Debug + explicit synthetic-target override; engine/file integrity only',checks:[]};
 const source='# Stage 2 export verification\n\n中文表格与公式。\n\n:::callout ?\n**Callout body**\n\n- One\n- Two\n:::\n\n| Column A | Column B |\n|---|---|\n| Alpha | Beta |\n\n$$\nx^2+y^2=z^2\n$$\n\n```mermaid\ngraph LR\n A[Start] --> B[Finish]\n```\n\n'+Array.from({length:25},(_,i)=>`## Section ${i+1}\n\nParagraph ${i+1}: Stable text, **bold**, and a [link](https://example.invalid/never-fetch).\n\n`).join('')+'# FINAL-MARKER-987654321\n\nEnd of the complete exported document.\n';
 const original=path.join(out,'original.md'),opened=path.join(out,'opened.md'),saved=path.join(out,'saved.md'),target=path.join(out,'result.bin');fs.writeFileSync(original,'# Initial\n');fs.writeFileSync(opened,'\ufeff'+source.replace(/\n/g,'\r\n'));
 process.env.MDDOC_WEBVIEW_TEST_AUTO_CONFIRM='1';process.env.MDDOC_WEBVIEW_TEST_OPEN_PATH=opened;process.env.MDDOC_WEBVIEW_TEST_SAVE_PATH=saved;process.env.MDDOC_WEBVIEW_TEST_EXPORT_PATH=target;
 let app;try{
  app=await launch('webview2',path.join(root,'test-output/webview2/Debug/MdDoc.WebView2.Prototype.exe'),original,out);
  const p=app.page;report.rendererErrors=[];p.on('pageerror',e=>report.rendererErrors.push(e.message));
  await p.evaluate(async()=>{await loadDocument(await desktop.open());});assert.equal((await p.evaluate(()=>desktop.bootstrap())).document.path,opened);report.checks.push('Open engine loads native-selected synthetic target');
  await p.evaluate(async()=>{await toggleSource(true);document.querySelector('#source').value+='\nFinal immediate edit.\n';onInput();await flush();await acceptSavedDocument(await desktop.save(true,documentState.id));});
  assert(fs.readFileSync(saved).subarray(0,3).equals(Buffer.from([239,187,191])));assert(fs.readFileSync(saved,'utf8').includes('\r\nFinal immediate edit.\r\n'));assert.equal(fs.readFileSync(opened,'utf8'),'\ufeff'+source.replace(/\n/g,'\r\n'));report.checks.push('Save As preserves BOM/CRLF and original source');
  for(const kind of ['pdf','png','html','docx']){
   const start=Date.now();let returned;
   try{returned=await p.evaluate(async k=>desktop.exportFile(k,k==='docx'?null:await prepareExport(),documentState.id),kind);}
   catch(error){report[kind]={passed:false,error:error.message};continue;}
   assert.equal(returned,target);const bytes=fs.readFileSync(target);fs.copyFileSync(target,path.join(out,'export.'+kind));
   if(kind==='pdf')assert(bytes.subarray(0,5).equals(Buffer.from('%PDF-')));
   if(kind==='png'){assert(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));report.pngDimensions=[bytes.readUInt32BE(16),bytes.readUInt32BE(20)];assert(report.pngDimensions[1]>900);}
   if(kind==='html'){const html=bytes.toString();assert(html.includes('FINAL-MARKER-987654321'));assert(!/<(?:script|iframe|meta[^>]*refresh)/i.test(html));assert(!/href\s*=/i.test(html));}
   if(kind==='docx')assert(bytes.subarray(0,2).equals(Buffer.from('PK')));
   report[kind]={passed:true,bytes:bytes.length,elapsedMs:Date.now()-start};
  }
  assert.deepEqual(report.rendererErrors,[]); for(const kind of ["pdf","png","html","docx"])assert.equal(report[kind]?.passed,true,kind+" export failed"); report.completed=true;
 }catch(error){report.failure=error.stack;process.exitCode=1;}finally{if(app)await app.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,report},null,2));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
