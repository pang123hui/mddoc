'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {blockInsertion,changeRange}=require('../src/ui/editor-tools');
const diagram='```mermaid\nflowchart LR\n    A[开始] --> B[结束]\n```';
function check(text,start,end,expected){const p=blockInsertion(text,start,end,diagram);assert.equal(p.text,expected);assert.equal(p.start,p.end);assert(p.start>=0&&p.start<=p.text.length);const d=changeRange(text,p.text);assert.equal(d.start,d.end);return p;}
test('standalone insertion preserves formatted headings and all selections',()=>{
 const text='# 中文 **标题**\n\n保留正文。\n',expected='# 中文 **标题**\n\n'+diagram+'\n\n保留正文。\n';
 for(const [start,end] of [[0,0],[5,5],[11,11],[2,9],[0,12]])check(text,start,end,expected);
});
test('Setext headings, fenced code, tables and nested blocks remain whole',()=>{
 const blocks=['中文标题\n=====','```js\n# not a heading\nconst a=1;\n```','~~~~js\nconst b=2;\n~~~~\t','| A | B |\n|---|---|\n| stable | text |','> ## Quoted heading\n> preserve text','- first\n- second'];
 for(const block of blocks){const text=block+'\n\nTail\n';check(text,Math.min(4,block.length),Math.min(4,block.length),block+'\n\n'+diagram+'\n\nTail\n');}
});
test('empty lines, empty documents and EOF gain sufficient fence boundaries',()=>{
 check('',0,0,diagram+'\n\n');check('# EOF',3,3,'# EOF\n\n'+diagram+'\n\n');check('\nTail\n',0,0,diagram+'\n\nTail\n');check('# H\n\nTail\n',4,4,'# H\n\n'+diagram+'\n\nTail\n');
});
test('cross-block selection is preserved and insertion follows its final block',()=>{
 const text='# Heading\n\nParagraph **kept**.\n\n## Following\n';check(text,2,text.indexOf('kept')+2,'# Heading\n\nParagraph **kept**.\n\n'+diagram+'\n\n## Following\n');
});

test('unterminated fences are kept unchanged with the diagram inserted before them',()=>{
 for(const fence of ['```js\nconst x=1;','~~~~js\n# literal heading','```'])for(const tail of ['','\n','\n\n']){const text='# Before\n\n'+fence+tail;check(text,text.length,text.length,'# Before\n\n'+diagram+'\n\n'+fence+tail);}
});
test('large interior blank-line runs do not require suffix regex backtracking',()=>{
 const text='Start\n'+'\n'.repeat(100000)+'# End';const plan=blockInsertion(text,text.length,text.length,diagram);assert.equal(plan.text,text+'\n\n'+diagram+'\n\n');
});
