'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parseChangelog}=require('../src/ui/help');
test('changelog preserves actual version labels, bullets and historical caveats',()=>{
 const parsed=parseChangelog('# MdDoc 升级记录\n\n## 0.3.0\n\n- 新功能\n- <script>text</script>\n\n## 0.1.1 及此前已有功能\n\n并非逐次发布日期记录。\n');
 assert.equal(parsed.length,2);assert.equal(parsed[0].title,'0.3.0');assert.deepEqual(parsed[0].blocks[0].items,['新功能','<script>text</script>']);assert.equal(parsed[1].blocks[0].text,'并非逐次发布日期记录。');
});
test('changelog parser does not invent release dates or interpret HTML',()=>{
 assert.deepEqual(parseChangelog('## 待发布\r\n- 原样文本 & <img>\r\n'),[{title:'待发布',blocks:[{type:'list',items:['原样文本 & <img>']}]}]);assert.deepEqual(parseChangelog(''),[]);
});
