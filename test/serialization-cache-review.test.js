'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {install}=require('../src/ui/serialization-cache');
const {patchLute}=require('../scripts/lute-performance-patch');

// Exercise the exact pinned engine, rather than only a synthetic serializer.
const context={console,setTimeout,clearTimeout,TextDecoder,TextEncoder};
vm.createContext(context);
vm.runInContext(patchLute(fs.readFileSync(path.join(__dirname,'../node_modules/vditor/dist/js/lute/lute.min.js'))),context);
function engine(){return context.Lute.New();}
function trackedEngine(options){
 const lute=engine(),original=lute.VditorIRDOM2Md;
 let calls=0;
 lute.VditorIRDOM2Md=function(){calls++;return original.apply(this,arguments);};
 return {lute,cache:install(lute,options),get calls(){return calls;}};
}

test('exact cache matches pinned Lute across rich syntax, clipboard fragments, and repeated edits',()=>{
 const {lute,cache}=trackedEngine(),reference=engine();
 const markdown=[
  '',
  '# Heading\n\nChinese 中文 and emoji 👩‍💻\n',
  '**bold** *italic* ~~strike~~ `code` [link](target.md)\n',
  '- [x] Checked\n- [ ] Unchecked\n\n1. One\n2. Two\n',
  '> Quote\n>\n> - Nested\n\n---\n',
  '| Left | Right |\n|:---|---:|\n| A | B |\n',
  '```js\nconst x = 42;\n```\n\n$$\nx^2\n$$\n',
  '[^a] Footnote\n\n[^a]: Definition\n\n[TOC]\n',
  '![image](assets/a%20b%23c.png)\n',
  '---\ntitle: metadata\n---\n\nText\n'
 ];
 const html=markdown.map(text=>reference.Md2VditorIRDOM(text));
 html.push('<p data-block="0">A<wbr>B</p>','<p data-block="0">clipboard fragment</p>');
 for(const input of [...html,...html.slice().reverse()]){
  const expected=reference.VditorIRDOM2Md(input);
  assert.equal(lute.VditorIRDOM2Md(input),expected);
  const hits=cache.stats.hits;
  assert.equal(lute.VditorIRDOM2Md(input),expected);
  assert.equal(cache.stats.hits,hits+1);
 }
});

test('all pinned Lute Set/Put mutators are wrapped, and changed configuration misses the old entry',()=>{
 const lute=engine(),reference=engine();
 const mutators=Object.keys(lute).filter(name=>/^(Set|Put)/.test(name)&&typeof lute[name]==='function');
 const originals=new Map(mutators.map(name=>[name,lute[name]]));
 const cache=install(lute);
 assert(mutators.includes('SetLinkBase'));
 assert(mutators.includes('SetJSRenderers'));
 assert(mutators.includes('PutEmojis'));
 assert(mutators.includes('PutTerms'));
 for(const name of mutators)assert.notEqual(lute[name],originals.get(name),name);
 const input=reference.Md2VditorIRDOM('![local](assets/a%20b%23c.png)\n\n**bold**\n');
 for(const [name,value] of [
  ['SetLinkBase','mddoc://doc/first/'],
  ['SetLinkBase','mddoc://doc/second/'],
  ['SetLinkPrefix','prefix/'],
  ['SetFootnotes',false],
  ['SetFootnotes',true],
  ['SetJSRenderers',{renderers:{}}],
  ['PutEmojis',{mddoc_review_custom:'🧪'}],
  ['PutTerms',{mddocReview:'MdDocReview'}]
 ]){
  lute.VditorIRDOM2Md(input);
  lute[name](value);reference[name](value);
  assert.equal(cache.stats.cachedCharacters,0,name);
  const misses=cache.stats.misses;
  assert.equal(lute.VditorIRDOM2Md(input),reference.VditorIRDOM2Md(input),name);
  assert.equal(cache.stats.misses,misses+1,name);
 }
});

test('pinned Lute table expansion cannot bypass the combined input/output capacity',()=>{
 const tracked=trackedEngine({maxCharacters:2048});
 const input='<table><thead><tr><th>'+'A'.repeat(500)+'</th></tr></thead><tbody>'+
  Array.from({length:20},()=>'<tr><td>x</td></tr>').join('')+'</tbody></table>';
 assert(input.length<2048);
 const first=tracked.lute.VditorIRDOM2Md(input);
 assert(first.length>2048,'The fixture must exercise actual formatter expansion.');
 assert.equal(tracked.cache.stats.cachedCharacters,0);
 assert.equal(tracked.lute.VditorIRDOM2Md(input),first);
 assert.equal(tracked.calls,2);
 assert.equal(tracked.cache.stats.cachedInputCharacters,0);
 assert.equal(tracked.cache.stats.cachedOutputCharacters,0);
});

test('throwing configuration changes invalidate before partial mutation',()=>{
 const lute={prefix:'',VditorIRDOM2Md(html){return this.prefix+html;},SetBroken(){this.prefix='changed:';throw Error('setter failed');}};
 const cache=install(lute);
 assert.equal(lute.VditorIRDOM2Md('A'),'A');
 assert.throws(()=>lute.SetBroken(),/setter failed/);
 assert.equal(cache.stats.cachedCharacters,0);
 assert.equal(lute.VditorIRDOM2Md('A'),'changed:A');
});

// Isolate the real prepareExport body. These tests verify control flow and cleanup;
// the full Electron integration suite is still required for rendered export content.
const renderer=fs.readFileSync(path.join(__dirname,'../src/ui/renderer.js'),'utf8');
const exportStart=renderer.indexOf('async function prepareExport(){');
const exportEnd=renderer.indexOf('\nasync function command(',exportStart);
assert(exportStart>=0&&exportEnd>exportStart,'prepareExport boundaries must remain explicit');
const exportFunction=renderer.slice(exportStart,exportEnd);
function exportFixture(failure){
 const error=Error('original '+failure+' error');
 const stage={innerHTML:'old document',clears:0,replaceChildren(){this.innerHTML='';this.clears++;},querySelectorAll(){return [];}};
 const scope={
  $:selector=>{assert.equal(selector,'#export-stage');return stage;},
  CDN:'mddoc://app/vendor/vditor',
  current:()=>{if(failure==='current')throw error;return '# content';},
  documentState:{imageBase:'mddoc://doc/review/'},
  Vditor:{preview:async element=>{element.innerHTML='<p>Prepared content</p>';if(failure==='preview')throw error;}},
  setTimeout:callback=>{callback();return 0;},
  MdDocTables:{apply(){}},
  MdDocCalloutRender:{prepare:markdown=>{if(failure==='callout')throw error;return {markdown,transform:html=>html};}},
  DOMPurify:{sanitize:html=>{if(failure==='sanitize')throw error;return html;}},
  cssForExport:async()=>{if(failure==='css')throw error;return 'body{color:black}';}
 };
 vm.createContext(scope);vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/ui/renderer.js'),'utf8').split('\n').filter(line=>/^const (isRaw|rawLabel)=/.test(line)).join('\n'),scope);vm.runInContext(exportFunction,scope);
 return {stage,error,run:()=>scope.prepareExport()};
}

test('export cleanup leaves returned HTML/CSS intact and no retained preview children',async()=>{
 const fixture=exportFixture();
 const result=await fixture.run();
 assert.equal(result.html,'<p>Prepared content</p>');
 assert.equal(result.css,'body{color:black}');
 assert.equal(fixture.stage.innerHTML,'');
 assert.equal(fixture.stage.clears,2);
 const next=await fixture.run();
 assert.equal(next.html,result.html);
 assert.equal(fixture.stage.innerHTML,'');
 assert.equal(fixture.stage.clears,4);
});
for(const phase of ['current','callout','preview','sanitize','css'])test('export cleanup preserves '+phase+' failure and empties the stage',async()=>{
 const fixture=exportFixture(phase);
 await assert.rejects(fixture.run(),error=>error===fixture.error);
 assert.equal(fixture.stage.innerHTML,'');
 assert.equal(fixture.stage.clears,2);
});