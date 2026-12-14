'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),crypto=require('node:crypto');
const {hash,decodeDocument,MAX_DOCUMENT}=require('../src/file-utils');
const main=fs.readFileSync(path.join(__dirname,'../src/main.js'),'utf8'),preload=fs.readFileSync(path.join(__dirname,'../src/preload.js'),'utf8'),renderer=fs.readFileSync(path.join(__dirname,'../src/ui/renderer.js'),'utf8');
function mainHarness(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mddoc-drop-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const original={id:'original',path:null,text:'unsaved first document',original:'',dirty:true},documents=new Map([[original.id,original]]);
 const context={...require('../src/document-kind'),fs,path,crypto,hash,decodeDocument,MAX_DOCUMENT,MAX_TABS:20,MAX_SESSION:48*1024*1024,Buffer,documents,monitor:{request(){},reconcile(){}},doc:original,remember(){},recordRecovery(){},title(){}};
 context.safeDoc=()=>({...context.doc,tabs:[...documents.values()].map(d=>({id:d.id,path:d.path,dirty:d.dirty}))});
 vm.createContext(context);
 vm.runInContext(main.slice(main.indexOf('function checkCapacity('),main.indexOf('function activeDocument('))+main.slice(main.indexOf('function docByteLength('),main.indexOf('function title('))+main.slice(main.indexOf('function loadFile('),main.indexOf('async function save(')),context);
 return {context,original,documents,file(name,text='# '+name+'\n'){const file=path.join(dir,name);fs.writeFileSync(file,text);return file;},dir};
}
test('dropped Markdown files add tabs without replacing or saving unsaved document',t=>{
 const h=mainHarness(t),a=h.file('中文 # first.MD','\ufeff# First\r\n'),b=h.file('second.markdown');const result=h.context.openDroppedFiles([a,b]);
 assert.equal(result.errors.length,0);assert.equal(h.documents.size,3);assert.equal(h.original.text,'unsaved first document');assert.equal(h.original.dirty,true);assert.equal(result.document.path,fs.realpathSync(b));const first=[...h.documents.values()].find(d=>d.path===fs.realpathSync(a));assert.equal(first.bom,true);assert.equal(first.eol,'\r\n');
});
test('dropping the same file again activates existing dirty tab without rereading or duplicate',t=>{
 const h=mainHarness(t),a=h.file('same.md');h.context.openDroppedFiles([a,a]);const first=h.context.doc;first.text='unsaved current edits';first.dirty=true;fs.writeFileSync(a,'changed on disk');h.context.openDroppedFiles([a]);assert.equal(h.documents.size,2);assert.equal(h.context.doc,first);assert.equal(first.text,'unsaved current edits');assert.equal(first.dirty,true);
});
test('invalid files do not block later valid files or discard previous successful tabs',t=>{
 const h=mainHarness(t),a=h.file('a.md'),b=h.file('b.mdown'),folder=path.join(h.dir,'folder.md');fs.mkdirSync(folder);
 const result=h.context.openDroppedFiles([a,folder,path.join(h.dir,'missing.md'),b]);assert.equal(result.errors.length,2);assert.equal(result.document.path,fs.realpathSync(b));assert.equal(h.documents.size,3);
});
test('drop validates count, absolute local paths, extension, encoding and existing size limits',t=>{
 const h=mainHarness(t);for(const files of [null,[],Array(21).fill('a.md')])assert.throws(()=>h.context.openDroppedFiles(files));
 const bad=h.file('bad.md',Buffer.from([0xff,0xfe,0x41,0x00])),huge=h.file('huge.md',Buffer.alloc(MAX_DOCUMENT+1,65));
 const result=h.context.openDroppedFiles(['relative.md','\\\\server\\share\\remote.md',h.file('text.txt'),h.file('other.yaml'),null,bad,huge]);assert.equal(result.errors.length,6);assert.equal(h.documents.size,2);assert.equal(h.context.doc.kind,'txt');assert.equal(h.original.dirty,true);
});
test('full tab capacity rejects new drop but still activates an existing tab',t=>{
 const h=mainHarness(t),a=h.file('a.md'),b=h.file('b.md');h.context.openDroppedFiles([a]);const existing=h.context.doc;while(h.documents.size<20)h.documents.set('f'+h.documents.size,{id:'f'+h.documents.size,text:'',path:null});const result=h.context.openDroppedFiles([b,a]);assert.equal(result.errors.length,1);assert.equal(h.documents.size,20);assert.equal(h.context.doc,existing);
});
function preloadHarness(){
 const events={},calls=[],timers=new Map();let api,nextTimer=0;const context={setTimeout:fn=>{const id=++nextTimer;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),window:{addEventListener:(name,fn)=>events[name]=fn},Date,Map,Promise,Error,Array,String,require:name=>{assert.equal(name,'electron');return {contextBridge:{exposeInMainWorld:(_name,value)=>api=value},ipcRenderer:{invoke:async(...args)=>{calls.push(args);return 'opened';}},webUtils:{getPathForFile:file=>file.diskPath||''}};}};
 vm.runInNewContext(preload,context);return {events,calls,timers,get api(){return api;},drop(files,trusted=true){const event={isTrusted:trusted,dataTransfer:{files},preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};events.drop(event);return event;}};
}
test('preload issues one-use tokens only for trusted Markdown file drops and never exposes paths',async()=>{
 const h=preloadHarness(),tokens=[];h.api.onDocumentDrop(token=>tokens.push(token));h.drop([{name:'a.md',diskPath:'C:\\docs\\a.md'}],false);assert.equal(tokens.length,0);
 const event=h.drop([{name:'a.md',diskPath:'C:\\docs\\a.md'},{name:'photo.png',diskPath:'C:\\docs\\photo.png'}]);assert.equal(event.stopped,true);assert.equal(tokens.length,1);assert.notEqual(tokens[0],'C:\\docs\\a.md');assert.equal(h.calls.length,0);await assert.rejects(h.api.openDropped('C:\\docs\\secret.md'));
 await h.api.openDropped(tokens[0]);assert.equal(h.calls.length,1);assert.equal(h.calls[0][0],'mddoc:open-dropped');assert.deepEqual(Array.from(h.calls[0][1]),['C:\\docs\\a.md']);await assert.rejects(h.api.openDropped(tokens[0]));
});
test('image-only and unsupported YAML drops do not open tabs; TXT uses trusted tokens',()=>{
 const h=preloadHarness(),tokens=[];h.api.onDocumentDrop(token=>tokens.push(token));for(const name of ['photo.png','data.yaml']){const e=h.drop([{name}]);assert.equal(e.stopped,undefined);assert.equal(e.prevented,true);}assert.equal(tokens.length,0);const txt=h.drop([{name:'notes.txt',diskPath:'C:\\docs\\notes.txt'}]);assert.equal(txt.stopped,true);assert.equal(tokens.length,1);
});
test('abandoned tokens are bounded and subscription can be removed',async()=>{
 const h=preloadHarness(),tokens=[],off=h.api.onDocumentDrop(token=>tokens.push(token));for(let i=0;i<21;i++)h.drop([{name:'a.md'}]);await assert.rejects(h.api.openDropped(tokens[0]));off();h.drop([{name:'b.md'}]);assert.equal(tokens.length,21);
});
function rendererHarness(flush){
 const events=[],errors=[];let callback,work;const context={operation:false,loading:false,session:{},toast:message=>errors.push(message),flush,rememberSession:()=>events.push('remember'),desktop:{onDocumentDrop:fn=>callback=fn,openDropped:async token=>{events.push('open:'+token);return {document:{id:'next'},errors:[]};}},loadDocument:async doc=>events.push('load:'+doc.id),run:fn=>{work=fn();return work;}};
 const start=renderer.indexOf(' desktop.onDocumentDrop('),end=renderer.indexOf('\n document.querySelectorAll',start);assert(start>=0&&end>start);vm.runInNewContext(renderer.slice(start,end),context);return {context,events,errors,drop:token=>callback(token),get work(){return work;}};
}
test('renderer awaits pending edits and saves session before opening dropped documents',async()=>{
 let release;const h=rendererHarness(()=>new Promise(resolve=>release=resolve));h.drop('token');assert.deepEqual(h.events,[]);release();await h.work;assert.deepEqual(h.events,['remember','open:token','load:next']);
});
test('failed flush never opens dropped files, and busy editor gives retry feedback',async()=>{
 const h=rendererHarness(async()=>{throw Error('flush failed');});h.drop('token');await assert.rejects(h.work,/flush failed/);assert.deepEqual(h.events,[]);h.context.operation=true;h.drop('again');assert.equal(h.errors.length,1);assert.deepEqual(h.events,[]);
});

test('expired and consumed tokens promptly release retained paths and timers',async()=>{
 const h=preloadHarness(),tokens=[];h.api.onDocumentDrop(token=>tokens.push(token));h.drop([{name:'a.md',diskPath:'C:\\a.md'}]);assert.equal(h.timers.size,1);[...h.timers.values()][0]();assert.equal(h.timers.size,0);await assert.rejects(h.api.openDropped(tokens[0]));h.drop([{name:'b.md',diskPath:'C:\\b.md'}]);await h.api.openDropped(tokens[1]);assert.equal(h.timers.size,0);
});

test('drop rejects aliases whose canonical extension changes kind and accepts same-kind aliases',t=>{
 const h=mainHarness(t),md=h.file('actual.md'),txt=h.file('actual.txt','literal'),bad=path.join(h.dir,'wrong.txt'),good=path.join(h.dir,'same.markdown'),goodTxt=path.join(h.dir,'same.txt');
 const aliases=new Map([[bad,md],[good,md],[goodTxt,txt]]);h.context.fs={...fs,realpathSync:file=>aliases.get(file)||fs.realpathSync(file)};
 assert.throws(()=>h.context.loadFile(bad));assert.equal(h.context.openDroppedFiles([bad]).errors.length,1);assert.equal(h.documents.size,1);
 assert.equal(h.context.openDroppedFiles([good,goodTxt]).errors.length,0);assert.equal(h.documents.size,3);assert.equal(h.context.doc.kind,'txt');assert.equal(h.context.doc.path,txt);
});

test('C H JSON trusted drops preserve exact raw text and independent tabs',async t=>{
 const h=mainHarness(t),files=['c','h','json'].map(kind=>h.file('literal.'+kind.toUpperCase(),'\ufeff# **literal**\r\n'));
 const result=h.context.openDroppedFiles(files);assert.equal(result.errors.length,0);assert.equal(h.documents.size,4);for(const kind of ['c','h','json']){const d=[...h.documents.values()].find(d=>d.kind===kind);assert(d);assert.equal(d.text,'# **literal**\r\n');assert.equal(d.bom,true);assert.equal(d.extension,'.'+kind);}
 const p=preloadHarness(),tokens=[];p.api.onDocumentDrop(token=>tokens.push(token));for(const [i,kind] of ['c','h','json'].entries()){const event=p.drop([{name:'sample.'+kind,diskPath:files[i]}]);assert.equal(event.stopped,true);await p.api.openDropped(tokens[i]);assert.deepEqual(Array.from(p.calls[i][1]),[files[i]]);await assert.rejects(p.api.openDropped(tokens[i]));}
});
