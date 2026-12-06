'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {documentWriteError}=require('../src/save-error');
test('document write failures preserve cause and give actionable Chinese guidance without claiming disk rollback',()=>{
 for(const [code,reason] of [['EPERM','占用'],['EACCES','权限'],['EBUSY','占用'],['ENOSPC','空间不足'],['ENOENT','文件夹'],['EIO','写入目标']]){
 const original=Object.assign(new Error('private path'),{code}),e=documentWriteError(original);assert.equal(e.cause,original);assert.equal(e.code,code);assert.match(e.message,new RegExp(reason));assert.match(e.message,/编辑内容仍保留.*另存为/);assert.doesNotMatch(e.message,/private path|原文件未修改|未写入/);
 }
});
test('unknown errors do not leak untrusted codes or raw error text',()=>{
 for(const cause of [null,undefined,new Error('private text'),{code:'<img src=x>'}]){const e=documentWriteError(cause);assert.equal(e.code,'UNKNOWN');assert.match(e.message,/保存未完成/);assert.doesNotMatch(e.message,/private text|<img/);}
});
