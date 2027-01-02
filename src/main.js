'use strict';
const {app,BrowserWindow,ipcMain,dialog,Menu,protocol,session,nativeImage,shell,screen,clipboard} = require('electron');
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const {hash,inside,decodeDocument,encodeDocument,imagePath,atomicWrite,atomicWriteAsync,MAX_DOCUMENT}=require('./file-utils');
const {documentWriteError}=require('./save-error');
const {isRawText,documentExtension,validateTextScalars,documentKind,detectEolPolicy,textCapabilities,encodeTextDocument}=require('./document-kind');
const {themeBackgroundColor,normalizeWindowState,captureWindowState,SIDEBAR_BOUNDS}=require('./window-state');
const {createCloseController}=require('./close-controller');
const {createExportService}=require('./export-service');
protocol.registerSchemesAsPrivileged([{scheme:'mddoc',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
const base = app.isPackaged ? path.dirname(process.execPath) : path.resolve(__dirname,'..');
const dataDir = process.env.MDDOC_TEST_DATA || path.join(base,'data');
fs.mkdirSync(dataDir,{recursive:true});
app.setPath('userData',dataDir); app.setPath('sessionData',path.join(dataDir,'session'));
app.setAppUserModelId('local.mddoc.editor');
const {parseLaunchFiles,secondLaunchFiles,createLaunchQueue}=require('./launch-open');
const initialLaunchFiles=parseLaunchFiles(process.argv,process.cwd(),app.isPackaged);
const hasSingleInstanceLock=app.requestSingleInstanceLock({mddocLaunch:1,files:initialLaunchFiles});if(!hasSingleInstanceLock){app.exit(0);}
const launchQueue=createLaunchQueue(initialLaunchFiles);
const emptyDocument=()=>({id:crypto.randomUUID(),generation:0,path:null,text:'',original:'',dirty:false,bom:false,eol:'\n',diskHash:null,...textCapabilities('', 'markdown')});
let win,closing=false,closeRequested=false,busy=false,rendererReady=false,recoveryTimer,recoveryRetryNeeded=false,recoveryWritePromise=null,recoveryWritePending=false,recoveryEpoch=0,windowStateTimer,windowStateArmTimer,windowTrackingReady=false,windowBaseline=null,windowStateDirty=false,prefsWriteTail=null,prefsWritePending=false,prefsEpoch=0,prefsPendingDirty=false,pendingPrefsDeltas=[],doc=emptyDocument();
const documents=new Map([[doc.id,doc]]),MAX_TABS=20,MAX_SESSION=48*1024*1024;
const reservations=new Map(),finishedReloads=new Map();
const {createMonitor,fingerprint}=require('./external-file-monitor');
const monitor=createMonitor({getDocuments:()=>[...documents.values()],onCandidate(id,candidate){
 const d=documents.get(id);if(!d)return;
 if(candidate.status==='missing'){d.preserveMissing=true;recordRecovery();}
 if(candidate.status==='unchanged'&&candidate.hash===d.diskHash&&d.preserveMissing){d.preserveMissing=false;recordRecovery();}
 const status=candidate.status==='changed'&&candidate.hash===d.diskHash?'unchanged':candidate.status;
 if(win&&!win.isDestroyed())win.webContents.send('mddoc:external-change',{id,generation:d.generation||0,version:candidate.version,status,message:candidate.message||''});
}});
function diskState(file){try{const real=fs.realpathSync(file);if(path.resolve(real).toLowerCase()!==path.resolve(file).toLowerCase())throw Error('目标实际路径已改变，停止保存。');const stat=fs.statSync(file);if(!stat.isFile())throw Error('目标不是普通文件。');if(stat.size>MAX_DOCUMENT)throw Error('目标文件超过 12 MiB，停止保存。');return hash(fs.readFileSync(file));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
async function authorizeWrite(d,target,initialObserved){
 if(!d.path||target.toLowerCase()!==d.path.toLowerCase())return 'write';
 for(let attempt=0;attempt<4;attempt++){
  const observed=attempt===0&&initialObserved!==undefined?initialObserved:diskState(target);if(observed===d.diskHash)return 'write';
  const missing=observed===null;
  if(missing){d.preserveMissing=true;recordRecovery();}
  const result=await dialog.showMessageBox(win,{type:'warning',title:missing?'原文件已删除或移动':'文件已被其他程序修改',message:missing?'当前内容仍保留。是否在原路径重新创建文件？':'磁盘内容已改变。覆盖前会保留 .bak 备份。',buttons:['取消','另存为',missing?'重新创建':'覆盖'],defaultId:0,cancelId:0});
  if(result.response===0)return 'cancel';if(result.response===1)return 'save-as';
  if(result.response!==2)return 'cancel';
  if(diskState(target)===observed)return 'write';
 }
 throw Error('磁盘文件持续变化，未写入。请稍后重试。');
}
function checkCapacity(extra=0){if(documents.size>=MAX_TABS)throw Error('最多同时打开 20 个标签，请先关闭一些文档。');if(sessionBytes(extra)>MAX_SESSION)throw Error('打开文档的文本总量限制为 48 MB，请先关闭一些文档。');}
function activeDocument(id=doc.id){if(id!==doc.id)throw Error('文档已切换，请重试当前操作。');return doc;}
const tabList=()=>[...documents.values()].map(d=>({id:d.id,kind:d.kind,readOnly:d.readOnly,name:d.path?path.basename(d.path):('未命名'+documentExtension(d.kind)),path:d.path,dirty:d.dirty}));
let prefs={theme:'light',fontSize:18,pageWidth:'wide',recent:[],pdfLandscape:false,pdfPageNumbers:false};
try{prefs={...prefs,...JSON.parse(fs.readFileSync(path.join(dataDir,'preferences.json'),'utf8'))};}catch{}
const recoveryFile=path.join(dataDir,'recovery.json');
const readme=()=>fs.readFileSync(path.join(__dirname,'welcome.md'),'utf8');
const safeDoc=(doc=activeDocument())=>({id:doc.id,generation:doc.generation||0,path:doc.path,name:doc.path?path.basename(doc.path):('未命名'+documentExtension(doc.kind)),text:doc.text,dirty:doc.dirty,kind:doc.kind||'markdown',extension:doc.extension||documentExtension(doc.kind),readOnly:!!doc.readOnly,readOnlyReason:doc.readOnlyReason||'',eolPolicy:doc.eolPolicy||detectEolPolicy(doc.text),imageBase:`mddoc://doc/${doc.id}/`,eol:isRawText(doc.kind)?({lf:'LF',crlf:'CRLF',none:'NONE',mixed:'MIXED',cr:'CR'}[doc.eolPolicy]):(doc.eol==='\r\n'?'CRLF':'LF'),tabs:tabList()});
function storePrefs(target=prefs){prefsEpoch++;prefsWritePending=false;atomicWrite(path.join(dataDir,'preferences.json'),JSON.stringify(target,null,2));windowStateDirty=false;if(!pendingPrefsDeltas.length)prefsPendingDirty=false;clearTimeout(windowStateTimer);windowStateTimer=undefined;}
function enqueuePrefsTask(task){
 const base=(prefsWriteTail||Promise.resolve()).catch(()=>{});
 const current=base.then(task);
 const settled=current.catch(()=>{});
 prefsWriteTail=settled;
 settled.finally(()=>{
  if(prefsWriteTail===settled)prefsWriteTail=null;
  if(!prefsWriteTail&&!(typeof closing==='boolean'&&closing)&&prefsWritePending){prefsWritePending=false;runPrefsAsync();}
 });
 return current;
}
function runPrefsAsync(){
 if(typeof closing==='boolean'&&closing)return;
 if(prefsWriteTail){prefsWritePending=true;return;}
 enqueuePrefsTask(async()=>{
  try{
   if((typeof closing==='boolean'&&closing)||!windowStateDirty)return;
   const epoch=++prefsEpoch,payload=JSON.stringify(prefs,null,2);
   const wrote=await atomicWriteAsync(path.join(dataDir,'preferences.json'),payload,{shouldAbort:()=>(typeof closing==='boolean'&&closing)||epoch!==prefsEpoch});
   if(wrote&&epoch===prefsEpoch)windowStateDirty=false;
  }catch(e){console.error('Window state:',e.message);}
 });
}
function commitPrefsDelta(buildDelta,refreshBackground=false){
 const entry={delta:null,build:buildDelta};
 pendingPrefsDeltas.push(entry);
 prefsPendingDirty=true;
 const dropEntry=()=>{const idx=pendingPrefsDeltas.indexOf(entry);if(idx>=0)pendingPrefsDeltas.splice(idx,1);if(!pendingPrefsDeltas.length)prefsPendingDirty=false;};
 return enqueuePrefsTask(async()=>{
  const delta=entry.build();
  entry.delta=delta;
  for(let attempt=0;attempt<3;attempt++){
   clearTimeout(windowStateTimer);windowStateTimer=undefined;prefsWritePending=false;
   if(typeof closing==='boolean'&&closing){
    const merged={...prefs,...delta};
    try{storePrefs(merged);}catch(err){dropEntry();throw err;}
    Object.assign(prefs,delta);dropEntry();
    if(refreshBackground&&win&&!win.isDestroyed())win.setBackgroundColor?.(themeBackgroundColor(prefs.theme));
    return prefs;
   }
   const epoch=++prefsEpoch,nextPrefs={...prefs,...delta};
   prefsPendingDirty=true;
   let wrote=false;
   try{
    wrote=await atomicWriteAsync(path.join(dataDir,'preferences.json'),JSON.stringify(nextPrefs,null,2),{shouldAbort:()=>(typeof closing==='boolean'&&closing)||epoch!==prefsEpoch});
   }catch(err){
    dropEntry();
    throw err;
   }
   if(wrote){
    Object.assign(prefs,delta);windowStateDirty=false;dropEntry();
    if(refreshBackground&&win&&!win.isDestroyed())win.setBackgroundColor?.(themeBackgroundColor(prefs.theme));
    return prefs;
   }
  }
  dropEntry();
  throw Error('偏好设置写入被中断，请重试。');
 });
}
function scheduleWindowStateSave(){if((typeof closing==='boolean'&&closing)||!windowTrackingReady)return;const next=captureWindowState(win,prefs.window||windowBaseline);if(!next.changed)return;prefs.window=next.state;windowStateDirty=true;clearTimeout(windowStateTimer);windowStateTimer=setTimeout(()=>{windowStateTimer=undefined;if(!windowStateDirty)return;if(typeof atomicWriteAsync==='function'){runPrefsAsync();return;}try{storePrefs();}catch(e){console.error('Window state:',e.message);}},500);}
function flushWindowState(){clearTimeout(windowStateArmTimer);windowStateArmTimer=undefined;clearTimeout(windowStateTimer);windowStateTimer=undefined;prefsEpoch++;prefsWritePending=false;if(!windowStateDirty&&!prefsPendingDirty&&!pendingPrefsDeltas.length)return;const merged={...prefs};const applied=[];for(const entry of pendingPrefsDeltas){const d=entry.delta||(entry.delta=entry.build());Object.assign(merged,d);applied.push(d);}try{storePrefs(merged);for(const d of applied)Object.assign(prefs,d);pendingPrefsDeltas.length=0;prefsPendingDirty=false;}catch(e){console.error('Window state:',e.message);}}
function remember(file){prefs.recent=[file,...prefs.recent.filter(p=>p!==file)].slice(0,10);storePrefs();}
function writeRecovery(){const dirtyDocs=[...documents.values()].filter(d=>d.dirty||d.preserveMissing);const drafts=dirtyDocs.map(d=>({path:d.path,text:d.text,bom:d.bom,eol:d.eol,kind:d.kind||'markdown',extension:documentExtension(d.kind),eolPolicy:d.eolPolicy||detectEolPolicy(d.text),readOnly:!!d.readOnly}));if(drafts.length)atomicWrite(recoveryFile,JSON.stringify({version:4,active:Math.max(0,dirtyDocs.findIndex(d=>d.id===doc.id)),documents:drafts,time:new Date().toISOString()}));else if(fs.existsSync(recoveryFile))fs.unlinkSync(recoveryFile);}
function recordRecovery(){if(typeof closing==='boolean'&&closing)return;clearTimeout(recoveryTimer);recoveryTimer=setTimeout(()=>{recoveryTimer=undefined;if(typeof closing==='boolean'&&closing)return;if(typeof atomicWriteAsync==='function'&&fs.promises?.unlink){runRecoveryAsync();return;}try{writeRecovery();recoveryRetryNeeded=false;}catch(e){recoveryRetryNeeded=true;console.error('Recovery:',e.message);if(win&&!win.isDestroyed())win.webContents.send('mddoc:command','recovery-error');}},500);}
function recoverySnapshot(){const dirtyDocs=[...documents.values()].filter(d=>d.dirty||d.preserveMissing);const drafts=dirtyDocs.map(d=>({path:d.path,text:d.text,bom:d.bom,eol:d.eol,kind:d.kind||'markdown',extension:documentExtension(d.kind),eolPolicy:d.eolPolicy||detectEolPolicy(d.text),readOnly:!!d.readOnly}));return {drafts,payload:drafts.length?JSON.stringify({version:4,active:Math.max(0,dirtyDocs.findIndex(d=>d.id===doc.id)),documents:drafts,time:new Date().toISOString()}):null};}
function runRecoveryAsync(){
 if(typeof closing==='boolean'&&closing)return;
 if(recoveryWritePromise){recoveryWritePending=true;return;}
 const epoch=++recoveryEpoch,{drafts,payload}=recoverySnapshot();
 recoveryWritePromise=(async()=>{
  try{
   if(drafts.length){
    const wrote=await atomicWriteAsync(recoveryFile,payload,{shouldAbort:()=>(typeof closing==='boolean'&&closing)||epoch!==recoveryEpoch});
    if(wrote)recoveryRetryNeeded=false;
   }else if(!(typeof closing==='boolean'&&closing)&&epoch===recoveryEpoch){
    try{await fs.promises.unlink(recoveryFile);}catch(err){if(err.code!=='ENOENT')throw err;}
    recoveryRetryNeeded=false;
   }
  }catch(e){
   if(!(typeof closing==='boolean'&&closing)&&epoch===recoveryEpoch){
    recoveryRetryNeeded=true;console.error('Recovery:',e.message);
    if(win&&!win.isDestroyed())win.webContents.send('mddoc:command','recovery-error');
   }
  }finally{
   recoveryWritePromise=null;
   if(!(typeof closing==='boolean'&&closing)&&recoveryWritePending){recoveryWritePending=false;runRecoveryAsync();}
  }
 })();
}
function docByteLength(d){if(d._bl?.t===d.text)return d._bl.b;const b=Buffer.byteLength(d.text);Object.defineProperty(d,'_bl',{value:{t:d.text,b},writable:true,configurable:true});return b;}
function sessionBytes(extra=0,overrideId=null,overrideBytes=0){let sum=extra;for(const d of documents.values())sum+=d.id===overrideId?overrideBytes:docByteLength(d);return sum;}
let lastMenuStateKey='';
function title(){if(typeof Menu!=='undefined'){const stateKey=(doc.kind||'markdown')+':'+(doc.readOnly?'1':'0');if(stateKey!==lastMenuStateKey){const menu=Menu.getApplicationMenu();if(menu){lastMenuStateKey=stateKey;for(const id of ['source','copy-document','exports','replace','jump-heading']){const item=menu.getMenuItemById(id);if(item)item.enabled=!(isRawText(doc.kind)&&(['source','copy-document','exports','jump-heading'].includes(id)||doc.readOnly));}}}}if(win&&!win.isDestroyed())win.setTitle(`${doc.dirty?'● ':''}${doc.path?path.basename(doc.path):('未命名'+documentExtension(doc.kind))} · MdDoc`);}
function loadFile(file){const kind=documentKind(file),target=fs.realpathSync(path.resolve(file));if(documentKind(target)!==kind)throw Error('文件别名与实际文件的文档类型不一致。');const existing=[...documents.values()].find(d=>d.path&&d.path.toLowerCase()===target.toLowerCase());if(existing){monitor.request(existing.id);if(doc!==existing&&[...documents.values()].some(d=>d.dirty))recordRecovery();doc=existing;title();return safeDoc();}const stat=fs.statSync(target);if(stat.size>MAX_DOCUMENT)throw Error('文档超过 12 MB。');const bytes=fs.readFileSync(target),parsed=decodeDocument(bytes),textBytes=Buffer.byteLength(parsed.text);checkCapacity(textBytes);doc={id:crypto.randomUUID(),generation:0,path:target,text:parsed.text,original:parsed.text,dirty:false,bom:parsed.bom,eol:parsed.eol,diskHash:hash(bytes),diskFingerprint:typeof fingerprint==='function'?fingerprint(stat):null,...textCapabilities(parsed.text,kind)};Object.defineProperty(doc,'_bl',{value:{t:doc.text,b:textBytes},writable:true,configurable:true});documents.set(doc.id,doc);monitor.reconcile();let openWarning;try{remember(doc.path);}catch(error){console.error('Recent files:',error);openWarning='文档已打开，但最近文件记录未能写入。可继续编辑和保存。';}recordRecovery();title();return {...safeDoc(),...(openWarning?{openWarning}:{})};}
// Called only with native launch arguments or trusted File objects from the preload.
function openDroppedFiles(files){
 if(!Array.isArray(files)||!files.length||files.length>20)throw Error('每次最多拖入 20 个文档。');
 const errors=[];
 for(const file of files){try{
  if(typeof file!=='string'||file.length>32768||file.includes('\0')||!path.isAbsolute(file)||file.startsWith('\\\\')||!/\.(md|markdown|mdown|txt|c|h|json)$/i.test(file))throw Error('仅支持本地 Markdown / TXT / C / H / JSON 文件。');
  const target=fs.realpathSync(file);
  if(!fs.statSync(target).isFile())throw Error('不能打开文件夹。');
  loadFile(file);
 }catch(error){errors.push((typeof file==='string'?path.basename(file)+': ':'')+error.message);}}
 return {document:safeDoc(),errors};
}
async function save(as=false,targetDoc=doc){
 const doc=targetDoc;
 let target=doc.path;
 if(as||!target){const isText=isRawText(doc.kind),extension=documentExtension(doc.kind),extensions=isText?[doc.kind]:['md','markdown','mdown'];const r=await dialog.showSaveDialog(win,{title:isText?'保存 UTF-8 '+doc.kind.toUpperCase():'保存 Markdown 文档',defaultPath:target||('未命名'+extension),filters:[{name:isText?doc.kind.toUpperCase()+' 原文':'Markdown',extensions}],properties:['showOverwriteConfirmation','createDirectory']});if(r.canceled)return null;target=r.filePath;if(!extensions.includes(path.extname(target).slice(1).toLowerCase()))target+=extension;}
 let precheckedDisk;
 if(doc.path&&path.resolve(target).toLowerCase()===path.resolve(doc.path).toLowerCase())precheckedDisk=diskState(target);
 target=fs.existsSync(target)?fs.realpathSync(target):path.join(fs.realpathSync(path.dirname(target)),path.basename(target));
 if(documentKind(target)!==(doc.kind||'markdown'))throw Error('保存目标的实际文件类型与当前文档不一致。');

 // Relative attachments must remain meaningful when saving to a new folder.
 if(!isRawText(doc.kind)&&doc.path&&path.dirname(target).toLowerCase()!==path.dirname(doc.path).toLowerCase()&&/!\[/.test(doc.text)){
  precheckedDisk=undefined;
  const r=await dialog.showMessageBox(win,{type:'info',message:'另存到新目录时，已有相对图片链接不会自动搬移。请同时复制图片文件夹，或保存在原目录。',buttons:['取消','继续另存'],defaultId:0,cancelId:0});if(r.response===0)return null;
 }
 const occupied=[...documents.values()].find(d=>d.id!==doc.id&&d.path&&path.resolve(d.path).toLowerCase()===path.resolve(target).toLowerCase());if(occupied)throw Error('目标文件已在另一个标签打开。请切换到该标签，或选择不同文件名。');
 const bytes=isRawText(doc.kind)?encodeTextDocument(doc):encodeDocument(doc.text,doc);if(bytes.length>MAX_DOCUMENT)throw Error('编码后的文档超过 12 MB，未写入文件。');const effectiveSaveBytes=isRawText(doc.kind)?bytes.length-(doc.bom?3:0):Math.max(Buffer.byteLength(doc.text),bytes.length-(doc.bom?3:0));if(typeof sessionBytes==='function'&&sessionBytes(0,doc.id,effectiveSaveBytes)>MAX_SESSION)throw Error('保存后的文档文本总量超过 48 MB，未写入文件。');const allowed=await authorizeWrite(doc,target,precheckedDisk);if(allowed==='cancel')return null;if(allowed==='save-as')return save(true,doc);try{atomicWrite(target,bytes,true);}catch(error){throw documentWriteError(error);}doc.path=target;doc.preserveMissing=false;doc.generation=(doc.generation||0)+1;if(isRawText(doc.kind)){doc.text=bytes.toString('utf8').slice(doc.bom?1:0);if(!doc.readOnly&&doc.eolPolicy==='none')doc.eolPolicy=detectEolPolicy(doc.text);}doc.original=doc.text;Object.defineProperty(doc,'_bl',{value:{t:doc.text,b:Buffer.byteLength(doc.text)},writable:true,configurable:true});doc.diskHash=hash(bytes);let nextFp=null;try{if(typeof fingerprint==='function'&&fs.statSync)nextFp=fingerprint(fs.statSync(target));}catch{}doc.diskFingerprint=nextFp;doc.dirty=false;monitor.reconcile();monitor.accepted(doc.id,nextFp);let saveWarning;try{remember(target);}catch(error){console.error('Recent files:',error);saveWarning='文档已保存，但最近文件记录未能写入。可继续编辑；下次保存时将再次尝试。';}recordRecovery();title();return {...safeDoc(doc),...(saveWarning?{saveWarning}:{})};
}
async function mayLeave(doc){if(doc.path&&!doc.preserveMissing){try{fs.statSync(doc.path);}catch(error){if(error.code!=='ENOENT')throw error;doc.preserveMissing=true;recordRecovery();}}if(!doc.dirty&&!doc.preserveMissing)return true;const r=await dialog.showMessageBox(win,{type:'question',message:'保存对当前文档的修改？',detail:doc.path||('未命名'+documentExtension(doc.kind)),buttons:['保存','不保存','取消'],defaultId:0,cancelId:2});if(r.response===2)return false;if(r.response===0)return !!(await save(false,doc));return true;}
async function exclusive(fn){if(busy||reservations.size)return {busy:true};busy=true;try{return await fn();}finally{busy=false;}}
async function pickOpen(recentIndex){let file;const isRecent=Number.isInteger(recentIndex);if(isRecent){file=prefs.recent[recentIndex];if(!file)return null;}else{const r=await dialog.showOpenDialog(win,{title:'打开 Markdown / TXT / C / H / JSON',properties:['openFile'],filters:[{name:'Markdown / 文本 / 代码',extensions:['md','markdown','mdown','txt','c','h','json']} ]});if(r.canceled)return null;file=r.filePaths[0];}try{return loadFile(file);}catch(error){if(isRecent&&error?.code==='ENOENT'){prefs.recent=(prefs.recent||[]).filter(p=>p!==file);try{storePrefs();}catch(e){console.error('Recent files:',e);}return {missingRecent:true,path:file,preferences:prefs};}throw error;}}
async function writeImage(bytes,name,doc=activeDocument()){
 if(isRawText(doc.kind))throw Error('TXT / C / H / JSON 文档不支持插入图片。');
 if(!doc.path)throw new Error('请先保存文档，再粘贴或插入图片。');
 if(bytes.length>24*1024*1024)throw new Error('单张图片不能超过 24 MB。');
 const img=nativeImage.createFromBuffer(Buffer.from(bytes));if(img.isEmpty())throw new Error('仅支持 PNG、JPEG、GIF、WebP、BMP 等普通图片。');
 const folder=path.join(path.dirname(doc.path),path.basename(doc.path,path.extname(doc.path))+'.assets');await fs.promises.mkdir(folder,{recursive:true});
 const [realDir,realFolder]=await Promise.all([fs.promises.realpath(path.dirname(doc.path)),fs.promises.realpath(folder)]);
 if(!inside(realDir,realFolder))throw new Error('附件目录指向文档目录之外，已停止写入。');
 const file=path.join(realFolder,`${Date.now()}-${crypto.randomBytes(4).toString('hex')}.png`);await fs.promises.writeFile(file,img.toPNG(),{flag:'wx'});
 return {markdown:`![${String(name||'图片').replace(/[\[\]\r\n]/g,'').slice(0,100)}](${path.relative(path.dirname(doc.path),file).split(path.sep).map(part=>encodeURIComponent(part).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16))).join('/')})`,path:file};
}
const MIME={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.svg':'image/svg+xml','.avif':'image/avif','.bmp':'image/bmp'};
async function responseFileAsync(file){return new Response(await fs.promises.readFile(file),{headers:{'Content-Type':MIME[path.extname(file).toLowerCase()]||'application/octet-stream','X-Content-Type-Options':'nosniff'}});}
function setupProtocol(){protocol.handle('mddoc',async request=>{try{const u=new URL(request.url);if(u.hostname==='app'){let rel=decodeURIComponent(u.pathname);const root=path.join(__dirname,'ui');const file=path.resolve(root,'.'+rel);if(!inside(root,file))return new Response('Not found',{status:404});const stat=await fs.promises.stat(file);if(!stat.isFile())return new Response('Not found',{status:404});return await responseFileAsync(file);}if(u.hostname==='doc'){const parts=u.pathname.split('/'),doc=documents.get(parts[1]);if(!doc?.path||isRawText(doc.kind))return new Response('Denied',{status:403});return await responseFileAsync(imagePath(path.dirname(doc.path),parts.slice(2).join('/')));}return new Response('Denied',{status:403});}catch{return new Response('Not found',{status:404});}});}
function secureSession(s){s.setPermissionRequestHandler((_wc,_p,callback)=>callback(false));s.setPermissionCheckHandler(()=>false);s.webRequest.onBeforeRequest((details,callback)=>{const ok=/^(mddoc:|data:|blob:|devtools:)/.test(details.url);callback({cancel:!ok});});s.on('will-download',e=>e.preventDefault());}
function register(name,fn){ipcMain.handle('mddoc:'+name,async(event,...args)=>{if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!event.senderFrame.url.startsWith('mddoc://app/index.html'))throw Error('Unauthorized');return fn(...args);});}
async function openWebLink(url){if(typeof url!=='string'||url.length>4096)return false;let parsed;try{parsed=new URL(url);}catch{return false;}const h=String(parsed.hostname||'').toLowerCase();const internal=h==='tauri.localhost'||h==='mddoc-doc.localhost'||h==='mddoc-export.localhost'||h.endsWith('.tauri.localhost')||h.endsWith('.mddoc-doc.localhost')||h.endsWith('.mddoc-export.localhost');if(!['http:','https:'].includes(parsed.protocol)||!h||internal||parsed.username||parsed.password)return false;const r=await dialog.showMessageBox(win,{type:'question',message:'在系统浏览器中打开这个链接？',detail:parsed.href,buttons:['取消','打开'],defaultId:0,cancelId:0});if(r.response===1){await shell.openExternal(parsed.href);return true;}return false;}
function registerIPC(){
 register('external-prepare',async(id,generation,version,discard=false)=>{
  if(typeof id!=='string'||!Number.isInteger(generation)||!Number.isInteger(version)||typeof discard!=='boolean')throw Error('无效的外部更新请求。');
  if(busy||reservations.size||closeRequested)return {busy:true};
  const d=documents.get(id),candidate=monitor.candidate(id);
  if(!d||generation!==(d.generation||0)||candidate?.version!==version||candidate.status!=='changed')return {stale:true};
  if(candidate.hash===d.diskHash)return {stale:true};
  if(candidate.kind!==d.kind)throw Error('外部文件类型改变，已保留当前内容。');
  if(sessionBytes(0,id,Buffer.byteLength(candidate.text))>MAX_SESSION)throw Error('重新加载会超过 48 MiB 会话容量，已保留当前内容。');
  busy=true;
  try{
   if(d.dirty){if(!discard)return {dirty:true};const answer=await dialog.showMessageBox(win,{type:'warning',title:'重新加载磁盘内容',message:'这会丢弃此标签的未保存修改和撤销历史。',buttons:['取消','丢弃修改并重新加载'],defaultId:0,cancelId:0});if(answer.response!==1)return {canceled:true};}
   if(documents.get(id)!==d||(d.generation||0)!==generation||monitor.candidate(id)?.version!==version||diskState(d.path)!==candidate.hash){monitor.request(id);return {stale:true};}
   const token=crypto.randomUUID(),replacement={...d,...candidate,original:candidate.text,diskHash:candidate.hash,diskFingerprint:candidate.fingerprint||null,dirty:false,preserveMissing:false,generation:generation+1};
   delete replacement.version;delete replacement.status;delete replacement.hash;delete replacement.fingerprint;
   reservations.set(id,{token,source:d,path:d.path,generation,candidate,replacement});
   return {token,document:safeDoc(replacement)};
  }finally{busy=false;}
 });
 register('external-finish',(id,token,applied)=>{
  if(typeof id!=='string'||typeof token!=='string'||typeof applied!=='boolean')throw Error('无效的更新确认。');
  const prior=finishedReloads.get(id),current=documents.get(id);if(prior?.token===token&&applied&&current&&(current.generation||0)===prior.generation)return safeDoc(current);
  const reservation=reservations.get(id),d=documents.get(id);
  if(!reservation||reservation.token!==token||d!==reservation.source||d.path!==reservation.path||(d.generation||0)!==reservation.generation)return {stale:true};
  if(!applied){reservations.delete(id);return {canceled:true};}
  Object.assign(d,reservation.replacement);delete d._bl;reservations.delete(id);finishedReloads.set(id,{token,generation:d.generation});
  for(const key of finishedReloads.keys())if(!documents.has(key))finishedReloads.delete(key);
  recordRecovery();title();monitor.accepted(id,d.diskFingerprint);return safeDoc(d);
 });
 register('close-ready',()=>closeController.completeClose({fromRenderer:true}));
 register('close-cancel',()=>closeController.cancelClose());
 register('renderer-ready',()=>{rendererReady=true;return true;});
 register('activate',id=>exclusive(async()=>{if(typeof id!=='string'||!documents.has(id))throw Error('文档标签已关闭。');const next=documents.get(id);if(doc!==next&&[...documents.values()].some(d=>d.dirty))recordRecovery();doc=next;monitor.request(doc.id);title();return safeDoc();}));
 register('tab-context-menu',id=>{
  if(!win||win.isDestroyed()||typeof id!=='string'||!documents.has(id))return false;
  const target=documents.get(id),hasPath=!!target.path;
  const sendAction=action=>{if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed()&&!win.webContents.isCrashed())win.webContents.send('mddoc:tab-action',{action,id});};
  Menu.buildFromTemplate([
   {label:'关闭标签',click:()=>sendAction('close')},
   {label:'关闭其他标签',enabled:documents.size>1,click:()=>sendAction('close-others')},
   {type:'separator'},
   {label:'复制文件路径',enabled:hasPath,click:()=>clipboard.writeText(target.path)},
   {label:'在资源管理器中显示',enabled:hasPath,click:()=>shell.showItemInFolder(target.path)}
  ]).popup({window:win});
  return true;
 });
 register('close-document',id=>exclusive(async()=>{const closingDoc=documents.get(id);if(!closingDoc)return null;if(!(await mayLeave(closingDoc)))return {canceled:true,tabs:tabList()};const ids=[...documents.keys()],index=ids.indexOf(id);documents.delete(id);finishedReloads.delete(id);monitor.reconcile();if(doc.id===id){doc=documents.get(ids[index+1])||documents.get(ids[index-1])||emptyDocument();documents.set(doc.id,doc);}recordRecovery();title();return safeDoc();}));
 register('close-other-documents',id=>exclusive(async()=>{if(typeof id!=='string'||!documents.has(id))throw Error('文档标签已关闭。');const otherIds=[...documents.keys()].filter(otherId=>otherId!==id),closedIds=[];let canceled=false;for(const otherId of otherIds){const closingDoc=documents.get(otherId);if(!closingDoc)continue;if(!(await mayLeave(closingDoc))){canceled=true;break;}documents.delete(otherId);finishedReloads.delete(otherId);closedIds.push(otherId);}if(closedIds.length){doc=documents.get(id);monitor.reconcile();recordRecovery();title();}return {...safeDoc(),closedIds,canceled};}));
 register('help',async kind=>{
  if(!['changelog','licenses','about'].includes(kind))throw Error('Invalid help topic');
  if(kind==='about')return {title:'关于 MdDoc',text:`MdDoc ${app.getVersion()}\n作者：pang hui\n\nWindows 本地 Markdown 编辑器\n离线编辑 · 即时渲染与源码 · 本地图片 · PDF / Word / HTML / PNG 导出\n\n原创代码与文档采用 MIT 许可证。第三方组件遵守各自许可证。\nMdDoc 是独立应用，与 Typora 无关联。\n\n帮助内容随应用提供，无需网络；升级记录不代表自动更新检查。`};
  if(kind==='changelog')return {title:'升级记录',text:await fs.promises.readFile(path.join(__dirname,'ui','vendor','changelog.txt'),'utf8')};
  const compressed=await fs.promises.readFile(path.join(__dirname,'ui','vendor','help-data.json.gz'));
  const raw=await require('node:util').promisify(require('node:zlib').gunzip)(compressed);
  const data=JSON.parse(raw.toString('utf8'));
  return {title:'开源许可',sections:data.licenses};
 });
 register('bootstrap',()=>{monitor.checkAll();return {document:safeDoc(),preferences:prefs,version:app.getVersion(),dataDir};});
 register('refresh-preferences',()=>{monitor.checkAll();return prefs;});
 register('preflight-edit',(id,text,generation)=>{const target=documents.get(id);if(!target||activeDocument().id!==id||reservations.has(id)||(generation??0)!==(target.generation||0))throw Error('文档状态已变化，未执行替换。请重试。');require('./edit-capacity').validatePlannedEdit(target,text,documents.values());return true;});
 register('change',(id,text,dirty,generation)=>{const doc=documents.get(id);if(!doc)return false;if(reservations.has(id)||(generation??0)!==(doc.generation||0))throw Error('文档版本已改变，未应用过期编辑。');if(typeof text!=='string'||Buffer.byteLength(text)>MAX_DOCUMENT)throw Error('文档过大。');if(isRawText(doc.kind)&&doc.readOnly){if(text!==doc.text||!!dirty!==doc.dirty)throw Error('只读原文文档不能修改。');if(recoveryRetryNeeded&&!recoveryTimer)recordRecovery();return true;}if(isRawText(doc.kind)&&dirty)validateTextScalars(text,{editable:true});if(isRawText(doc.kind)&&dirty&&text.includes('\r'))throw Error('原文编辑内容必须使用 LF 换行。');const proposed=dirty?text:doc.original,proposedBytes=Buffer.byteLength(proposed);if(sessionBytes(0,id,proposedBytes)>MAX_SESSION)throw Error('打开文档的文本总量限制为 48 MB。请先撤销本次编辑或缩小当前文本，再保存或关闭其他标签。');// Keep validation above the no-op check, including the renderer payload when clean.
 if(doc.text===proposed&&doc.dirty===!!dirty){
  // Do not postpone a pending snapshot. A failed snapshot still needs a retry.
  if(recoveryRetryNeeded&&!recoveryTimer)recordRecovery();
  return true;
 }
 doc.text=proposed;Object.defineProperty(doc,'_bl',{value:{t:proposed,b:proposedBytes},writable:true,configurable:true});doc.dirty=!!dirty;recordRecovery();title();return true;});
 register('open',i=>exclusive(()=>pickOpen(i)));
 register('open-dropped',files=>exclusive(()=>openDroppedFiles(files)));
 register('has-pending-launch',()=>launchQueue.hasPending());
 register('open-launch',()=>{
  if(busy||reservations.size||closeRequested||closing)return {busy:true};
  return exclusive(()=>{
   const file=launchQueue.shift(),notice=launchQueue.takeNotice();
   if(!file&&!notice)return null;
   const result=file?openDroppedFiles([file]):{document:null,errors:[]};
   if(notice)result.errors.unshift(notice);
   return {...result,pending:launchQueue.hasPending()};
  });
 });
 register('new',()=>exclusive(async()=>{checkCapacity();doc=emptyDocument();documents.set(doc.id,doc);recordRecovery();title();return safeDoc();}));
 register('save',(as,id)=>exclusive(()=>save(!!as,activeDocument(id))));
 register('copy-document',id=>exclusive(async()=>{
  if(typeof id!=='string')throw Error('文档标识无效。');
  const active=activeDocument(id);if(isRawText(active.kind))throw Error('TXT / C / H / JSON 文档不支持复制文档和图片。');const snapshot={...active};
  const unchanged=()=>{const current=activeDocument(id);if(current.path!==snapshot.path||current.text!==snapshot.text||current.bom!==snapshot.bom||current.eol!==snapshot.eol)throw Error('文档在复制时发生改变，请重试。');};
  const {prepareCopy,writeCopy}=require('./copy-document');
  const plan=prepareCopy(snapshot);
  const result=await dialog.showOpenDialog(win,{title:'复制文档和图片：选择存放新副本文件夹的位置',properties:['openDirectory','createDirectory']});
  if(result.canceled)return null;
  unchanged();
  return writeCopy(plan,result.filePaths[0],{trash:folder=>shell.trashItem(folder),checkpoint:unchanged});
 }));
 register('import-images',(items,id)=>exclusive(async()=>{const doc=activeDocument(id);if(isRawText(doc.kind))throw Error('TXT / C / H / JSON 文档不支持插入图片。');if(!Array.isArray(items)||items.length>20)throw Error('每次最多插入 20 张图片。');const results=[];for(const item of items){if(!(item.bytes instanceof Uint8Array)&&!Array.isArray(item.bytes))throw Error('图片数据无效');results.push(await writeImage(Buffer.from(item.bytes),item.name,doc));}return results;}));
 register('choose-images',id=>exclusive(async()=>{const doc=activeDocument(id);if(isRawText(doc.kind))throw Error('TXT / C / H / JSON 文档不支持插入图片。');if(!doc.path)throw Error('请先保存文档，再插入图片。');const r=await dialog.showOpenDialog(win,{title:'插入本地图片',properties:['openFile','multiSelections'],filters:[{name:'图片',extensions:['png','jpg','jpeg','webp','gif','bmp']}]});if(r.canceled)return [];const out=[];for(const f of r.filePaths.slice(0,20)){const st=await fs.promises.stat(f);if(!st.isFile())throw new Error('不能插入文件夹。');if(st.size>24*1024*1024)throw new Error('单张图片不能超过 24 MB。');out.push(await writeImage(await fs.promises.readFile(f),path.basename(f),doc));}return out;}));
 register('preferences',changes=>commitPrefsDelta(()=>{const delta={};if(changes&&['light','dark'].includes(changes.theme))delta.theme=changes.theme;if(Number.isInteger(changes?.fontSize)&&changes.fontSize>=14&&changes.fontSize<=26)delta.fontSize=changes.fontSize;if(['wide','reading'].includes(changes?.pageWidth))delta.pageWidth=changes.pageWidth;if(Number.isInteger(changes?.sidebarWidth)&&changes.sidebarWidth>=SIDEBAR_BOUNDS.minWidth&&changes.sidebarWidth<=SIDEBAR_BOUNDS.maxWidth)delta.sidebarWidth=changes.sidebarWidth;if(typeof changes?.headerCollapsed==='boolean')delta.headerCollapsed=changes.headerCollapsed;if(typeof changes?.sidebarHidden==='boolean')delta.sidebarHidden=changes.sidebarHidden;if(typeof changes?.pdfLandscape==='boolean')delta.pdfLandscape=changes.pdfLandscape;if(typeof changes?.pdfPageNumbers==='boolean')delta.pdfPageNumbers=changes.pdfPageNumbers;return delta;},true));
 register('clear-recent',()=>commitPrefsDelta(()=>({recent:[]})));
 register('toggle-fullscreen',()=>{if(!win||win.isDestroyed())return false;const next=!win.isFullScreen();win.setFullScreen(next);return next;});
 register('open-link',openWebLink);
 register('open-rendered-link',(id,generation,href)=>exclusive(async()=>{
  if(typeof id!=='string'||!Number.isInteger(generation)||typeof href!=='string'||href.length>4096)
   throw Error('链接操作无效，请重新点击。');
  const origin=activeDocument(id);
  if(closeRequested||closing||origin.kind!=='markdown'||(origin.generation||0)!==generation)
   throw Error('文档状态已变化，请重新点击链接。');
  if(/^https?:\/\//i.test(href)){
   let url;
   try{url=new URL(href);}catch{throw Error('链接地址无效，未打开。');}
   if(!url.hostname||url.username||url.password)throw Error('链接地址不明确，或含有登录凭据，未打开。');
   await openWebLink(url.href);return null;
  }
  const {resolveLocalLink}=require('./local-link');
  const resolved=resolveLocalLink(origin.path,href);
  if(resolved.kind==='markdown')return loadFile(resolved.target);
  const result=await dialog.showMessageBox(win,{type:'question',title:'打开本地 HTML 报告',
   message:'在系统浏览器中打开此本地 HTML 文件？',
   detail:resolved.target+'\n\n该文件可能包含脚本或联网资源，请仅打开可信报告。',
   buttons:['取消','打开'],defaultId:0,cancelId:0});
  if(result.response!==1)return null;
  if(closeRequested||closing||doc!==origin||(origin.generation||0)!==generation
     ||resolveLocalLink(origin.path,href).target!==resolved.target)
   throw Error('链接目标或文档状态已变化，请重新点击。');
  await shell.openExternal(require('node:url').pathToFileURL(resolved.target).href);
  return null;
 }));
 register('export',(kind,payload,id)=>exclusive(()=>exportService.exportDocument(kind,payload,activeDocument(id))));
}
// Export pages stay in memory inside export-service.js.
function effectivePdfOptions(){
 const merged={...prefs};
 for(const entry of pendingPrefsDeltas){const d=entry.delta||entry.build();Object.assign(merged,d);}
 return {landscape:merged.pdfLandscape===true,pageNumbers:merged.pdfPageNumbers===true};
}
const exportService=createExportService({session,BrowserWindow,dialog,nativeImage,fs,path,crypto,atomicWrite,atomicWriteAsync,imagePath,isRawText,secureSession,getWin:()=>win,getPdfOptions:effectivePdfOptions,isOpenDocumentPath:target=>[...documents.values()].some(d=>d.path&&path.resolve(d.path).toLowerCase()===path.resolve(target).toLowerCase())});
const closeController=createCloseController({
 exclusive,
 getWin:()=>win,
 getCloseRequested:()=>closeRequested,
 setCloseRequested:v=>{closeRequested=v;},
 getClosing:()=>closing,
 setClosing:v=>{closing=v;},
 getRendererReady:()=>rendererReady,
 setRendererReady:v=>{rendererReady=v;},
 isBusy:()=>busy,
 hasReservations:()=>reservations.size>0,
 clearReservations:()=>reservations.clear(),
 getOrderedDocuments:()=>[doc,...[...documents.values()].filter(d=>d.id!==doc.id)],
 mayLeave,
 tabList,
 allSafeDocs:()=>[...documents.values()].map(d=>safeDoc(d)),
 recoveryFile,
 fs,
 clearRecoveryTimer:()=>{clearTimeout(recoveryTimer);recoveryTimer=undefined;},
 abortPendingRecovery:()=>{clearTimeout(recoveryTimer);recoveryTimer=undefined;recoveryWritePending=false;recoveryEpoch++;},
 waitRecoveryIdle:()=>recoveryWritePromise,
 recordRecovery,
 showErrorBox:(titleText,messageText)=>dialog.showErrorBox(titleText,messageText),
 quitApp:()=>app.quit(),
});
function menu(){
 lastMenuStateKey='';
 const cmd=id=>()=>{if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed()&&!win.webContents.isCrashed())win.webContents.send('mddoc:command',id);};
 Menu.setApplicationMenu(Menu.buildFromTemplate([
  {label:'文件(&F)',submenu:[
   {label:'新建',accelerator:'CmdOrCtrl+N',click:cmd('new')},
   {label:'打开…',accelerator:'CmdOrCtrl+O',click:cmd('open')},
   {label:'关闭标签',accelerator:'CmdOrCtrl+W',click:cmd('close-tab')},
   {label:'关闭其他标签',click:cmd('close-other-tabs')},
   {type:'separator'},
   {label:'保存',accelerator:'CmdOrCtrl+S',click:cmd('save')},
   {label:'另存为…',accelerator:'CmdOrCtrl+Shift+S',click:cmd('save-as')},
   {label:'复制文档和图片…',id:'copy-document',click:cmd('copy-document')},
   {type:'separator'},
   {id:'exports',label:'导出',submenu:[
    {label:'PDF…',accelerator:'CmdOrCtrl+P',click:cmd('export-pdf')},
    {label:'Word…',click:cmd('export-docx')},
    {label:'HTML…',click:cmd('export-html')},
    {label:'PNG…',click:cmd('export-png')}]},
   {type:'separator'},{role:'quit',label:'退出'}]},
  {label:'编辑(&E)',submenu:[
   {label:'撤销',accelerator:'CmdOrCtrl+Z',id:'undo',click:cmd('undo')},{label:'重做',accelerator:'CmdOrCtrl+Shift+Z',id:'redo',click:cmd('redo')},
   {type:'separator'},{id:'cut',role:'cut',label:'剪切'},{role:'copy',label:'复制'},
   {id:'paste',role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'},
   {type:'separator'},
   {label:'查找…',accelerator:'CmdOrCtrl+F',click:cmd('find')},
   {label:'替换…',accelerator:'CmdOrCtrl+Alt+F',id:'replace',click:cmd('replace')},
   {label:'跳转到行…',accelerator:'CmdOrCtrl+G',click:cmd('goto-line')}]},
  {label:'视图(&V)',submenu:[
   {label:'命令面板…',accelerator:'CmdOrCtrl+Shift+P',click:cmd('palette')},
   {label:'跳转到标题…',id:'jump-heading',accelerator:'CmdOrCtrl+Shift+O',click:cmd('jump-heading')},
   {label:'快速切换文档…',accelerator:'CmdOrCtrl+Alt+O',click:cmd('switch-document')},
   {label:'下一个标签',accelerator:'Ctrl+Tab',click:cmd('next-tab')},
   {label:'上一个标签',accelerator:'Ctrl+Shift+Tab',click:cmd('previous-tab')},
   {type:'separator'},
   {label:'切换源码 / 即时渲染',accelerator:'CmdOrCtrl+/',id:'source',click:cmd('source')},
   {label:'专注模式',accelerator:'F8',click:cmd('focus')},
   {label:'显示 / 隐藏侧边栏',accelerator:'CmdOrCtrl+Alt+B',click:cmd('toggle-sidebar')},
   {label:'折叠 / 展开顶部栏',accelerator:'CmdOrCtrl+Alt+H',click:cmd('toggle-header')},
   {label:'切换浅色 / 深色主题',click:cmd('theme')},
   {type:'separator'},
   {role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},
   {role:'zoomOut',label:'缩小'},{type:'separator'},{role:'togglefullscreen',label:'全屏'}]},
  {label:'帮助(&H)',submenu:[
   {label:'升级记录',click:cmd('help-changelog')},
   {label:'开源许可',click:cmd('help-licenses')},
   {type:'separator'},{label:'关于 MdDoc',click:cmd('help-about')}]}
 ]));
}

if(hasSingleInstanceLock){app.whenReady().then(async()=>{setupProtocol();secureSession(session.defaultSession);registerIPC();
 let recovered=false;
 if(fs.existsSync(recoveryFile)){
  try{
   const rec=require('./recovery').parseRecovery(fs.readFileSync(recoveryFile,'utf8'),{maxTabs:MAX_TABS,maxSession:MAX_SESSION});
   if(rec.documents.length){const r=await dialog.showMessageBox({type:'question',message:`发现 ${rec.documents.length} 份未保存草稿，是否恢复？`,detail:'草稿将恢复为未命名标签；原文件不会被自动覆盖。',buttons:['恢复草稿','忽略'],defaultId:0,cancelId:0});if(r.response===0){documents.clear();for(const draft of rec.documents){const d={...emptyDocument(),text:draft.text,original:draft.text,dirty:true,bom:!!draft.bom,eol:draft.eol==='\r\n'?'\r\n':'\n',...textCapabilities(draft.text,draft.kind||'markdown',draft.eolPolicy||detectEolPolicy(draft.text),!!draft.readOnly)};documents.set(d.id,d);}doc=[...documents.values()][rec.active];recovered=true;}}
  }catch(error){dialog.showErrorBox('草稿恢复未完成',error.message+'\n原 recovery.json 保持不变。请先备份草稿文件，再检查格式或分批恢复。');app.quit();return;}
 }
 if(!recovered){const arg=launchQueue.shift();try{if(arg){documents.clear();loadFile(path.resolve(arg));}else doc.text=doc.original=readme();}catch(e){dialog.showErrorBox('打开失败',e.message);doc=emptyDocument();doc.text=doc.original=readme();documents.set(doc.id,doc);}}
 const initialWindow=normalizeWindowState(prefs.window,screen?.getAllDisplays?.()||[]);
 win=new BrowserWindow({width:initialWindow.width,height:initialWindow.height,...(Number.isInteger(initialWindow.x)&&Number.isInteger(initialWindow.y)?{x:initialWindow.x,y:initialWindow.y}:{}),minWidth:840,minHeight:580,show:false,backgroundColor:themeBackgroundColor(prefs.theme),autoHideMenuBar:false,icon:path.join(__dirname,'ui','icon.png'),webPreferences:{preload:path.join(__dirname,'preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,spellcheck:false}});
 win.webContents.on('render-process-gone',()=>closeController.onRenderProcessGone());
 win.webContents.on('did-fail-load',(_event,_code,_desc,_url,isMainFrame)=>{if(isMainFrame)rendererReady=false;});
 win.webContents.on('did-start-navigation',(_event,_url,isInPlace,isMainFrame)=>closeController.onMainFrameReset(isInPlace,isMainFrame));
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());
 win.on('focus',()=>monitor.checkAll());
 win.on('close',e=>closeController.handleWindowClose(e));
 menu();await win.loadURL('mddoc://app/index.html');title();for(const ev of ['resize','move','maximize','unmaximize'])win.on(ev,scheduleWindowStateSave);if(process.env.MDDOC_TEST_HIDDEN){windowBaseline=prefs.window||null;windowTrackingReady=true;}else{if(initialWindow.maximized)win.maximize();win.show();windowStateArmTimer=setTimeout(()=>{windowStateArmTimer=undefined;windowBaseline=captureWindowState(win,prefs.window).state||prefs.window||null;windowTrackingReady=true;},350);windowStateArmTimer.unref?.();}
});}
app.on('second-instance',(_event,argv,workingDirectory,additionalData)=>{
 launchQueue.enqueue(secondLaunchFiles(argv,workingDirectory,app.isPackaged,additionalData));
 if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed()&&!win.webContents.isCrashed()){
  if(launchQueue.hasPending())win.webContents.send('mddoc:command','open-launch');
  if(!process.env.MDDOC_TEST_HIDDEN){if(win.isMinimized())win.restore();win.show();win.focus();}
 }
});
app.on('window-all-closed',()=>app.quit());
app.on('will-quit',()=>{const needsSyncRecovery=!closing&&(recoveryTimer!==undefined||recoveryWritePending||recoveryRetryNeeded)&&[...documents.values()].some(d=>d.dirty||d.preserveMissing);clearTimeout(recoveryTimer);recoveryTimer=undefined;recoveryWritePending=false;recoveryEpoch++;if(needsSyncRecovery){try{writeRecovery();recoveryRetryNeeded=false;}catch(e){console.error('Recovery:',e.message);}}flushWindowState();monitor.dispose();});



