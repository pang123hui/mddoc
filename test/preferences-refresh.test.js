'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const main=fs.readFileSync(require.resolve('../src/main'),'utf8'),renderer=fs.readFileSync(require.resolve('../src/ui/renderer'),'utf8');
test('read-only refresh uses guarded registration, checks external files and returns preferences only',()=>{
 const events=[],prefs={theme:'light',recent:['fixture.txt']};let handler;
 const source=main.split('\n').find(line=>line.includes("register('refresh-preferences'"));assert(source);
 vm.runInNewContext(source,{register:(name,fn)=>{assert.equal(name,'refresh-preferences');handler=fn;},monitor:{checkAll:()=>events.push('check')},prefs,storePrefs:()=>{throw Error('Unexpected write');},safeDoc:()=>{throw Error('Unexpected document payload');}});
 assert.equal(handler(),prefs);assert.deepEqual(events,['check']);for(const key of ['document','text','dataDir'])assert.equal(Object.hasOwn(prefs,key),false);
 const preload=fs.readFileSync(require.resolve('../src/preload'),'utf8');assert.match(preload,/refreshPreferences:invoke\('refresh-preferences'\)/);
});
test('preferences refresh shares the main sender, frame and URL rejection guard',async()=>{
 let handler;const frame={url:'mddoc://app/index.html'},webContents={mainFrame:frame};const win={webContents};
 const context={win,ipcMain:{handle:(_name,fn)=>handler=fn}};vm.createContext(context);
 vm.runInContext(main.split('\n').find(line=>line.startsWith('function register(')),context);context.register('refresh-preferences',()=>true);
 assert.equal(await handler({sender:webContents,senderFrame:frame}),true);
 for(const event of [{sender:{},senderFrame:frame},{sender:webContents,senderFrame:{...frame}}])await assert.rejects(handler(event),/Unauthorized/);
 frame.url='https://example.invalid/';await assert.rejects(handler({sender:webContents,senderFrame:frame}),/Unauthorized/);
});
test('saved document refreshes metadata without bootstrap or altering committed state',async()=>{
 const {extractFunction}=require('./helpers/extract-fn');
 const history=require('../src/ui/document-history'),events=[],nodes=new Map(),state={id:'a',kind:'txt',text:'a\r\nb\r\n',dirty:false,tabs:[{id:'a'}],name:'saved.txt',path:'saved.txt',eol:'CRLF'};
 const context={documentState:{id:'a'},session:{history:history.create('a\nb\n')},externalNotices:new Map(),externalPending:new Map(),externalRetained:new Map(),tabs:[],sourceMode:true,lineStatus:{remember:()=>{}},isRaw:()=>true,editor:{setImageBase:()=>{}},updateMode:()=>{},flush:async()=>events.push('flush'),desktop:{bootstrap:()=>{throw Error('Full document refresh');},refreshPreferences:async()=>{events.push('refresh');return {recent:['saved.txt']};}},renderRecent:()=>events.push('recent'),renderTabs:()=>events.push('tabs'),$:key=>{if(!nodes.has(key))nodes.set(key,{});return nodes.get(key);}};
 vm.createContext(context);vm.runInContext(extractFunction(renderer,'acceptSavedDocument'),context);
 await context.acceptSavedDocument(state);assert.deepEqual(events,['flush','refresh','recent','tabs']);assert.equal(context.documentState.text,state.text);assert.equal(context.cleanText,'a\nb\n');assert.equal(context.session.history.canUndo,false);assert.deepEqual(context.preferences.recent,['saved.txt']);
 events.length=0;await context.acceptSavedDocument({...state,id:'other'});assert.deepEqual(events,[]);
});
