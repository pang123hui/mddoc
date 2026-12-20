'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {install}=require('../src/ui/serialization-cache');
function synthetic(){return {prefix:'',calls:0,VditorIRDOM2Md(input){this.calls++;if(input==='throw')throw Error('conversion');return this.prefix+input;},SetLinkBase(x){this.prefix=x;},PutTerms(x){this.prefix=x;},SetBroken(){this.prefix='broken:';throw Error('setter');}};}
test('thousands of fragment conversions preserve one exact result, no retention growth',()=>{
 const l=synthetic(),c=install(l,{maxCharacters:512});
 const s='A'.repeat(200);assert.equal(l.VditorIRDOM2Md(s),s);
 const stats=c.stats;
 c.withoutCaching(()=>{for(let i=0;i<4000;i++){const piece='fragment-or-oversized'+i+'X'.repeat(i%80===0?2048:10);assert.equal(l.VditorIRDOM2Md(piece),piece);}});
 assert.deepEqual(c.stats,stats);assert.equal(l.calls,4001);assert.equal(l.VditorIRDOM2Md(s),s);assert.equal(l.calls,4001);
 const edited='B'+s.slice(1);assert.equal(l.VditorIRDOM2Md(edited),edited);assert.equal(l.calls,4002);assert.equal(c.stats.cachedCharacters,400);
});
test('nested scopes do not retain fragments, and Set/Put invalidations cannot be undone on exit',()=>{
 for(const setter of ['SetLinkBase','PutTerms']){
  const l=synthetic(),c=install(l);l.VditorIRDOM2Md('x');
  c.withoutCaching(()=>{l.VditorIRDOM2Md('one');c.withoutCaching(()=>{l[setter]('new:');assert.equal(l.VditorIRDOM2Md('two'),'new:two');});assert.equal(c.stats.cachedCharacters,0);});
  assert.equal(c.stats.cachedCharacters,0);assert.equal(l.VditorIRDOM2Md('x'),'new:x');
 }
});
test('explicit tab/DOM invalidation and fail-closed conversions/context failures do not restore an old slot',()=>{
 const l=synthetic(),c=install(l);l.VditorIRDOM2Md('current');
 c.withoutCaching(()=>{c.invalidate();l.VditorIRDOM2Md('another document');});
 assert.equal(c.stats.cachedCharacters,0);
 l.VditorIRDOM2Md('current');assert.throws(()=>c.withoutCaching(()=>l.SetBroken()),/setter/);assert.equal(c.stats.cachedCharacters,0);assert.equal(l.VditorIRDOM2Md('current'),'broken:current');
 c.withoutCaching(()=>{assert.throws(()=>l.VditorIRDOM2Md('throw'),/conversion/);l.VditorIRDOM2Md('fragment');});
 assert.equal(c.stats.cachedCharacters,0);
 l.VditorIRDOM2Md('current');assert.throws(()=>c.withoutCaching(()=>{throw Error('scope');}),/scope/);assert.equal(c.stats.cachedCharacters,0);
 assert.equal(l.VditorIRDOM2Md('current'),'broken:current');
});
test('different Lute instances remain isolated; synchronous scope never extends to async work',async()=>{
 const a=synthetic(),b=synthetic(),c=install(a),d=install(b);
 a.SetLinkBase('a:');b.SetLinkBase('b:');
 assert.equal(a.VditorIRDOM2Md('same'),'a:same');
 const pending=c.withoutCaching(async()=>{a.VditorIRDOM2Md('fragment');assert.equal(b.VditorIRDOM2Md('same'),'b:same');await Promise.resolve();return a.VditorIRDOM2Md('new-turn');});
 assert.equal(await pending,'a:new-turn');
 assert.equal(c.stats.cachedInputCharacters,'new-turn'.length);
 assert.equal(d.stats.cachedInputCharacters,4);
});
const context=vm.createContext({console,setTimeout,clearTimeout,TextDecoder,TextEncoder});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/ui/vendor/vditor/dist/js/lute/lute.min.js'),'utf8'),context);
const Lute=context.Lute;
test('same HTML always matches uncached installed Lute after mixed fragments, edited DOM, SetLinkBase, and tab reset',()=>{
 const a=Lute.New(),b=Lute.New(),cache=install(a);
 const provided=['# 中文👀\n\n> Block\n\n**Bold**','a[^x]\n\n[^x]: d\n\n[TOC]','[link][ref]\n\n[ref]: https://example.invalid','| a | b |\n|---|---|\n| 1 | x |','![x](images/a%20b.png)','- [x] A\n  - B','\x60\x60\x60js\nconst a=1;\n\x60\x60\x60\n\n$$\nx\n$$','<hr>\n\n*[nested]*'];
 for(let i=0;i<64;i++){
  const linkBase='mddoc://doc/test-'+i+'/';a.SetLinkBase(linkBase);b.SetLinkBase(linkBase);
  assert.equal(cache.stats.cachedCharacters,0);
  const doc=[...provided.slice(i%provided.length),...provided.slice(0,i%provided.length)].join('\n\n')+'\n\nMARKER'+i;
  const full=b.Md2VditorIRDOM(doc);
  assert.equal(a.VditorIRDOM2Md(full),b.VditorIRDOM2Md(full));
  const counts=cache.stats;
  cache.withoutCaching(()=>{for(const md of provided){const fragment=b.Md2VditorIRDOM(md);assert.equal(a.VditorIRDOM2Md(fragment),b.VditorIRDOM2Md(fragment));}});
  assert.deepEqual(cache.stats,counts);
  assert.equal(a.VditorIRDOM2Md(full),b.VditorIRDOM2Md(full));
  assert.equal(cache.stats.hits,counts.hits+1);
  const modified=full.replace('MARKER','SALTER');
  assert.notEqual(modified,full);
  assert.equal(a.VditorIRDOM2Md(modified),b.VditorIRDOM2Md(modified));
  cache.invalidate();assert.equal(cache.stats.cachedCharacters,0);
 }
});
test('all line-status unitsFor call sites preserve the full-document serialization cache',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../src/ui/line-status.js'),'utf8');
 const calls=[...source.matchAll(/([^\n]*\bunitsFor\([^\n]*)/g)].map(m=>m[1].trim()).filter(line=>!line.startsWith('function unitsFor('));
 assert.equal(calls.length,3);
 for(const line of calls)assert.match(line,/preserveSerialization\(\(\)\s*=>\s*unitsFor\(/,line);
});
