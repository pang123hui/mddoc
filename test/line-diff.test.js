'use strict';
const { test }=require('node:test'),assert=require('node:assert/strict');
const {compare,textChanges}=require('../src/ui/line-diff');
test('unchanged, changed, inserted, removed and unknown lines',()=>{
  assert.deepEqual(compare(['a','b'],['a','b']).states,['clean','clean']);
  assert.deepEqual(compare(['a','b','c'],['a','B','c']).states,['clean','changed','clean']);
  assert.deepEqual(compare(['a','b'],['x','a','b']).states,['changed','clean','clean']);
  assert.deepEqual(compare(['a','b','c'],['a','c']).deletions,[{index:1,count:1}]);
  assert.deepEqual(compare(['a'],[]).deletions,[{index:0,count:1}]);
  assert.deepEqual(compare(null,['a','b']).states,['unknown','unknown']);
  assert.deepEqual(compare([],[]).states,[]);
});
test('repeated lines, undo and bounded fallback are conservative',()=>{
  assert.deepEqual(compare(['a','same','same','z'],['a','same','z']).states,['clean','clean','clean']);
  const base=['a','b','c'];assert.deepEqual(compare(base,base).states,['clean','clean','clean']);
  const limited=compare(['a','b','c'],['x','y','z'],0);
  assert(limited.limited);assert(limited.states.every(s=>s==='changed'));
});
test('fine text edits and deletions',()=>{
  assert.deepEqual(textChanges('hello world','hello earth').spans,[{start:6,end:8},{start:9,end:11}]);
  assert(textChanges('one two three','one three').deletions.length>0);
  assert.deepEqual(textChanges('','new').spans,[{start:0,end:3}]);
});
test('randomized comparison retains a longest common subsequence',()=>{
  let seed=917;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed;};
  for(let round=0;round<300;round++){
    const a=Array.from({length:rand()%18},()=>String(rand()%5)),b=Array.from({length:rand()%18},()=>String(rand()%5));
    const dp=Array.from({length:a.length+1},()=>Array(b.length+1).fill(0));
    for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)dp[i][j]=a[i-1]===b[j-1]?dp[i-1][j-1]+1:Math.max(dp[i-1][j],dp[i][j-1]);
    const result=compare(a,b),clean=result.states.map((s,i)=>s==='clean'?i:-1).filter(i=>i>=0);
    assert.equal(clean.length,dp[a.length][b.length]);
    let prev=-1;for(const i of clean){assert.equal(a[result.oldIndices[i]],b[i]);assert(result.oldIndices[i]>prev);prev=result.oldIndices[i];}
  }
});

test('long middle matches do not overflow the call stack',()=>{
  const text='a'+'x'.repeat(140000)+'b',changed='A'+'x'.repeat(140000)+'B';
  const result=textChanges(text,changed);
  assert(result.spans.length>=2);assert.equal(result.spans[0].start,0);
});
