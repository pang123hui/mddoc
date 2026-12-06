'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('window close during reload reservation cannot strand closeRequested; retry after acknowledgement works',()=>{
 const source=fs.readFileSync(require.resolve('../src/main.js'),'utf8');
 const line=source.split('\n').find(line=>line.includes("win.on('close',"));assert.ok(line);
 let closeHandler,prevented=0,sends=0;const reservations=new Map([['document',{token:'pending'}]]);
 const context={closing:false,busy:false,closeRequested:false,reservations,win:{on(name,handler){assert.equal(name,'close');closeHandler=handler;},webContents:{send(channel,command){assert.equal(channel,'mddoc:command');assert.equal(command,'close-flush');sends++;}}}};
 vm.runInNewContext(line,context);const event={preventDefault(){prevented++;}};
 closeHandler(event);assert.equal(prevented,1);assert.equal(context.closeRequested,false);assert.equal(sends,0);
 reservations.clear();closeHandler(event);assert.equal(context.closeRequested,true);assert.equal(sends,1);
 context.closeRequested=false;context.busy=true;closeHandler(event);assert.equal(context.closeRequested,false);assert.equal(sends,1);
 context.busy=false;context.closing=true;closeHandler(event);assert.equal(prevented,3);assert.equal(sends,1);
});
