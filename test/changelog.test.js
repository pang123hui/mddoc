'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {parseChangelog}=require('../src/ui/help');
const markdown=fs.readFileSync(path.join(__dirname,'../CHANGELOG.md'),'utf8');
const items=markdown.split(/\r?\n/).filter(line=>/^[-*] /.test(line.trim())).map(line=>line.trim().slice(2));
test('every release-note item begins with an explicit change category',()=>{
 assert(items.length>0);for(const item of items)assert.match(item,/^(新增|修复|优化)：\S/,item);
});
test('offline release-note parser retains all categorized items in order',()=>{
 const releases=parseChangelog(markdown);assert(releases[0].title.startsWith(require('../package.json').version+' · '));
 const rendered=releases.flatMap(release=>release.blocks.filter(block=>block.type==='list').flatMap(block=>block.items));
 assert.deepEqual(rendered,items);
 assert(releases.some(release=>release.title.includes('此前已有功能')),'Historical summary must remain explicitly labelled');
});

test('every release-note version has a valid record date or an explicit unknown marker',()=>{
 const releases=parseChangelog(markdown);for(const release of releases){
  if(release.title.endsWith(' · 日期待考'))continue;
  const match=release.title.match(/ · (\d{4}-\d{2}-\d{2})（记录日期）$/);assert(match,release.title);
  const stamp=Date.parse(match[1]+'T00:00:00Z');assert(Number.isFinite(stamp));assert.equal(new Date(stamp).toISOString().slice(0,10),match[1]);
 }
 assert.match(markdown,/UTC\+08:00/);assert.match(markdown,/不是正式发布日期/);
});
