'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const tables=require('../src/ui/table-layout');
test('table weights account for headers and body, favoring long content over short types',()=>{
 const result=tables.widths([['信号名','数据类型','值定义','中文描述'],['VehicleOperatingMode_enum','boolean','0：关闭；1：附件；2：运行','车辆状态（电源模式），说明应完整显示。']]);
 assert(Math.abs(result.reduce((a,b)=>a+b,0)-100)<1e-9);assert(result[1]<result[0]);assert(result[1]<result[2]);assert(result[1]<result[3]);assert(result[3]>30);
});
test('table scoring bounds extreme values and samples long tables including final row',()=>{
 assert.equal(tables.textWidth('X'.repeat(100000)),48);assert.equal(tables.samples(100000).length,32);assert.equal(tables.samples(100000).at(-1),99999);
 const result=tables.widths([['A','B','C','D'],['short','boolean','X'.repeat(100000),'A long description']]);assert(Math.max(...result)/Math.min(...result)<=48/7);assert(result[1]>8);
});
test('table scoring is position agnostic and responds to long headers',()=>{
 const a=tables.widths([['Very long header that deserves more space','B'],['1','2']]);assert(a[0]>a[1]);
 const b=tables.widths([['B','Very long header that deserves more space'],['2','1']]);assert.equal(a[0],b[1]);assert.deepEqual(tables.widths([]),[]);
});


test('short tables have a compact font-relative width while long content grows',()=>{
 const short=tables.profile([['文档','条目数','被阻塞'],['FRS_HORN.md','24','2']]);
 const long=tables.profile([['信号','类型','说明'],['LongIdentifier','bool','长说明'.repeat(100)]]);
 assert(short.widthEm>10&&short.widthEm<30);assert(long.widthEm>short.widthEm*2);
 assert.deepEqual(short.widths,tables.widths([['文档','条目数','被阻塞'],['FRS_HORN.md','24','2']]));
 assert.deepEqual(tables.profile([]),{widths:[],widthEm:0});
 const extreme=tables.profile([Array(64).fill('X'.repeat(10000))]);
 assert.equal(extreme.widths.length,64);assert(Number.isFinite(extreme.widthEm));assert(extreme.widthEm<=64*(48*.6+2)+.1);
});
test('preferred-width scoring remains bounded and includes late sampled rows',()=>{
 let reads=0;const rows=new Proxy({length:100000},{get(target,key){if(key==='length')return target.length;reads++;return Number(key)===99999?['长'.repeat(100),'0']:['A','1'];}});
 const result=tables.profile(rows);assert(reads<=tables.MAX_ROWS*3);assert(result.widthEm>tables.profile([['A','1']]).widthEm);assert.equal(result.widths.length,2);
});

test('a long cell keeps a finite content width instead of filling any viewport',()=>{
 const rows=[['字段','说明'],['状态','A moderate explanation with enough characters to cross the previous full-width threshold.']];
 const result=tables.profile(rows);assert(result.widthEm>30&&result.widthEm<45);assert.equal(result.fluid,undefined);
 const larger=tables.profile([['字段','说明'],['状态','x'.repeat(10000)]]);assert.equal(larger.widthEm,result.widthEm);
});
