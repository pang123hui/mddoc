'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {scan,create}=require('../src/ui/document-statistics');
const oracle=text=>{let count=0;for(const c of text)if(!/\s/u.test(c))count++;return count;};
function harness(options={}){let queue=[],removed=[],published=[],id=0;const api=create({...options,schedule:(fn,delay)=>{queue.push({id:++id,fn,delay});return id;},unschedule:n=>{const entry=queue.find(x=>x.id===n);if(entry)removed.push(entry.fn);queue=queue.filter(x=>x.id!==n);},publish:(count,owner)=>published.push({count,owner})});return {api,published,removed,run(){const next=queue.shift();if(next)next.fn();},drain(){let guard=10000;while(queue.length&&guard--)this.run();assert(guard>0);},get queue(){return queue;}};}
test('all Unicode scalar values and isolated surrogates equal original whitespace oracle',()=>{
 let text='';for(let n=0;n<=0x10ffff;n++)text+=String.fromCodePoint(n);
 let index=0,count=0;while(index<text.length){({index,count}=scan(text,index,count,16383,()=>0));}
 assert.equal(count,oracle(text));
});
test('surrogate pair boundaries, combining marks, whitespace and isolated halves',()=>{
 const text='A\t\n\r\v\f \u00a0\u1680\u2000\u200a\u2028\u2029\u202f\u205f\u3000\ufeff\u0085\u200b\u180e\ud800X\udc00😀中e\u0301';
 for(const limit of [1,2,3,7,65536]){const h=harness({limit,now:()=>0});h.api.update(text,'one');h.drain();assert.deepEqual(h.published,[{count:oracle(text),owner:'one'}]);}
});
test('empty document, same text deduplication, same text different owner',()=>{const h=harness();h.api.update('','a');h.drain();h.api.update('','a');assert.equal(h.queue.length,0);h.api.update('','b');h.drain();assert.deepEqual(h.published,[{count:0,owner:'a'},{count:0,owner:'b'}]);});
test('debounce and cancel mid-scan, stale callbacks cannot write or alter replacement timer',()=>{
 const h=harness({limit:2,now:()=>0});h.api.update('12345678','A');assert.equal(h.queue[0].delay,120);h.run();assert.equal(h.queue[0].delay,0);
 const stale=h.queue[0].fn;h.api.update('X','B');stale();assert.equal(h.queue.length,1);h.drain();assert.deepEqual(h.published,[{count:1,owner:'B'}]);
 h.api.update('12345','A');h.run();const again=h.queue[0].fn;h.api.update('other','B');h.api.update('Z','A');again();h.drain();assert.deepEqual(h.published.at(-1),{count:1,owner:'A'});
 h.api.update('pending','A');const canceled=h.queue[0].fn;h.api.cancel();canceled();assert.equal(h.queue.length,0);assert.equal(h.published.length,2);
 h.api.update('Z','A');h.drain();assert.equal(h.published.length,3);
});
test('rapid edits publish only final revision and fixed/time slice limits bound work',()=>{
 const h=harness({limit:2,now:()=>0});for(const text of ['one','two','final'])h.api.update(text,'same');h.drain();assert.deepEqual(h.published,[{count:5,owner:'same'}]);
 const text='x'.repeat(100000);assert.equal(scan(text,0,0,65536,()=>0).index,65536);
 let clock=0;assert.equal(scan(text,0,0,65536,()=>clock+=5,4).index,1024);
});

test('same owner and text while scanning preserves queued progress',()=>{const h=harness({limit:2,now:()=>0});h.api.update('abcdef','A');h.run();const next=h.queue[0];h.api.update('abcdef','A');assert.equal(h.queue[0],next);h.run();h.run();assert.deepEqual(h.published,[{count:6,owner:'A'}]);});

test('ASCII fast path counts all 128 values with exactly six whitespace exclusions',()=>{
 const excluded=new Set([9,10,11,12,13,32]);
 for(let point=0;point<128;point++)assert.equal(scan(String.fromCharCode(point),0,0,1,()=>0).count,excluded.has(point)?0:1,'ASCII '+point);
 const text=Array.from({length:128},(_,point)=>String.fromCharCode(point)).join('');assert.deepEqual(scan(text,0,0,128,()=>0),{index:128,count:122});
});
test('ASCII whitespace edges and non-ASCII near neighbours preserve the Unicode oracle',()=>{
 const points=[0,8,9,10,11,12,13,14,31,32,33,127,128,0x85,0xa0,0x1680,0x180e,0x2000,0x200a,0x200b,0x2028,0x2029,0x202f,0x205f,0x3000,0xfeff,0xd800,0xdc00,0x1f600];
 for(const point of points){const text=String.fromCodePoint(point);assert.equal(scan(text,0,0,1,()=>0).count,oracle(text),'U+'+point.toString(16));}
});
