"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
const {documentKind,detectEolPolicy,textCapabilities,encodeTextDocument}=require('../src/document-kind');
const {decodeDocument}=require('../src/file-utils');
const {parseRecovery}=require('../src/recovery');
const waitFor=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,30));}assert.fail('external candidate timeout');};
test('normal Save and same-path Save As reject canonical retarget before modifying either file',async t=>{
 const h=fixture(t),file=h.file('original.txt','original'),other=h.file('elsewhere.txt','other');h.loadFile(file);h.aliases.set(file,other);
 await assert.rejects(h.api.save(),/实际路径/);h.saveResults.push({filePath:file,canceled:false});await assert.rejects(h.api.save(true),/实际路径/);assert.equal(fs.readFileSync(file,'utf8'),'original');assert.equal(fs.readFileSync(other,'utf8'),'other');
});
test('close before debounce detects missing clean file and Cancel preserves the only in-app copy',async t=>{
 const h=fixture(t),file=h.file('close.txt','keep me');h.loadFile(file);const id=h.api.doc.id;fs.unlinkSync(file);h.messages.push(2);const result=await h.call('close-document',id);assert.equal(result.canceled,true);assert.equal(h.api.documents.get(id).text,'keep me');assert.equal(h.api.doc.preserveMissing,true);assert.equal(h.api.doc.dirty,false);
});
test('missing clean file is recoverable; Cancel never recreates, and explicit recreation rechecks reappearance',async t=>{
 const h=fixture(t),file=h.file('missing.txt','only copy');h.loadFile(file);fs.unlinkSync(file);h.api.monitor.request(h.api.doc.id);await waitFor(()=>h.api.doc.preserveMissing);h.api.writeRecovery();const recovery=JSON.parse(fs.readFileSync(path.join(h.dir,'recovery.json')));assert.equal(recovery.documents[0].text,'only copy');assert.equal(h.api.doc.dirty,false);
 assert.equal(await h.api.save(),null);assert.equal(fs.existsSync(file),false);
 h.messages.push(()=>{fs.writeFileSync(file,'reappeared');return {response:2};},0);assert.equal(await h.api.save(),null);assert.equal(fs.readFileSync(file,'utf8'),'reappeared');assert.equal(h.api.doc.preserveMissing,true);
 fs.unlinkSync(file);h.messages.push(2);await h.api.save();assert.equal(fs.readFileSync(file,'utf8'),'only copy');assert.equal(h.api.doc.preserveMissing,false);
});

test('verified identical restoration clears missing-only recovery without marking content dirty',async t=>{
 const h=fixture(t),file=h.file('restored.txt','exact\r\n');h.loadFile(file);const d=h.api.doc;fs.unlinkSync(file);h.api.monitor.request(d.id);await waitFor(()=>d.preserveMissing);h.api.writeRecovery();assert.equal(fs.existsSync(path.join(h.dir,'recovery.json')),true);
 fs.writeFileSync(file,'exact\r\n');h.api.monitor.request(d.id);await waitFor(()=>d.preserveMissing===false);assert.equal(d.dirty,false);assert.equal(d.text,'exact\r\n');h.api.writeRecovery();assert.equal(fs.existsSync(path.join(h.dir,'recovery.json')),false);
});
test('external reload reserves without mutation, rejects delayed changes, aborts safely and commits idempotently',async t=>{
 const h=fixture(t),file=h.file('external.txt','old');h.loadFile(file);const d=h.api.doc;fs.writeFileSync(file,'new\r\n');h.api.monitor.request(d.id);await waitFor(()=>h.api.monitor.candidate(d.id)?.text==='new\r\n');const candidate=h.api.monitor.candidate(d.id);
 const prepared=await h.call('external-prepare',d.id,0,candidate.version,false);assert.ok(prepared.token);assert.equal(d.text,'old');assert.equal(prepared.document.generation,1);await assert.rejects(h.call('change',d.id,'late',true,0),/版本/);assert.equal((await h.call('external-finish',d.id,prepared.token,false)).canceled,true);assert.equal(d.text,'old');
 const retry=await h.call('external-prepare',d.id,0,candidate.version,false);const applied=await h.call('external-finish',d.id,retry.token,true);assert.equal(applied.text,'new\r\n');assert.equal(d.generation,1);assert.equal(d.eolPolicy,'crlf');assert.equal((await h.call('external-finish',d.id,retry.token,true)).generation,1);await assert.rejects(h.call('change',d.id,'late',true,0),/版本/);
});
test('dirty reload confirmation tied to observed disk version never installs newer unconfirmed bytes',async t=>{
 const h=fixture(t),file=h.file('dirty.txt','old');h.loadFile(file);const d=h.api.doc;await h.call('change',d.id,'local',true);fs.writeFileSync(file,'outside');h.api.monitor.request(d.id);await waitFor(()=>h.api.monitor.candidate(d.id)?.text==='outside');const c=h.api.monitor.candidate(d.id);
 assert.equal((await h.call('external-prepare',d.id,0,c.version,false)).dirty,true);h.messages.push(()=>{fs.writeFileSync(file,'newer outside');return {response:1};});assert.equal((await h.call('external-prepare',d.id,0,c.version,true)).stale,true);assert.equal(d.text,'local');assert.equal(d.diskHash,require('../src/file-utils').hash('old'));
});
test('TXT codec preserves exact clean UTF-8 bytes including BOM and every line-ending/trailing-newline shape',()=>{
 for(const raw of ['', 'plain\t文字', '\n', 'a\nb', 'a\nb\n', '\r\n', 'a\r\nb', 'a\r\nb\r\n', 'a\rb', 'a\rb\r', 'a\r\nb\nc\r'])for(const bom of [false,true]){
  const bytes=Buffer.from((bom?'\ufeff':'')+raw),decoded=decodeDocument(bytes),doc={...decoded,...textCapabilities(decoded.text,'txt'),dirty:false};
  assert.deepEqual(encodeTextDocument(doc),bytes);
  assert.equal(doc.readOnly,['cr','mixed'].includes(detectEolPolicy(raw)));
 }
 assert.equal(documentKind('a.TXT'),'txt');for(const name of ['x.yaml','x.cpp','x.exe','x'])assert.throws(()=>documentKind(name));
});
test('edited TXT restores homogeneous EOL once and read-only never projects exact bytes',()=>{
 for(const policy of ['lf','crlf','none']){
  const doc={text:'a\nb\n',bom:true,dirty:true,...textCapabilities('a\nb\n','txt',policy)};
  assert.equal(encodeTextDocument(doc).toString(), '\ufeff'+(policy==='crlf'?'a\r\nb\r\n':'a\nb\n'));
 }
 const raw='a\r\nb\nc\r';assert.equal(encodeTextDocument({text:raw,dirty:true,...textCapabilities(raw,'txt')}).toString(),raw);
});
function fixture(t,{maxSession}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mddoc-txt-main-')),handlers=new Map(),aliases=new Map(),saveResults=[],messages=[],dialogs=[];
 const electron={app:{isPackaged:false,setPath(){},setAppUserModelId(){},requestSingleInstanceLock:()=>true,whenReady:()=>({then(){}}),on(){},getVersion:()=> 'test'},protocol:{registerSchemesAsPrivileged(){}},Menu:{getApplicationMenu:()=>null},ipcMain:{handle:(n,f)=>handlers.set(n,f)},dialog:{showSaveDialog:async(w,o)=>{dialogs.push(o);return saveResults.shift()||{canceled:true};},showMessageBox:async()=>{const next=messages.shift()??0;return typeof next==='function'?next():{response:next};}}};
 const req=createRequire(require.resolve('../src/main.js'));
 const c={require:n=>n==='electron'?electron:n==='node:fs'?{...fs,realpathSync:file=>aliases.get(file)||fs.realpathSync(file)}:req(n),__dirname:path.dirname(require.resolve('../src/main.js')),process:{env:{MDDOC_TEST_DATA:dir},execPath:process.execPath,argv:[],cwd:()=>dir},Buffer,TextDecoder,console,setTimeout,clearTimeout,URL,Response};
 const source=fs.readFileSync(require.resolve('../src/main.js'),'utf8');vm.createContext(c);vm.runInContext((maxSession?source.replace('MAX_SESSION=48*1024*1024','MAX_SESSION='+maxSession):source)+`\nwin={isDestroyed:()=>false,setTitle(){},webContents:{send(){},mainFrame:{url:'mddoc://app/index.html'}}};registerIPC();globalThis.api={loadFile,save,safeDoc,writeRecovery,monitor,get doc(){return doc;},get documents(){return documents;},dispose(){monitor.dispose();clearTimeout(recoveryTimer);},event:{sender:win.webContents,senderFrame:win.webContents.mainFrame}};`,c);
 t.after(()=>{c.api.dispose();fs.rmSync(dir,{recursive:true,force:true});});
 return {...c.api,api:c.api,dir,aliases,saveResults,messages,dialogs,file(name,bytes){const f=path.join(dir,name);fs.writeFileSync(f,bytes);return f;},call:(name,...args)=>{if(name==='change'&&args.length===3)args.push(c.api.documents.get(args[0])?.generation||0);return handlers.get('mddoc:'+name)(c.api.event,...args);}};
}
test('main owns TXT capability and rejects mutation even with forged clean flag; raw recovery survives flush and save-as',async t=>{
 const h=fixture(t),raw='a\r\nb\nc\r',f=h.file('mixed.txt','\ufeff'+raw),d=h.api.loadFile(f);
 assert.equal(d.kind,'txt');assert.equal(d.readOnly,true);assert.equal(d.eolPolicy,'mixed');
 for(const dirty of [true,false])await assert.rejects(h.call('change',d.id,'changed',dirty),/只读/);
 await assert.rejects(h.call('change',d.id,raw,true),/只读/);assert.equal(await h.call('change',d.id,raw,false),true);
 await h.api.save();assert.equal(fs.readFileSync(f,'utf8'),'\ufeff'+raw);
 for(const [name,args] of [['export',['html',{},d.id]],['copy-document',[d.id]],['choose-images',[d.id]],['import-images',[[],d.id]]])await assert.rejects(h.call(name,...args),/TXT/);
 h.api.doc.path=null;h.api.doc.dirty=true;assert.equal(await h.call('change',d.id,raw,true),true);await assert.rejects(h.call('change',d.id,raw,false),/只读/);
 h.api.writeRecovery();const recovery=parseRecovery(fs.readFileSync(path.join(h.dir,'recovery.json'),'utf8'));assert.equal(recovery.documents[0].text,raw);assert.equal(recovery.documents[0].readOnly,true);
 h.saveResults.push({filePath:path.join(h.dir,'raw.md')});const saved=await h.api.save(true);assert.equal(saved.path,path.join(h.dir,'raw.md.txt'));assert.equal(fs.readFileSync(saved.path,'utf8'),'\ufeff'+raw);assert.equal(saved.dirty,false);
});
test('CRLF edit/save/repeat-save and original baseline remain exact; suffix, cancellation, external conflict, occupied tab enforced',async t=>{
 const h=fixture(t),f=h.file('editable.txt','\ufeffA\r\n'),d=h.api.loadFile(f);
 await assert.rejects(h.call('change',d.id,'B\rC',true),/LF/);await h.call('change',d.id,'B\n\tC\n',true);await h.api.save();
 assert.equal(fs.readFileSync(f,'utf8'),'\ufeffB\r\n\tC\r\n');assert.equal(h.api.doc.original,'B\r\n\tC\r\n');await h.api.save();assert.equal(fs.readFileSync(f,'utf8'),'\ufeffB\r\n\tC\r\n');
 assert.equal(await h.api.save(true),null);assert.equal(h.api.doc.path,f);assert.deepEqual(Array.from(h.dialogs.at(-1).filters[0].extensions),['txt']);
 fs.writeFileSync(f,'external');assert.equal(await h.api.save(),null);assert.equal(fs.readFileSync(f,'utf8'),'external');h.messages.push(2);await h.api.save();assert.equal(fs.readFileSync(f+'.bak','utf8'),'external');
 const other=h.file('other.txt','other');h.api.loadFile(other);h.api.loadFile(f);h.saveResults.push({filePath:other});await assert.rejects(h.api.save(true));assert.equal(fs.readFileSync(other,'utf8'),'other');
 h.saveResults.push({filePath:path.join(h.dir,'name')});const saved=await h.api.save(true);assert.equal(saved.path,path.join(h.dir,'name.txt'));assert.equal(fs.readFileSync(saved.path,'utf8'),'\ufeffB\r\n\tC\r\n');
 assert.throws(()=>h.api.loadFile(h.file('bad.yaml','{}')),/UTF-8/);
});
test('new recovery format validates the whole snapshot, refuses fake editable capability, and legacy TXT stays raw read-only',()=>{
 const valid={path:null,text:'a\nb\n',kind:'txt',extension:'.txt',eolPolicy:'crlf',readOnly:false,bom:true,eol:'\r\n'};
 assert.equal(parseRecovery(JSON.stringify({version:3,documents:[valid]})).documents[0].eolPolicy,'crlf');
 for(const patch of [{kind:'json'},{extension:'.md'},{eolPolicy:'bogus'},{readOnly:0},{bom:1},{eol:'\r'},{text:'a\rb'},{text:'a\r\nb\n'},{eolPolicy:'mixed'},{path:'old.md'},{path:7}])assert.throws(()=>parseRecovery(JSON.stringify({version:3,documents:[valid,{...valid,...patch}]})));
 const legacy=parseRecovery(JSON.stringify({version:2,documents:[{path:'old.TXT',text:'raw\r\nline\n',bom:true,eol:'\r\n'}]})).documents[0];assert.equal(legacy.readOnly,true);assert.equal(legacy.kind,'txt');assert.equal(legacy.text,'raw\r\nline\n');
 assert.throws(()=>parseRecovery(JSON.stringify({version:5,documents:[valid]})));
});

test('TXT save retains an inserted leading U+FEFF as data and refuses oversized encoded CRLF before writing',async t=>{
 const h=fixture(t),f=h.file('bom-data.txt','plain'),d=h.api.loadFile(f);
 for(const invalid of ['nul\0', '\ud800', '\udc00', '\ud800x'])await assert.rejects(h.call('change',d.id,invalid,true),/NUL|Unicode/);assert.equal(h.api.doc.text,'plain');await h.call('change',d.id,'\ufeffinserted\n',true);await h.api.save();assert.equal(h.api.doc.text,'\ufeffinserted\n');assert.equal(h.api.doc.eolPolicy,'lf');assert.equal(h.api.safeDoc().eol,'LF');await h.api.save();assert.equal(fs.readFileSync(f,'utf8'),'\ufeffinserted\n');
 const crlf=h.file('size.txt','a\r\n'),next=h.api.loadFile(crlf);await h.call('change',next.id,'\n'.repeat(6*1024*1024+1),true);await assert.rejects(h.api.save(),/12 MB/);assert.equal(fs.readFileSync(crlf,'utf8'),'a\r\n');assert.equal(h.api.doc.dirty,true);
});

test('Save As rejects a canonical target whose extension changes document kind before writing',async t=>{
 const h=fixture(t),file=h.file('source.txt','raw'),other=h.file('target.md','# unchanged'),alias=h.file('alias.txt','alias placeholder');h.api.loadFile(file);h.aliases.set(alias,other);h.saveResults.push({filePath:alias});await assert.rejects(h.api.save(true));assert.equal(fs.readFileSync(other,'utf8'),'# unchanged');assert.equal(h.api.doc.path,file);assert.equal(fs.readFileSync(alias,'utf8'),'alias placeholder');
});

test('TXT CRLF save rejects post-encoding session overflow before disk or document mutation',async t=>{
 const h=fixture(t,{maxSession:15}),a=h.file('a.txt','\ufeffa\r\n'),b=h.file('b.txt','1234567890');h.api.loadFile(a);h.api.loadFile(b);const current=h.api.loadFile(a);await h.call('change',current.id,'a\nb\n',true);
 const before={...h.api.doc},disk=fs.readFileSync(a);await assert.rejects(h.api.save(),/48 MB/);assert.deepEqual({...h.api.doc},before);assert.deepEqual(fs.readFileSync(a),disk);assert.equal(fs.existsSync(a+'.bak'),false);
 // 4 LF bytes + 9 bytes fits the 15-byte session; CRLF expands to 6 + 9.
 // BOM bytes are not part of the in-memory document total, so this exact limit succeeds.
 const other=[...h.api.documents.values()].find(d=>d.path===b);other.text='123456789';await h.api.save();assert.deepEqual(fs.readFileSync(a),Buffer.from('\ufeffa\r\nb\r\n'));
});

for(const kind of ['c','h','json']){
 test(kind+' codec preserves BOM, whitespace and all EOL shapes without syntax interpretation',()=>{
  for(const text of ['', '# x\n**literal**\t中文', 'a\r\nb\r\n', 'a\nb', 'a\rb', 'a\r\nb\nc\r', '{"broken":', '\ufeffbody'])for(const bom of [false,true]){
   const bytes=Buffer.from((bom?'\ufeff':'')+text),decoded=decodeDocument(bytes),caps=textCapabilities(decoded.text,kind);
   assert.equal(caps.extension,'.'+kind);assert.equal(caps.readOnly,['cr','mixed'].includes(detectEolPolicy(text)));assert.deepEqual(encodeTextDocument({...decoded,...caps,dirty:false}),bytes);
  }
  assert.equal(documentKind('file.'+kind.toUpperCase()),kind);
 });
 test(kind+' main save/restore uses exact codec and typed suffix, not Markdown',async t=>{
  const h=fixture(t),file=h.file('original.'+kind,'\ufeff# Literal\r\n'),d=h.loadFile(file);
  assert.equal(d.kind,kind);assert.equal(d.extension,'.'+kind);assert.equal(d.eol,'CRLF');await h.api.save();assert.equal(fs.readFileSync(file,'utf8'),'\ufeff# Literal\r\n');
  const edited=kind==='json'?'{"incomplete":\n':'#include <x.h>\n#define X 1\n';await h.call('change',d.id,edited,true);await h.api.save();assert.equal(fs.readFileSync(file,'utf8'),'\ufeff'+edited.replace(/\n/g,'\r\n'));assert.equal(fs.readFileSync(file+'.bak','utf8'),'\ufeff# Literal\r\n');
  h.saveResults.push({filePath:path.join(h.dir,'copy.md')});const saved=await h.api.save(true);assert.equal(saved.path,path.join(h.dir,'copy.md.'+kind));assert.equal(saved.kind,kind);assert.deepEqual(Array.from(h.dialogs.at(-1).filters[0].extensions),[kind]);
  await h.call('change',d.id,edited+'last',true);h.api.writeRecovery();const snapshot=JSON.parse(fs.readFileSync(path.join(h.dir,'recovery.json'),'utf8'));assert.equal(snapshot.version,4);const recovered=parseRecovery(JSON.stringify(snapshot)).documents[0];assert.equal(recovered.kind,kind);assert.equal(recovered.extension,'.'+kind);assert.equal(recovered.text,edited+'last');
  for(const [name,args] of [['export',['html',{},d.id]],['copy-document',[d.id]],['choose-images',[d.id]],['import-images',[[],d.id]]])await assert.rejects(h.call(name,...args),/不支持/);
 });
 test(kind+' mixed newline stays immutable even through forged IPC and Save As',async t=>{
  const h=fixture(t),raw='\ufeffa\r\nb\nc\r',file=h.file('mixed.'+kind,raw),d=h.loadFile(file);assert.equal(d.readOnly,true);
  for(const dirty of [false,true])await assert.rejects(h.call('change',d.id,'forged',dirty),/只读/);await h.api.save();assert.equal(fs.readFileSync(file,'utf8'),raw);
  h.saveResults.push({filePath:path.join(h.dir,'readonly')});const saved=await h.api.save(true);assert.equal(saved.path,path.join(h.dir,'readonly.'+kind));assert.equal(saved.readOnly,true);assert.equal(fs.readFileSync(saved.path,'utf8'),raw);
 });
 test(kind+' v4 recovery refuses forged format, path, scalar or writable EOL metadata',()=>{
  const valid={path:'a.'+kind,text:'a\nb',kind,extension:'.'+kind,eolPolicy:'crlf',readOnly:false,bom:false,eol:'\r\n'};
  assert.equal(parseRecovery(JSON.stringify({version:4,documents:[valid]})).documents[0].kind,kind);
  for(const patch of [{extension:'.txt'},{path:'a.md'},{kind:'exe'},{text:'a\rb'},{text:'a\r\nb\n'},{text:'x\ud800'},{text:'x\0'},{eolPolicy:'mixed'}])assert.throws(()=>parseRecovery(JSON.stringify({version:4,documents:[valid,{...valid,...patch}]})));
  assert.throws(()=>parseRecovery(JSON.stringify({version:3,documents:[valid]})));
  const legacy=parseRecovery(JSON.stringify({version:2,documents:[{path:'a.'+kind,text:'exact\r\nraw\n'}]})).documents[0];assert.equal(legacy.kind,kind);assert.equal(legacy.readOnly,true);
 });
 test(kind+' external reload carries new raw capability and refuses delayed edits',async t=>{
  const h=fixture(t),file=h.file('external.'+kind,'old'),d=h.loadFile(file);fs.writeFileSync(file,'mixed\r\nline\n');h.api.monitor.request(d.id);await waitFor(()=>h.api.monitor.candidate(d.id)?.text==='mixed\r\nline\n');const candidate=h.api.monitor.candidate(d.id);assert.equal(candidate.kind,kind);assert.equal(candidate.readOnly,true);
  const prepared=await h.call('external-prepare',d.id,0,candidate.version,false);assert.equal(prepared.document.kind,kind);assert.equal(prepared.document.readOnly,true);await h.call('external-finish',d.id,prepared.token,true);await assert.rejects(h.call('change',d.id,'late',true,0),/版本/);await assert.rejects(h.call('change',d.id,'late',true,1),/只读/);assert.equal(h.api.doc.text,'mixed\r\nline\n');
 });
}
