'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron:electron}=require('playwright');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','callout-images-'+Date.now()),baseline=process.argv.includes('--baseline');
const executable=process.env.MDDOC_EXECUTABLE&&path.resolve(process.env.MDDOC_EXECUTABLE);
fs.mkdirSync(out,{recursive:true});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGOUTDnBwMDAxAAGAA63AUnkVSKhAAAAAElFTkSuQmCC','base64');
fs.writeFileSync(path.join(out,'image.png'),png);
const file=path.join(out,'fixture.md');fs.writeFileSync(file,'# Image fixture\n\n![inline](image.png)\n\n:::callout !\n![reference][picture]\n:::\n\n[picture]: image.png\n');
const report={baseline};let app,page;
(async()=>{try{
 if(baseline)assert(executable,'Baseline requires actual 0.3.9 executable');
 app=await electron.launch({...(executable?{executablePath:executable,args:[file]}:{args:[root,file]}),env:{...process.env,MDDOC_TEST_HIDDEN:'1',MDDOC_TEST_DATA:path.join(out,'data')},timeout:60000});
 report.runtime=await app.evaluate(({app,BrowserWindow})=>{if(BrowserWindow.getAllWindows().some(w=>w.isVisible()))throw Error('Unexpected visible test window');return {packaged:app.isPackaged,version:app.getVersion(),appPath:app.getAppPath()};});
 if(executable){assert(report.runtime.packaged);assert.match(report.runtime.appPath,/app\.asar$/i);assert.equal(report.runtime.version,baseline?'0.3.9':require('../package.json').version);report.runtime.asarSha256=require('node:crypto').createHash('sha256').update(fs.readFileSync(report.runtime.appPath)).digest('hex');}
 page=await app.firstWindow();await page.waitForFunction(()=>window.appReady);await page.waitForFunction(()=>[...document.images].some(i=>i.naturalWidth===2));await page.waitForTimeout(500);
 report.images=await page.evaluate(()=>[...mdEditor.vditor.ir.element.querySelectorAll('img')].map(i=>({src:i.getAttribute('src'),width:i.naturalWidth,complete:i.complete})));
 if(baseline){assert.equal(report.images[0].width,2);assert(report.images.some(i=>i.src===null&&i.width===0),'0.3.9 baseline must reproduce missing callout src');report.reproduced=true;}
 else{
  assert.equal(report.images.length,2);assert(report.images.every(i=>i.width===2&&i.complete));
  report.security=await page.evaluate(()=>{
   const base=documentState.imageBase,id=documentState.id,other='11111111-1111-4111-8111-111111111111';
   const cases=[base+'image.png','mddoc://doc/'+other+'/image.png',base+'../'+other+'/image.png',base+'%2e%2e/'+other+'/image.png',base+'..%2f'+other+'/image.png',base+'%2e%2e%5c'+other+'/image.png','mddoc://app/index.html','file:///C:/private.png','javascript:alert(1)','mddoc://doc.evil/'+id+'/image.png','mddoc://user@doc/'+id+'/image.png','mddoc://doc:123/'+id+'/image.png',base+'%GG.png'];
   return cases.map(src=>{const box=document.createElement('div');box.innerHTML=sanitizeCalloutHTML('<img src="'+src+'" onerror="alert(1)"><script>alert(1)</script>',base);const img=box.querySelector('img');return {src,retained:img?.getAttribute('src'),event:img?.hasAttribute('onerror'),script:!!box.querySelector('script')};});
  });
  assert(report.security[0].retained);for(const item of report.security.slice(1))assert.equal(item.retained,null,item.src);assert(report.security.every(i=>!i.event&&!i.script));
  const external=await page.evaluate(()=>sanitizeCalloutHTML('<a href="https://example.invalid/">external</a>',documentState.imageBase));assert.match(external,/https:\/\/example.invalid/);
 }
 report.passed=true;
}catch(error){report.passed=false;report.error=error.stack;console.error(error);process.exitCode=1;}finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT',path.join(out,'report.json'));console.log(JSON.stringify(report));if(app)await app.evaluate(({app})=>app.exit(0)).catch(()=>{});}})();
