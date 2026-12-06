'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {patchLute}=require('../scripts/lute-performance-patch');
const original=fs.readFileSync(path.join(__dirname,'../node_modules/vditor/dist/js/lute/lute.min.js'));
function load(code){const context={console,setTimeout,clearTimeout,TextDecoder,TextEncoder};vm.createContext(context);vm.runInContext(code,context);return context.Lute.New();}
const before=load(original.toString('utf8')),after=load(patchLute(original));
test('Lute cleanup patch fails closed for any changed upstream bytes',()=>{assert.throws(()=>patchLute(Buffer.concat([original,Buffer.from('\n')])),/input changed/);assert.throws(()=>patchLute(Buffer.from('')),/input changed/);});
test('Lute cleanup traversal preserves canonical Markdown across rich syntax',()=>{
 const cases=['', '# 标题\n\nUnicode 中文 emoji 👩‍💻 & < >\n\n## 重名\n\n## 重名\n','Text **bold** *italic* ~~strike~~ `inline` [link](https://example.org) ![local](image.png)\n','- First\n  - Nested\n\n1. One\n2. Two\n\n- [x] Task\n- [ ] Other\n','> quote\n>\n> - nested list\n\n---\n\nA  \nB\n','| Name | Value |\n|:---|---:|\n| α | `a` and **b** |\n\n```js\nconst answer = 42;\n```\n','[ref][target]\n\n[target]: https://example.org "title"\n\nFootnote[^a]\n\n[^a]: Definition\n\n[TOC]\n','$$\nx^2 + y^2\n$$\n\n```mermaid\nflowchart LR\n A --> B\n```\n','<div>Raw <b>HTML</b></div>\n\nLine\twith\u200b spaces\n','---\ntitle: Metadata\n---\n\nParagraph\n'];
 for(const text of cases){const html=before.Md2VditorIRDOM(text);assert.equal(after.Md2VditorIRDOM(text),html);assert.equal(after.VditorIRDOM2Md(html),before.VditorIRDOM2Md(html),text);}
});
test('Lute cleanup preserves caret cleanup, adjacent blocks and long sibling sequences',()=>{
 const cases=['<p data-block="0">A<wbr>B</p><p data-block="0">C<wbr data-v-x="">D</wbr></p>','<p data-block="0">A<wbr data-v-x=""></p><p data-block="0">B<wbr data-v-y=""></p>','<wbr data-v-x=""><p data-block="0">A</p><wbr data-v-y=""><p data-block="0">B</p>',Array.from({length:200},(_,i)=>`<p data-block="0">Paragraph ${i} <strong data-marker="**">bold</strong><wbr data-v-x=""></p>`).join('')];
 for(const html of cases)assert.equal(after.VditorIRDOM2Md(html),before.VditorIRDOM2Md(html));
});

test('Lute cleanup visits grow linearly rather than rescanning every suffix',()=>{
 const marker='prototype.searchWbr=function CN(a,b){';
 function visits(code,count){assert.equal(code.split(marker).length,2);const context={console,setTimeout,clearTimeout,TextDecoder,TextEncoder,visits:0};vm.createContext(context);vm.runInContext(code.replace(marker,marker+'globalThis.visits++;'),context);const engine=context.Lute.New();const html=Array.from({length:count},(_,i)=>`<p data-block="0">P${i}</p>`).join('');const text=engine.VditorIRDOM2Md(html);return {visits:context.visits,text};}
 const patched=patchLute(original),a=visits(patched,60),b=visits(patched,120),old=visits(original.toString('utf8'),120);
 assert.equal(b.text,old.text);assert(b.visits<=a.visits*2.1,`${a.visits} → ${b.visits}`);assert(old.visits>b.visits*20,`${old.visits} vs ${b.visits}`);
});
