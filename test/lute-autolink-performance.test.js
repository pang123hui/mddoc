'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {patchLute}=require('../scripts/lute-performance-patch');
const original=fs.readFileSync(path.join(__dirname,'../node_modules/vditor/dist/js/lute/lute.min.js'));
const patched=patchLute(original);
function replaceOnce(code,before,after){assert.equal(code.split(before).length,2,before);return code.replace(before,after);}
function engine(code){const c={console,setTimeout,clearTimeout,TextEncoder,TextDecoder};vm.createContext(c);vm.runInContext(code,c,{timeout:5000});vm.runInContext('engine=Lute.New()',c,{timeout:5000});return {render(text,method='Md2HTML'){c.text=text;return vm.runInContext('engine.'+method+'(text)',c,{timeout:5000});},html(text){return this.render(text);},context:c};}
const edges=['','a','www','www.','www.a','\0','a\0b','a\tb\r\nc','www.example.org\twww.example.com\r\nend','\u4e2d\u6587\uff1a www.example.org','entity &#58; www.example.org','www.example.org/\u4e2d\u6587 www.example.com/\ud83d\ude00','www.example.org www.example.com www.example.net'];
const cases=[
 'Plain paragraph no colon '.repeat(600),
 '\u4e2d\u6587\u957f\u6bb5\u843d \ud83d\ude00 '.repeat(600),
 'before www.example.org/path after www.example.com?q=1 end',
 'www.example.org/path '.repeat(80),
 'http://example.org https://example.org/a ftp://example.org custom://host/path',
 'prefix: suffix www.example.org http://example.org custom://host/path',
 'bad:// good www.example.org abc:def x:y:z',
 'user@example.org <user@example.org> <https://example.org>',
 '**bold** *em* ~~strike~~ `www.example.org` \\*escaped\\*',
 '```text\nwww.example.org custom://host/path\n```\n\n$$\nx+y=2\n$$\n\n$x+1$',
 '> Quote www.example.org\n\n[ref][id]\n\n[id]: https://example.org',
 '![local](image.png) ![remote](https://example.org/image.png)',
 '| A | B |\n|---|---|\n|www.example.org|value|\n\n- [x] task\n',
 'www.example.org(a) www.example.org/a?b=2&c=3. custom://host/path!',
 'www.example.org/a)))) www.example.org/a&foo; www.example.org/a: end:',
 'plain: words with several: ordinary colons: end',
 ': plain words '.repeat(20)+'end:',
 'custom://host/a&amp;:b http://example.org/path?x=1:2',
 // This synthetic case exercises an observed upstream alias write in a URL
 // body. It is not an assertion that the whole input slice is immutable.
 '<(>https://example.org/aZ\r**b**\uff1abad+scheme://host\t(bad+scheme://host~: ',
 '\ud800:\udc00 www.example.org/\u0001a \0 tail:',
];
const old=engine(original.toString('utf8')),fixed=engine(patched);

test('autolink cache preserves upstream HTML across text, links and Markdown features',()=>{
 for(const text of [...edges,...cases])assert.equal(fixed.html(text),old.html(text),text.slice(0,100));
 assert.match(fixed.html('www.example.org'),/<a href=/,'www auto-link remains enabled');
});

function measuredEngine(code){
 const suffix='A.IndexByte($subslice(d,j),58)';
 code=replaceOnce(code,suffix,'globalThis.recordScan(d,j,A.IndexByte($subslice(d,j),58),false)');
 // Match the actual production expression, not the obsolete var declaration
 // used by the previous no-colon-only implementation.
 if(code.includes('mddocColonFrom='))code=replaceOnce(code,'A.IndexByte(d,58)','globalThis.recordScan(d,0,A.IndexByte(d,58),true)');
 const e=engine(code);e.context.recordScan=(d,j,result,guard)=>{
  const key=guard?'guard':'suffix';e.context.stats[key+'Calls']++;
  // IndexByte stops at the first hit. Remaining slice length is only a search
  // span, not bytes examined when a colon is present.
  e.context.stats[key+'Bytes']+=result<0?d.$length-j:result+1;return result;
 };
 return text=>{e.context.stats={suffixCalls:0,suffixBytes:0,guardCalls:0,guardBytes:0};const html=e.html(text);return {html,...e.context.stats};};
}
const measureOld=measuredEngine(original.toString('utf8')),measureFixed=measuredEngine(patched);

test('colon-free scan work is one linear guard rather than every suffix',()=>{
 const a=measureFixed('a'.repeat(2000)),b=measureFixed('a'.repeat(4000)),legacy=measureOld('a'.repeat(4000));
 assert.equal(b.html,legacy.html);assert.equal(b.suffixCalls,0);assert.equal(b.guardCalls,1);assert.equal(b.guardBytes,4000);assert.equal(b.guardBytes,2*a.guardBytes);
 assert(legacy.suffixCalls>3900);assert(legacy.suffixBytes>7_000_000);
});

test('ordinary first, middle, last and multiple colons scan exactly one input length',()=>{
 for(const n of [2000,4000])for(const text of [':'+ 'a'.repeat(n-1),'a'.repeat(n/2)+':'+ 'a'.repeat(n/2-1),'a'.repeat(n-1)+':','aaaa:'.repeat(n/5)]){
  const a=measureOld(text),b=measureFixed(text);assert.equal(b.html,a.html);
  assert.equal(b.guardCalls,1);assert.equal(b.guardBytes+b.suffixBytes,n);
  assert(b.suffixCalls<=a.suffixCalls);assert(b.suffixBytes<=a.suffixBytes);
 }
});

test('URL bodies retain output and no-colon www never adds suffix scans',()=>{
 for(const text of ['plain: text repeated '.repeat(30),'custom://host/path www.example.org x:y','no scheme here:','www.example.org/path! '.repeat(80),'www.example.org/path! '.repeat(80)+':']){
  const a=measureOld(text),b=measureFixed(text);assert.equal(b.html,a.html);
  assert(b.suffixCalls<=a.suffixCalls);assert(b.suffixBytes<=a.suffixBytes);
  if(!text.includes(':'))assert.equal(b.suffixCalls,0);
 }
 // URL invalidations and other scheme checks may still rescan suffixes.
 // This is deliberately not a global linearity assertion for URL-rich input.
});

test('large ASCII and Unicode paragraphs preserve every token within bounded VM execution',()=>{
 for(const prefix of ['TOKEN','\u4e2d\u6587']){
  const tokens=Array.from({length:39424},(_,i)=>prefix+String(i).padStart(6,'0')),text=tokens.join(' ');
  for(const input of [text,text+':',':'+text,text.slice(0,text.length>>1)+':'+text.slice(text.length>>1)])assert.equal(fixed.html(input),'<p>'+input+'</p>\n');
 }
});

test('boundary inputs and www paths preserve rich rendering and roundtrip Markdown',()=>{
 for(const text of [...edges,...cases]){
  const a=old.render(text,'Md2VditorIRDOM'),b=fixed.render(text,'Md2VditorIRDOM');assert.equal(b,a);
  assert.equal(fixed.render(b,'VditorIRDOM2Md'),old.render(a,'VditorIRDOM2Md'));
 }
});

test('Unicode scan counts use UTF8 bytes rather than UTF16 units',()=>{
 for(const text of ['\u4e2d\u6587'.repeat(500),'\u4e2d\u6587'.repeat(500)+':']){
  const r=measureFixed(text);assert.equal(r.suffixCalls,0);assert.equal(r.guardCalls,1);assert.equal(r.guardBytes,Buffer.byteLength(text));
 }
});

// Extract the actual generated parser fragments. Directed tests below execute
// these bytes, rather than a separately handwritten version of the cache.
const functionStart=patched.indexOf('.prototype.parseGFMAutoLink0=function');
const functionEnd=patched.indexOf('.prototype.isValidDomain=',functionStart);
assert(functionStart>=0&&functionEnd>functionStart);
const body=patched.slice(functionStart,functionEnd);
const initStart=body.indexOf('c=this;d=b.Tokens;');
const initEnd=body.indexOf('e=d.$length;f=5;',initStart)+'e=d.$length;f=5;'.length;
const init=body.slice(initStart,initEnd);
const searchStart=body.indexOf('if(!mddocHasColon){aq=-1;}');
const searchEnd=body.indexOf('if(0<aq',searchStart);
const search=body.slice(searchStart,searchEnd),invalidate='mddocColonFrom=e;';
for(const fragment of [init,search,invalidate]){assert(fragment.length);assert.equal(body.split(fragment).length,2);}
function fragmentContext(text){
 const bytes=Array.from(Buffer.from(text)),d={$array:bytes,$offset:0,$length:bytes.length};
 const c={b:{Tokens:d},calls:[],A:{},$subslice:(x,j)=>({$array:x.$array,$offset:x.$offset+j,$length:x.$length-j})};
 c.A.IndexByte=(x,needle)=>{let result=-1;for(let k=0;k<x.$length;k++)if(x.$array[x.$offset+k]===needle){result=k;break;}c.calls.push({from:x.$offset,bytes:result<0?x.$length:result+1,result});return result;};
 vm.createContext(c);vm.runInContext(init,c,{timeout:1000});return c;
}
function query(c,j){c.j=j;vm.runInContext(search,c,{timeout:1000});const p=c.d.$array.indexOf(58,j);assert.equal(c.aq,p<0?-1:p-j);return c.aq;}

test('production cache fragment handles backward queries and exhausted-suffix boundaries',()=>{
 const a=fragmentContext('a:bbb:c');for(const j of [0,1,2,0,6,2,7])query(a,j);
 const b=fragmentContext('aaa:bbbb');query(b,4);const calls=b.calls.length;query(b,6);assert.equal(b.calls.length,calls);query(b,2);assert.equal(b.calls.length,calls+1);
 const c=fragmentContext('abcdefgh');for(const j of [0,6,2,1,7,8])query(c,j);assert.equal(c.calls.length,1);
});

test('production invalidation handles added and removed colons after aliased writes',()=>{
 for(const change of ['add','remove']){
  const c=fragmentContext('aaaaaaaaaa:zz');query(c,0);
  c.d.$array[change==='add'?5:10]=change==='add'?58:97;
  c.j=4;vm.runInContext(search,c,{timeout:1000});const expected=change==='add'?1:-1;
  assert.notEqual(c.aq,expected,'negative control must expose stale cache without invalidation');
  vm.runInContext(invalidate,c,{timeout:1000});assert.equal(query(c,4),expected);
 }
 const c=fragmentContext('ab:cd:efgh');query(c,0);vm.runInContext(invalidate,c,{timeout:1000});query(c,1);assert.equal(c.calls.length,2);
 // Mutating future bytes is a directed defensive test, not an assertion that
 // the real parser was observed to mutate future unconsumed input.
});

test('production cache fragment has exact monotone scan counts including its guard',()=>{
 for(const text of ['a'.repeat(4096),':'+ 'a'.repeat(4095),'a'.repeat(2048)+':'+ 'a'.repeat(2047),'a'.repeat(4095)+':','aaaa:'.repeat(819)]){
  const c=fragmentContext(text);vm.runInContext('for(j=0;j<e;j++){'+search+'}',c,{timeout:1000});assert.equal(c.calls.reduce((sum,x)=>sum+x.bytes,0),Buffer.byteLength(text));
 }
});

test('parser cache queries match fresh searches across seeded mixed syntax and alias paths',()=>{
 let code=replaceOnce(patched,search,search+'globalThis.queryOracle(d,j,aq);');
 const e=engine(code);let queries=0;e.context.queryOracle=(d,j,aq)=>{let p=-1;for(let k=j;k<d.$length;k++)if(d.$array[d.$offset+k]===58){p=k-j;break;}assert.equal(aq,p);queries++;};
 let seed=0x5ca1ab1e;const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0;};
 const atoms=['a','3',':','://','www.example.org','http://example.org','https://example.org/a','ftp://example.net/p','custom://host/p','bad+scheme://host',' ','\t','\r','\n','\0','\u0001','\u4e2d\u6587','\ud83d\ude00','\ud800','\udc00','&amp;','&thing;','&#58;','(',')','<','>','!','.',',','?','_','*','~','`a:b`','**b**'];
 const fixtures=[...edges,...cases];for(let n=0;n<180;n++){let text='';for(let k=0,count=1+random()%45;k<count;k++)text+=atoms[random()%atoms.length];fixtures.push(text);}
 for(const text of fixtures){assert.equal(e.html(text),old.html(text));const a=e.render(text,'Md2VditorIRDOM'),b=old.render(text,'Md2VditorIRDOM');assert.equal(a,b);assert.equal(e.render(a,'VditorIRDOM2Md'),old.render(b,'VditorIRDOM2Md'));}
 assert(queries>1000);
});
