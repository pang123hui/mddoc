'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {patchLute}=require('./lute-performance-patch');
const {createBlockSerializer}=require('./incremental-serialization-prototype');
const c={console,setTimeout,clearTimeout,TextDecoder,TextEncoder};vm.createContext(c);vm.runInContext(patchLute(fs.readFileSync(path.join(__dirname,'../node_modules/vditor/dist/js/lute/lute.min.js'))),c);const lute=c.Lute.New();
// Harness only: split canonical Lute-generated tags without normalizing bytes.
// Never used on arbitrary HTML or as a browser production parser.
function splitGenerated(html){const out=[];let depth=0,start=0;const tags=/<(?:!--[\s\S]*?--|\/?[A-Za-z][^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*)>/g;let m;while((m=tags.exec(html))){const t=m[0];if(t.startsWith('<!--'))continue;if(/^<\//.test(t))depth--;else if(!/^<(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)\b/i.test(t)&&!t.endsWith('/>'))depth++;if(depth===0){out.push(html.slice(start,tags.lastIndex));start=tags.lastIndex;}}if(start<html.length)out.push(html.slice(start));assert.equal(depth,0);assert.equal(out.join(''),html);return out;}
const cases={
 basic:'# Heading\n\n中文 **粗体** and *emphasis* with `inline` and [link](https://example.test) ![a](x.png)\n\nend',
 lists:'- one\n  - nested\n- two\n\n1. first\n2. second\n\n- [x] checked\n- [ ] todo',
 loose:'- first\n\n  second paragraph\n\n- other\n\nend',
 quote:'> one\n>\n> - nested\n> - list\n\nend',
 table:'| A | B |\n|:--|--:|\n| **中文** | `x` |\n\nend',
 fences:'```js\nconst x = "<a>";\n\nconsole.log(x);\n```\n\n~~~text\ncode\n~~~',
 footnotes:'a[^z] and b[^a]\n\n[^a]: last\n\n[^z]: first\n\n    continuation',
 references:'[中文][id]\n\n[id]: https://example.test "title"',
 math:'inline $x^2$\n\n$$\nx^2 + y^2\n$$',
 html:'<div>raw <b>HTML</b></div>\n\ntext <i>inline HTML</i>',
 toc:'[toc]\n\n# One\n\n## Two',
 breaks:'line  \nbreak\n\n---\n\nend',
 empty:'',
};
function run(){const results=[];for(const [name,md] of Object.entries(cases)){const html=lute.Md2VditorIRDOM(md),blocks=splitGenerated(html),p=createBlockSerializer(h=>lute.VditorIRDOM2Md(h));let result=p.evaluate(html,blocks);assert.equal(result.output,lute.VditorIRDOM2Md(html),name);const warm=p.evaluate(html,blocks);assert.equal(warm.output,result.output);results.push({name,blocks:blocks.length,equalCandidate:result.candidate===result.output,...warm.stats});}
const matrix=[];for(const [an,am]of Object.entries(cases))for(const [bn,bm]of Object.entries(cases)){const h=lute.Md2VditorIRDOM(am+'\n\n'+bm),r=createBlockSerializer(x=>lute.VditorIRDOM2Md(x)).evaluate(h,splitGenerated(h));assert.equal(r.output,lute.VditorIRDOM2Md(h));if(r.candidate!==null&&r.candidate!==r.output)matrix.push({a:an,b:bn,candidate:r.candidate,full:r.output});}
const raw=['<p></p><p>b</p>','<pre><code>a</code></pre><pre><code>b</code></pre>','<p>a<wbr>b</p><p>b</p>','<p>a</p>tail','<p> </p><p>b</p>','<p>a</p><p><br></p><p>b</p>'];const counterexamples=raw.map(html=>{const blocks=splitGenerated(html),naive=blocks.map(x=>lute.VditorIRDOM2Md(x)).join('\n'),full=lute.VditorIRDOM2Md(html),r=createBlockSerializer(x=>lute.VditorIRDOM2Md(x)).evaluate(html,blocks);assert.equal(r.output,full);return {html,naive,full,naiveEqual:naive===full,fallback:r.stats.fallback};});
const foreign=createBlockSerializer(x=>lute.VditorIRDOM2Md(x)).evaluate('<p>foreign</p>',['<p>editor</p>']);assert.equal(foreign.stats.fallback,'input-not-exact-dom-snapshot');
const report={method:'Node semantic checks only; mandatory full oracle; not production speedup',cases:results,matrixPairs:Object.keys(cases).length**2,matrixFailures:matrix,counterexamples};const out=path.join(__dirname,'../test-output/incremental-serialization-equivalence.json');fs.writeFileSync(out,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
if(require.main===module)run();module.exports={splitGenerated,lute,cases};
