'use strict';
// Hidden Electron regression. Dialogs and recoverable rollback are intercepted
// only inside this test process; all files are synthetic and isolated.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {_electron:electron}=require('playwright');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','document-copy-'+Date.now());
const source=path.join(out,'source'),destination=path.join(out,'destination'),quarantine=path.join(out,'quarantine');
for(const folder of [source,destination,quarantine])fs.mkdirSync(folder,{recursive:true});
fs.mkdirSync(path.join(source,'assets'));
function makeFixturePng(){
 const width=160,height=80,header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
 const raw=Buffer.alloc(height*(width*3+1));for(let y=0;y<height;y++)for(let x=0;x<width;x++){const p=y*(width*3+1)+1+x*3,border=(x===8||x===151)&&y>=8&&y<=71||(y===8||y===71)&&x>=8&&x<=151;raw[p]=border?255:35;raw[p+1]=border?255:104;raw[p+2]=border?255:180;}
 const chunk=(name,data)=>{const kind=Buffer.from(name),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(data.length);c.writeUInt32BE(crc32(Buffer.concat([kind,data])));return Buffer.concat([n,kind,data,c]);};
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',require('node:zlib').deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const png=makeFixturePng();
// Verify every fixture chunk before using it to test the product's image decoding.
function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
for(let p=8;p<png.length;){const n=png.readUInt32BE(p);assert.equal(crc32(png.subarray(p+4,p+8+n)),png.readUInt32BE(p+8+n),'Synthetic PNG CRC');p+=12+n;}
const image=path.join(source,'assets','中文 #.png');fs.writeFileSync(image,png);
fs.writeFileSync(path.join(source,'assets','private.png'),'unreferenced private fixture');
const file=path.join(source,'文档.md');
const initial='# Copy fixture\n\n![inline](assets/%E4%B8%AD%E6%96%87%20%23.png)\n\n:::callout !\n![reference][picture]\n:::\n\n[picture]: assets/%E4%B8%AD%E6%96%87%20%23.png\n\n`![fake](missing.png)`\n\n```md\n![fake](missing.png)\n```\n';
fs.writeFileSync(file,Buffer.from('\ufeff'+initial.replace(/\n/g,'\r\n')));
const original=fs.readFileSync(file),executable=process.env.MDDOC_EXECUTABLE&&path.resolve(process.env.MDDOC_EXECUTABLE);
const report={checks:[],systemClipboardTouched:false,limitations:['Native dialogs are intercepted; screenshots use capturePage with stayHidden. Rollback uses an isolated recoverable quarantine, not the actual system recycle bin.']};let app,page;
const pass=name=>{report.checks.push(name);console.log('PASS',name);};
const state=()=>page.evaluate(()=>({id:documentState.id,path:documentState.path,dirty:documentState.dirty,text:current(),history:session.history.stats,mode:sourceMode}));
const calloutDiagnostic=()=>page.evaluate(async()=>{
 const records=[],original=DOMPurify.sanitize,box=document.createElement('div');
 DOMPurify.sanitize=function(html,options){const clean=original.call(this,html,options);if(String(html).includes('<img'))records.push({before:String(html),after:String(clean)});return clean;};
 try{await renderCalloutPreview(box,MdDocCalloutSyntax.scan(session.history.text)[0]);return {imageBase:documentState.imageBase,records,html:box.innerHTML};}finally{DOMPurify.sanitize=original;}
});
async function choose(folder,cancel=false){await app.evaluate(({dialog},{folder,cancel})=>{dialog.showOpenDialog=async()=>({canceled:cancel,filePaths:cancel?[]:[folder]});},{folder,cancel});}
async function capture(name){await app.evaluate(async({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];if(w.isVisible())throw Error('Unexpected visible test window');await w.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});});await page.waitForTimeout(220);const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(png,'base64'));}
async function checkOriginal(){assert.deepEqual(fs.readFileSync(file),original);assert.deepEqual(fs.readFileSync(image),png);assert.equal(fs.readFileSync(path.join(source,'assets/private.png'),'utf8'),'unreferenced private fixture');}
(async()=>{try{
 app=await electron.launch({...(executable?{executablePath:executable,args:[file]}:{args:[root,file]}),env:{...process.env,MDDOC_TEST_HIDDEN:'1',MDDOC_TEST_DATA:path.join(out,'data')},timeout:60000});
 report.runtime=await app.evaluate(({app})=>({packaged:app.isPackaged,version:app.getVersion(),appPath:app.getAppPath(),executable:process.execPath}));
 if(executable){assert.equal(report.runtime.packaged,true);assert.match(report.runtime.appPath,/app\.asar$/i);assert.equal(report.runtime.version,require('../package.json').version);report.runtime.asarSha256=crypto.createHash('sha256').update(fs.readFileSync(report.runtime.appPath)).digest('hex');}
 else assert.equal(report.runtime.packaged,false);
 page=await app.firstWindow();await page.waitForFunction(()=>window.appReady);page.setDefaultTimeout(30000);
 await page.waitForFunction(()=>[...mdEditor.vditor.ir.element.querySelectorAll('img')].some(img=>img.complete&&img.naturalWidth===160));
 report.originalCallout=await calloutDiagnostic();console.log('ORIGINAL CALLOUT',JSON.stringify(report.originalCallout));
 await app.evaluate(({BrowserWindow,shell},quarantine)=>{for(const w of BrowserWindow.getAllWindows()){if(w.isVisible())throw Error('Unexpected visible test window');w.webContents.setBackgroundThrottling(false);}shell.trashItem=async folder=>{const fs=process.getBuiltinModule('fs'),path=process.getBuiltinModule('path');fs.renameSync(folder,path.join(quarantine,path.basename(folder)+'-'+Date.now()));};},quarantine);
 await page.evaluate(()=>toggleSource(true));
 const latest=initial+'\nLatest unsaved final input.\n';
 await page.locator('#source').fill(latest);
 await page.evaluate(()=>{const e=document.querySelector('#source');e.focus();e.setSelectionRange(3,15,'backward');});
 const firstView=await page.evaluate(()=>{const e=document.querySelector('#source');return [e.selectionStart,e.selectionEnd,e.selectionDirection,e.scrollTop,document.activeElement===e];});
 assert.equal(firstView[0],3);assert.equal(firstView[1],15);assert.equal(firstView[2],'backward');assert.equal(firstView[4],true);
 // Do not explicitly flush: the copy command must commit the last input itself.
 await choose(destination);await page.evaluate(()=>command('copy-document'));
 const copied=path.join(destination,'文档-副本');
 assert.deepEqual(fs.readFileSync(path.join(copied,'文档.md')),Buffer.from('\ufeff'+latest.replace(/\n/g,'\r\n')));
 assert.deepEqual(fs.readdirSync(path.join(copied,'assets')),['中文 #.png']);
 assert.deepEqual(fs.readFileSync(path.join(copied,'assets','中文 #.png')),png);
 assert.match(await page.locator('#toast').textContent(),/1 张本地图片/);
 assert.deepEqual(await page.evaluate(()=>{const e=document.querySelector('#source');return [e.selectionStart,e.selectionEnd,e.selectionDirection,e.scrollTop,document.activeElement===e];}),firstView);
 assert.equal((await state()).dirty,true);await checkOriginal();pass('Latest unflushed source text copied with BOM/CRLF; only one referenced image; original files unchanged');
 const before=await state(),view=await page.evaluate(()=>{const e=document.querySelector('#source');return [e.selectionStart,e.selectionEnd,e.selectionDirection,e.scrollTop];});
 await choose(destination,true);await page.evaluate(()=>command('copy-document'));assert.deepEqual(await state(),before);
 assert.deepEqual(await page.evaluate(()=>{const e=document.querySelector('#source');return [e.selectionStart,e.selectionEnd,e.selectionDirection,e.scrollTop];}),view);pass('Cancel preserves source mode, selection, scroll, path, dirty and undo/redo state');
 await choose(destination);await page.evaluate(()=>command('copy-document'));assert.match(await page.locator('#toast').textContent(),/已存在/);assert.deepEqual(await state(),before);await checkOriginal();pass('Existing destination rejected without overwrite or history changes');
 assert.match(await page.evaluate(async()=>{try{await desktop.copyDocument('stale-id');return 'unexpected';}catch(e){return e.message;}}),/已切换/);pass('Stale active document ID rejected');
 // Hold the native-dialog boundary to exercise real main-process exclusivity.
 await app.evaluate(({dialog})=>{dialog.showOpenDialog=()=>new Promise(resolve=>{global.__copyResolve=resolve;});});
 await page.evaluate(()=>{window.__pendingCopy=command('copy-document');});
 await app.evaluate(async()=>{for(let i=0;i<100&&!global.__copyResolve;i++)await new Promise(r=>setTimeout(r,10));if(!global.__copyResolve)throw Error('Dialog not reached');});
 assert.deepEqual(await page.evaluate(()=>desktop.newDocument()),{busy:true});
 await page.evaluate(()=>command('copy-document'));
 await app.evaluate(()=>{global.__copyResolve({canceled:true,filePaths:[]});delete global.__copyResolve;});await page.evaluate(()=>window.__pendingCopy);
 assert.deepEqual(await state(),before);pass('Repeated command and tab creation cannot race a pending copy');
 // Mutation via a direct change IPC must not let a stale snapshot be published.
 await app.evaluate(({dialog})=>{dialog.showOpenDialog=()=>new Promise(resolve=>{global.__copyResolve=resolve;});});
 await page.evaluate(()=>{window.__pendingCopy=command('copy-document');});
 await app.evaluate(async()=>{for(let i=0;i<100&&!global.__copyResolve;i++)await new Promise(r=>setTimeout(r,10));});
 await page.evaluate(()=>desktop.change(documentState.id,'changed during dialog',true));
 await app.evaluate((_,folder)=>{global.__copyResolve({canceled:false,filePaths:[folder]});delete global.__copyResolve;},destination);await page.evaluate(()=>window.__pendingCopy);
 assert.match(await page.locator('#toast').textContent(),/发生改变/);await page.evaluate(()=>flush());assert.deepEqual(await state(),before);pass('Document mutation during dialog invalidates the snapshot');
 // Fail the second wx write, through a bounded fixture-only FS interception.
 const faultDest=path.join(out,'fault-destination');fs.mkdirSync(faultDest);
 await app.evaluate((_,prefix)=>{const fs=process.getBuiltinModule('fs');global.__copyWrite=fs.writeFileSync;global.__copyOpen=fs.openSync;global.__copyFaultFd=null;fs.openSync=function(file,flags,...rest){const fd=global.__copyOpen.call(this,file,flags,...rest);if(typeof file==='string'&&file.startsWith(prefix)&&file.endsWith('.md')&&flags==='wx')global.__copyFaultFd=fd;return fd;};fs.writeFileSync=function(file,...args){if(file===global.__copyFaultFd)throw Error('Injected fixture write failure');return global.__copyWrite.call(this,file,...args);};},faultDest);
 await choose(faultDest);await page.evaluate(()=>command('copy-document'));
 await app.evaluate(()=>{const fs=process.getBuiltinModule('fs');fs.writeFileSync=global.__copyWrite;fs.openSync=global.__copyOpen;});
 assert.match(await page.locator('#toast').textContent(),/复制未完成/);assert.deepEqual(await state(),before);await checkOriginal();pass('Injected write failure never reports success and preserves original document/history');
 // Reopen the independent package and resolve its image through the real protocol.
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},path.join(copied,'文档.md'));
 await page.evaluate(()=>command('open'));
 const loaded=await page.evaluate(async()=>{const b=await desktop.bootstrap();const response=await fetch(b.document.imageBase+'assets/%E4%B8%AD%E6%96%87%20%23.png');return {text:b.document.text,ok:response.ok,bytes:(await response.arrayBuffer()).byteLength};});
 assert.equal(loaded.text,latest.replace(/\n/g,'\r\n'));assert(loaded.ok);assert.equal(loaded.bytes,png.length);pass('Copied Markdown reopens at new root and its local image is readable through document protocol');
 // Rich mode clean state has no serialization/save side effects.
 await page.evaluate(()=>toggleSource(false));await page.waitForTimeout(300);
 report.copiedCallout=await calloutDiagnostic();console.log('COPIED CALLOUT',JSON.stringify(report.copiedCallout));
 await page.waitForFunction(()=>{const images=[...mdEditor.vditor.ir.element.querySelectorAll('img')].filter(img=>img.getAttribute('src')?.includes('%23.png'));return images.length>=2&&images.every(img=>img.complete&&img.naturalWidth>0);});
 pass('Reopened inline and callout images actually decode and render from the new document root');
 const richBefore=await state();
 await choose(destination,true);await page.evaluate(()=>command('copy-document'));assert.deepEqual(await state(),richBefore);await checkOriginal();pass('Rich-mode cancellation preserves exact text, dirty state and undo history');
 const richDest=path.join(out,'rich-destination');fs.mkdirSync(richDest);
 await page.evaluate(()=>{mdEditor.insertValue('\nRich unsaved edit.\n');});await page.evaluate(()=>flush());
 const richEdited=await state();
 await page.evaluate(()=>{const root=mdEditor.vditor.ir.element,node=root.querySelector('h1').lastChild;root.focus({preventScroll:true});getSelection().setBaseAndExtent(node,node.textContent.length,node,0);window.__richView={anchor:node,focus:node,ao:node.textContent.length,fo:0,scroll:root.scrollTop};});
 await choose(richDest);await page.evaluate(()=>command('copy-document'));assert.deepEqual(await state(),richEdited);
 assert(await page.evaluate(()=>{const s=getSelection(),v=window.__richView;return s.anchorNode===v.anchor&&s.focusNode===v.focus&&s.anchorOffset===v.ao&&s.focusOffset===v.fo&&mdEditor.vditor.ir.element.scrollTop===v.scroll;}));
 assert.equal(fs.readFileSync(path.join(richDest,'文档-副本','文档.md'),'utf8'),'\ufeff'+richEdited.text.replace(/\r?\n/g,'\r\n'));
 await page.evaluate(()=>command('undo'));assert.doesNotMatch((await state()).text,/Rich unsaved edit/);
 await page.evaluate(()=>command('redo'));assert.equal((await state()).text,richEdited.text);await checkOriginal();pass('Rich copy preserves backward selection/scroll and unsaved text; undo and redo still work');
 const paletteDest=path.join(out,'palette-destination');fs.mkdirSync(paletteDest);await choose(paletteDest);
 await page.evaluate(()=>command('palette'));const palette=page.locator('dialog.command-palette[open]');
 await palette.getByRole('combobox').fill('复制文档和图片');assert.equal(await palette.getByRole('option').count(),1);
 await capture('copy-command-palette');await palette.getByRole('combobox').press('Enter');
 await page.waitForFunction(()=>!operation);assert.equal(fs.readFileSync(path.join(paletteDest,'文档-副本','文档.md'),'utf8'),'\ufeff'+richEdited.text.replace(/\r?\n/g,'\r\n'));
 await page.waitForFunction(expected=>document.querySelector('#toast').textContent.includes(expected),paletteDest);
 await page.waitForFunction(()=>{const images=[...mdEditor.vditor.ir.element.querySelectorAll('img')];return images.length===2&&images.every(i=>i.complete&&i.naturalWidth===160);});
 assert.match(await page.locator('#toast').textContent(),/已复制文档和 1 张本地图片/);await capture('copy-result-images');await checkOriginal();
 pass('Command-palette selection invokes the copy action; hidden screenshots record palette, result and rendered images');
 report.passed=true;
}catch(error){report.passed=false;report.error=error.stack;if(page){report.images=await page.evaluate(()=>[...document.images].map(i=>({src:i.getAttribute('src'),complete:i.complete,width:i.naturalWidth,html:i.outerHTML}))).catch(()=>[]);report.callout=await page.evaluate(()=>({refs:calloutReferenceDefinitions(),text:session.history.text,html:document.querySelector('.mddoc-callout')?.outerHTML})).catch(()=>null);console.error('IMAGES',report.images);console.error('CALLOUT',report.callout);}console.error(error);process.exitCode=1;}
finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT',path.join(out,'report.json'));if(app)await app.evaluate(({app})=>app.exit(0)).catch(()=>{});}
})();
