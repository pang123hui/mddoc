'use strict';
const {_electron:electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','lazy-mermaid-'+Date.now());fs.mkdirSync(out,{recursive:true});
const graph='\x60\x60\x60mermaid\nflowchart LR\n A[Alpha] --> B[Beta]\n\x60\x60\x60\n';
const wideGraph='\x60\x60\x60mermaid\nflowchart LR\n A["第一阶段：需求收集与范围确认"] --> B["第二阶段：架构评审与安全边界检查"] --> C["第三阶段：核心模块开发与单元测试"] --> D["第四阶段：跨端集成回归与性能验收"] --> E["第五阶段：离线打包与交付归档"]\n\x60\x60\x60\n';
const hostile='\x60\x60\x60mermaid\n%%{init: {"securityLevel":"loose","htmlLabels":true,"maxTextSize":999999999,"suppressErrorRendering":true,"themeCSS":"*{display:none}","flowchart":{"htmlLabels":true}}}%%\nflowchart LR\n A[Safe] --> B[Text]\n\x60\x60\x60\n';
const hostileBroken='\x60\x60\x60mermaid\n%%{init: {"suppressErrorRendering":true}}%%\nflowchart LR\n A -->\n\x60\x60\x60\n';
const multi=graph+'\n\x60\x60\x60mermaid\nsequenceDiagram\n Alice->>Bob: Hello\n\x60\x60\x60\n\n\x60\x60\x60mermaid\nstateDiagram-v2\n [*] --> Ready\n\x60\x60\x60\n';
const results=[];let app,page;const externalRequests=[],pageErrors=[];
function pass(name){results.push(name);console.log('PASS',name);}
async function start(name,text){const fixture=path.join(out,name+'.md');fs.writeFileSync(fixture,text);app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[fixture]}:{args:[root,fixture]}),env:{...process.env,MDDOC_TEST_DATA:path.join(out,name+'-data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});page=await app.firstWindow();page.on('pageerror',e=>pageErrors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))externalRequests.push(r.url());});await app.evaluate(({BrowserWindow,dialog})=>{BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false);dialog.showMessageBox=async()=>({response:1});});await page.waitForFunction(()=>window.appReady);await page.waitForTimeout(500);await page.evaluate(()=>{window.mermaidScriptLoads=[];window.__mermaidInitConfigs=[];new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.tagName==='SCRIPT'&&node.src.includes('/mermaid/mermaid.min.js')){window.mermaidScriptLoads.push(node.src);node.addEventListener('load',()=>{if(window.mermaid&&!window.__mermaidHooked){window.__mermaidHooked=true;const orig=window.mermaid.initialize.bind(window.mermaid);window.mermaid.initialize=cfg=>{window.__mermaidInitConfigs.push(cfg);return orig(cfg);};}},true);}}).observe(document.head,{childList:true});});}
async function stop(){if(!app)return;const current=app;app=null;try{await bounded(current.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())),'destroy test windows');await bounded(current.close(),'close test app');}catch(error){const child=current.process();if(child&&child.exitCode===null&&!child.killed)child.kill();throw error;}}
async function bounded(p,label){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' exceeded 30000ms')),30000);})]);}finally{clearTimeout(timer);}}
async function count(){return page.evaluate(()=>window.mermaidScriptLoads.length);}
async function policy(){const config=await page.evaluate(()=>window.__mermaidInitConfigs?.at(-1)||null);assert(config,'Expected mermaid.initialize to have been called with strict config');assert.equal(config.securityLevel,'strict');assert.equal(config.htmlLabels,false);assert.equal(config.imageLabels,false);assert.equal(config.flowchart.htmlLabels,false);assert.equal(config.startOnLoad,false);assert.equal(config.suppressErrorRendering,false);assert.equal(config.maxTextSize,50000);assert.equal(config.maxEdges,1000);assert(config.secure.includes('themeCSS'));assert(config.secure.includes('suppressErrorRendering'));assert(config.themeCSS.includes('rx:6px'));assert(!config.themeCSS.includes('display:none'));}
(async()=>{try{
 await start('plain','# Plain document\n\nOriginal text.\n');assert.equal(await page.evaluate(()=>typeof window.mermaid),'undefined');assert.equal(await count(),0);await bounded(page.evaluate(()=>prepareExport()),'plain export');assert.equal(await count(),0);pass('Plain startup and export do not load Mermaid');
 await page.evaluate(async text=>{await toggleSource(true);await insert('\n'+text);await flush();await toggleSource(false);},multi);
 await page.waitForFunction(()=>document.querySelectorAll('#editor .language-mermaid svg').length===3,{},{timeout:30000});await policy();assert.equal(await count(),1);assert.equal(await page.locator('.language-mermaid foreignObject').count(),0);pass('First use renders three offline diagram types in one strictly configured library load');
 // Click Mermaid widget to expand raw source; verify left alignment.
 await page.locator('#editor .language-mermaid').first().click();await page.waitForTimeout(250);
 const expandedAlign=await page.evaluate(()=>getComputedStyle(document.querySelector('#editor .cm-md-code-line')).textAlign);
 assert(['left','start'].includes(expandedAlign),'Expanded Mermaid source code must stay left-aligned, got: '+expandedAlign);
 await page.locator('#editor .cm-md-h1').first().click();await page.waitForTimeout(250);
 pass('Expanded Mermaid source retains left alignment');
 const before=await page.evaluate(()=>({text:session.history.text,live:editor.getValue(),dirty:documentState.dirty}));assert.equal(before.dirty,true);
 await page.evaluate(async()=>{await toggleSource(true);await toggleSource(false);await command('theme');await command('new');await command('previous-tab');});
 await page.waitForFunction(()=>[...document.querySelectorAll('#editor .language-mermaid svg')].filter(s=>s.outerHTML.includes('#303831')).length===3,{},{timeout:15000});
 assert.deepEqual(await page.evaluate(()=>({text:session.history.text,live:editor.getValue(),dirty:documentState.dirty})),before);assert.equal(await page.locator('#editor .language-mermaid svg[aria-roledescription="error"]').count(),0);assert.equal(await count(),1);await policy();
 // Rapid dark -> light -> dark -> light toggle settles cleanly onto light palette without source mutation.
 await page.evaluate(async()=>{command('theme');command('theme');command('theme');});
 await page.waitForFunction(()=>!document.body.classList.contains('dark')&&[...document.querySelectorAll('#editor .language-mermaid svg')].filter(s=>s.outerHTML.includes('#f6f7f5')).length===3,{},{timeout:15000});
 assert.deepEqual(await page.evaluate(()=>({text:session.history.text,live:editor.getValue(),dirty:documentState.dirty})),before);
 // Dark in rich -> light in source -> edit source -> return to rich must keep light diagrams (no stale dark reconcile).
 await page.evaluate(async()=>{await command('theme');});
 await page.waitForFunction(()=>[...document.querySelectorAll('#editor .language-mermaid svg')].filter(s=>s.outerHTML.includes('#303831')).length===3,{},{timeout:15000});
 await page.evaluate(async()=>{await toggleSource(true);await command('theme');await insert('\nSource edit after theme switch.\n');await flush();await toggleSource(false);});
 await page.waitForFunction(()=>[...document.querySelectorAll('#editor .language-mermaid svg')].filter(s=>s.outerHTML.includes('#f6f7f5')).length===3,{},{timeout:15000});
 await page.waitForTimeout(250);
 assert.equal(await page.evaluate(()=>[...document.querySelectorAll('#editor .language-mermaid svg')].filter(s=>s.outerHTML.includes('#f6f7f5')).length),3,'Fresh light diagrams after source-mode theme switch must not revert to stale dark theme');
 pass('Mode, theme, rapid toggle, source-mode switch and document transitions preserve dirty source and reconcile palette');
 const html=await bounded(page.evaluate(async()=>(await prepareExport()).html),'three graph export');assert.equal((html.match(/data:image\/svg\+xml/g)||[]).length,3);fs.writeFileSync(path.join(out,'three-diagrams.html'),html);pass('Lazy rendered diagrams survive sanitized export');
 // Wide diagram fits cleanly inline while exposing external zoom viewer outside #editor.
 await page.evaluate(async text=>{await command('new');await toggleSource(true);await insert(text);await flush();await toggleSource(false);},wideGraph);
 await page.waitForFunction(()=>!!document.querySelector('#editor .language-mermaid svg'),{},{timeout:15000});
 await page.evaluate(()=>command('focus'));
 const wideBox=page.locator('#editor .language-mermaid').first();
 await wideBox.hover();
 const zoomBtn=page.locator('#mermaid-zoom-btn');
 await zoomBtn.waitFor({state:'visible',timeout:5000});
 assert.equal(await page.evaluate(()=>document.querySelector('#editor').contains(document.querySelector('#mermaid-zoom-btn'))),false,'Zoom button must stay outside #editor DOM');
 await zoomBtn.click();
 await page.waitForFunction(()=>!!document.querySelector('.mermaid-zoom-dialog')?.open,{},{timeout:5000});
 const zoomState=await page.evaluate(()=>({
  inEditor:document.querySelector('#editor').contains(document.querySelector('.mermaid-zoom-dialog')),
  src:document.querySelector('.mermaid-zoom-stage img')?.getAttribute('src')||'',
  percent:document.querySelector('.mermaid-zoom-percent')?.textContent,
 }));
 assert.equal(zoomState.inEditor,false,'Zoom dialog must stay outside #editor DOM');
 assert(zoomState.src.startsWith('data:image/svg+xml;charset=utf-8,'),'Zoom viewer must render sanitized SVG data URL');
 assert.equal(zoomState.percent,'100%');
 await page.keyboard.press('+');
 assert.equal(await page.locator('.mermaid-zoom-percent').textContent(),'125%');
 await page.keyboard.press('Escape');
 await page.waitForFunction(()=>!document.querySelector('.mermaid-zoom-dialog')?.open,{},{timeout:5000});
 assert.equal(await page.evaluate(()=>document.body.classList.contains('focus')),true,'Escape inside zoom dialog must not exit focus mode');
 await page.evaluate(()=>command('focus'));
 assert.equal(await page.evaluate(()=>document.querySelector('.mermaid-zoom-stage img')?.getAttribute('src')),null,'Closing zoom dialog releases SVG data URL');
 const wideExport=await bounded(page.evaluate(async()=>(await prepareExport()).html),'wide graph export');
 assert(!wideExport.includes('min-width'),'Exported wide diagram must not carry editor min-width');
 assert(decodeURIComponent(wideExport).includes('#f6f7f5'),'Exported wide diagram must use light palette');
 pass('Wide diagram applies readable editor floor, external zoom viewer and clean export');
 await page.evaluate(async text=>{await command('new');await toggleSource(true);await insert(text);await flush();await toggleSource(false);},hostile+'\n'+hostileBroken);
 await page.waitForFunction(()=>document.querySelectorAll('#editor .language-mermaid[data-processed="true"]').length===2,{},{timeout:15000});
 await policy();assert.equal(await page.locator('.language-mermaid foreignObject').count(),0);
 const brokenStart=Date.now();await bounded(page.evaluate(async()=>(await prepareExport()).html),'hostile broken export');
 assert(Date.now()-brokenStart<4000,'suppressErrorRendering directive must not stall export polling');
 pass('Document init directives cannot relax strict security, HTML labels, themeCSS or error rendering');await stop();
 const large='# Offscreen diagram\n\n'+(('Plain paragraph text. '.repeat(40)+'\n\n').repeat(525))+'\n\n'+graph;
 await start('offscreen-diagram',large);assert.equal(await page.evaluate(()=>sourceMode),false);assert.equal(await page.evaluate(()=>typeof window.mermaid),'undefined','Offscreen diagram below viewport must not eagerly load Mermaid on open');
 const exported=await bounded(page.evaluate(async()=>(await prepareExport()).html),'offscreen diagram export');assert.ok(exported.includes('data:image/svg+xml'));assert.equal(await count(),1);await policy();assert.equal(await page.evaluate(()=>session.history.text),large);assert.equal(await page.evaluate(()=>documentState.dirty),false);fs.writeFileSync(path.join(out,'offscreen-diagram.html'),exported);pass('Large document keeps offscreen diagram lazy on open and exports graph without source mutation');
 assert.deepEqual(externalRequests,[]);assert.deepEqual(pageErrors,[]);pass('No HTTP requests or uncaught renderer errors observed during diagram use and exports');
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({results},null,2));console.log('OUTPUT',out);
 }finally{await stop();}})().catch(e=>{console.error(e);process.exitCode=1;});
