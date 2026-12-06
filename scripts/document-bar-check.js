'use strict';
const {_electron:electron}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'test-output','document-bar-'+Date.now());
fs.mkdirSync(out,{recursive:true});
const report={};
let app;
async function capture(name){const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(png,'base64'));}
async function geometry(page,name){
 const g=await page.evaluate(()=>{const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};const tabs=document.querySelector('#document-tabs');return {bar:box('.document-bar'),tabs:box('#document-tabs'),mode:box('.mode-switch'),editor:box('#editor-area'),header:box('header'),scrollWidth:tabs.scrollWidth,clientWidth:tabs.clientWidth,viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,buttons:[...document.querySelectorAll('.mode-switch button')].map(n=>({width:n.clientWidth,scrollWidth:n.scrollWidth}))};});
 assert(g.tabs.width>50,name+': usable tab space');
 assert(g.tabs.right<=g.mode.left-6,name+': modes do not overlap tabs');
 assert(g.mode.right<=g.bar.right,name+': modes stay inside document bar');
 assert(g.mode.top>=g.bar.top&&g.mode.bottom<=g.bar.bottom,name+': modes share tab row');
 assert(g.bar.height<=58,name+': no extra row for modes');
 assert(g.editor.top-g.header.bottom<=64,name+': reclaimed editor height');
 assert(g.pageWidth<=g.viewport,name+': no page horizontal overflow');
 assert(g.buttons.every(b=>b.scrollWidth<=b.width),name+': labels not clipped');
 report[name]=g;await capture(name);return g;
}
async function menuShortcut(key){await app.evaluate(({Menu,BrowserWindow},key)=>{const find=items=>{for(const i of items){if(i.accelerator===key)return i;if(i.submenu){const match=find(i.submenu.items);if(match)return match;}}};const item=find(Menu.getApplicationMenu().items);if(!item)throw Error('Missing accelerator '+key);item.click(item,BrowserWindow.getAllWindows()[0]);},key);}
async function mode(page,source){await page.waitForFunction(want=>document.querySelector('#source').hidden!==want&&!operation,source);assert.equal(await page.locator('#source-mode').getAttribute('aria-pressed'),String(source));assert.equal(await page.locator('#rich-mode').getAttribute('aria-pressed'),String(!source));assert.equal(await page.locator('#editor').isVisible(),!source);assert.equal(await page.evaluate(()=>documentState.dirty),false);}
(async()=>{
 app=await electron.launch({args:[root,path.join(root,'src','welcome.md')],env:{...process.env,MDDOC_TEST_DATA:path.join(out,'data'),MDDOC_TEST_HIDDEN:'1'},timeout:60000});
 const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.waitForFunction(()=>window.appReady);
 const original=await page.evaluate(()=>session.history.text);
 for(const [name,w,h]of [['wide',2007,1190],['laptop',1320,900],['minimum',840,580],['narrow',900,700]]){
  await app.evaluate(({BrowserWindow},{w,h})=>{const win=BrowserWindow.getAllWindows()[0];win.setContentSize(w,h);win.showInactive();},{w,h});await page.waitForTimeout(300);
  await geometry(page,name);await page.locator('#source-mode').click();await mode(page,true);assert.equal(await page.locator('#source').inputValue(),original);await page.locator('#rich-mode').click();await mode(page,false);
 }
 // Verify accelerator registration and invoke the native menu route. Playwright CDP key events do not dispatch native Windows menu accelerators.
 const accelerators=await app.evaluate(({Menu})=>{const scan=items=>items.flatMap(i=>[i.accelerator,...(i.submenu?scan(i.submenu.items):[])]);return scan(Menu.getApplicationMenu().items);});assert(accelerators.includes('CmdOrCtrl+/'));assert(accelerators.includes('F8'));
 await menuShortcut('CmdOrCtrl+/');await mode(page,true);await menuShortcut('CmdOrCtrl+/');await mode(page,false);
 await menuShortcut('F8');await page.waitForFunction(()=>document.body.classList.contains('focus'));assert.equal(await page.locator('.document-bar').isVisible(),false);assert.equal(await page.locator('.mode-switch').isVisible(),false);await capture('focus');await menuShortcut('F8');await page.waitForFunction(()=>!document.body.classList.contains('focus'));
 // Create real tabs through the existing UI; no fabricated DOM can hide lifecycle problems.
 for(let i=0;i<16;i++){await page.locator('.tab-new').click();await page.waitForFunction(count=>!operation&&document.querySelectorAll('.document-tab').length===count,i+2);}
 const many=await geometry(page,'narrow-many-tabs');assert(many.scrollWidth>many.clientWidth);assert.equal(await page.locator('#source-mode').isVisible(),true);
 await page.locator('#source-mode').click();await mode(page,true);await page.locator('#rich-mode').click();await mode(page,false);
 await page.locator('.tab-select').first().click();await page.waitForFunction(()=>!operation&&document.querySelector('.document-tab').classList.contains('active'));assert.equal(await page.evaluate(()=>session.history.text),original);await geometry(page,'narrow-first-tab');
 await page.locator('.tab-select').last().click();await page.waitForFunction(()=>!operation&&document.querySelector('.document-tab:last-of-type').classList.contains('active'));await geometry(page,'narrow-last-tab');
 for(const [name,w,h]of [['laptop-many-tabs',1320,900],['wide-many-tabs',2007,1190]]){await app.evaluate(({BrowserWindow},{w,h})=>BrowserWindow.getAllWindows()[0].setContentSize(w,h),{w,h});await page.waitForTimeout(300);await geometry(page,name);}
 await page.locator('.document-tab.active .tab-close').click();await page.waitForFunction(()=>!operation&&document.querySelectorAll('.document-tab').length===16);
 assert.equal(await page.locator('.mode-switch').count(),1);assert.equal(await page.locator('.vditor').count(),1);assert.deepEqual(errors,[]);
 report.behavior='PASS: mode clicks, native accelerator registration/menu dispatch, focus mode, tab creation/selection/close, clean content, one editor';
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(report.behavior);console.log('OUTPUT',out);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(app)await app.close();});
