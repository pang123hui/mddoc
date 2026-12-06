'use strict';
// Native Chromium drag events exercise the isolated preload, not a synthetic
// dispatchEvent or a test-only arbitrary-path bridge.
const {_electron:electron}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const out=path.resolve('test-output','document-drop-'+Date.now());fs.mkdirSync(out,{recursive:true});
const first=path.join(out,'first.md'),second=path.join(out,'中文 # second.md'),third=path.join(out,'third.markdown'),bad=path.join(out,'invalid.md');
fs.writeFileSync(first,'\ufeff# First\r\n\r\nOriginal.\r\n');fs.writeFileSync(second,'# Second\n');fs.writeFileSync(third,'# Third\n');fs.writeFileSync(bad,Buffer.from([0xff,0xfe,0x41,0]));
let app,page;const results=[],pass=name=>{results.push({name,passed:true});console.log('PASS',name);};
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[first]}:{args:['.',first]}),env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});page=await app.firstWindow();await page.waitForFunction(()=>window.appReady);
 const runtime=await app.evaluate(({app})=>({packaged:app.isPackaged,version:app.getVersion(),executable:process.execPath}));console.log('RUNTIME',JSON.stringify(runtime));fs.writeFileSync(path.join(out,'runtime.json'),JSON.stringify(runtime,null,2));
 const errors=[];page.on('pageerror',e=>errors.push(e.message));const cdp=await page.context().newCDPSession(page);
 const boot=()=>page.evaluate(()=>desktop.bootstrap());
 async function drop(files,selector='#document-tabs'){
  const box=await page.locator(selector).boundingBox(),x=box.x+Math.min(20,box.width/2),y=box.y+box.height/2,data={items:[],files,dragOperationsMask:1};
  for(const type of ['dragEnter','dragOver','drop'])await cdp.send('Input.dispatchDragEvent',{type,x,y,data});
  await page.waitForTimeout(100);await page.waitForFunction(()=>!operation&&!loading);
 }
 const initial=(await boot()).document.id;
 await page.evaluate(()=>toggleSource(true));await page.locator('#source').fill('# First unsaved final keystroke\n');
 await drop([second]);assert.equal((await boot()).document.tabs.length,2);assert.equal((await boot()).document.path,second);
 await page.evaluate(id=>switchTab(id),initial);assert.equal(await page.locator('#source').inputValue(),'# First unsaved final keystroke\n');assert.equal((await boot()).document.dirty,true);assert.equal(fs.readFileSync(first,'utf8'),'\ufeff# First\r\n\r\nOriginal.\r\n');pass('Dropping onto tab bar opens new tab and preserves unsaved source text without disk write');
 await page.evaluate(()=>toggleSource(false));await page.evaluate(()=>mdEditor.insertValue('\nRich final edit\n'));await drop([third],'#editor');assert.equal((await boot()).document.tabs.length,3);await page.evaluate(id=>switchTab(id),initial);assert.match(await page.evaluate(()=>session.history.text),/Rich final edit/);pass('Drop from rich mode flushes final edit and preserves the original tab');
 await drop([second,third,second]);assert.equal((await boot()).document.tabs.length,3);assert.equal((await boot()).document.path,second);pass('Multiple dropped files activate existing tabs without duplicates');
 await drop([bad,third]);assert.equal((await boot()).document.path,third);assert.equal((await boot()).document.tabs.length,3);assert.match(await page.locator('#toast').textContent(),/invalid.md/);pass('Invalid file reports an error while later valid Markdown still opens');
 const before=(await boot()).document.path;await page.evaluate(()=>{const dt=new DataTransfer();dt.items.add(new File(['# Forged'],'forged.md',{type:'text/markdown'}));document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));});assert.equal((await boot()).document.path,before);assert.equal((await boot()).document.tabs.length,3);pass('Synthetic page drops cannot authorize filesystem opens');
 await page.evaluate(id=>switchTab(id),initial);await page.evaluate(()=>command('undo'));assert.doesNotMatch(await page.evaluate(()=>session.history.text),/Rich final edit/);assert.equal((await boot()).document.dirty,true);pass('Original tab undo history survives document drops');

 const image=path.join(out,'pixel.png');const bytes=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;return Array.from(Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0)));});fs.writeFileSync(image,Buffer.from(bytes));
 await page.evaluate(()=>toggleSource(true));const beforeImage=await page.locator('#source').inputValue();await drop([image],'#source');assert.equal((await boot()).document.id,initial);assert.match(await page.locator('#source').inputValue(),/first\.assets/);await page.evaluate(()=>command('undo'));assert.equal(await page.locator('#source').inputValue(),beforeImage);pass('Image-only drop still inserts a local image and remains undoable');
 await drop([third,image]);assert.equal((await boot()).document.path,third);assert.doesNotMatch(await page.evaluate(()=>session.history.text),/assets/);pass('Mixed Markdown and image drop opens documents without inserting image into another tab');
 const txt=path.join(out,'literal.txt'),unsupported=path.join(out,'unsupported.exe');fs.writeFileSync(txt,'# literal\r\n**raw**\r\n');fs.writeFileSync(unsupported,'{"a":1}');await drop([txt],'#document-tabs');assert.equal((await boot()).document.kind,'txt');assert.equal((await boot()).document.path,txt);assert.equal(await page.locator('#source').inputValue(),'# literal\n**raw**\n');const txtTabs=(await boot()).document.tabs.length;await drop([unsupported]);assert.equal((await boot()).document.tabs.length,txtTabs);assert.equal((await boot()).document.path,txt);pass('Trusted TXT drop opens raw text; unsupported executable does not gain document authority');
 for(const kind of ['c','h','json']){const file=path.join(out,'dropped.'+kind),raw=kind==='json'?'{"value":22}':'#define VALUE 22\n';fs.writeFileSync(file,raw);const count=(await boot()).document.tabs.length;await drop([file],'#document-tabs');assert.equal((await boot()).document.kind,kind);assert.equal((await boot()).document.path,file);assert.equal((await boot()).document.tabs.length,count+1);assert.equal(await page.locator('#source').inputValue(),raw);await drop([file]);assert.equal((await boot()).document.tabs.length,count+1);}pass('Trusted C/H/JSON drops open raw independent tabs and repeated drops reuse them');
 assert.deepEqual(errors,[]);pass('No uncaught renderer errors');fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(results,null,2));await app.evaluate(({app})=>app.exit(0));console.log('OUTPUT',out);
})().catch(async error=>{console.error(error);if(page)console.error('TOAST',await page.locator('#toast').textContent().catch(()=>''));if(app)await app.evaluate(({app})=>app.exit(1)).catch(()=>{});process.exitCode=1;});
