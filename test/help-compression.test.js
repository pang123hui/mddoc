'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),zlib=require('node:zlib');
test('portable help compression preserves every license byte and entry',()=>{
 const original=fs.readFileSync('src/ui/vendor/help-data.json'),compressed=fs.readFileSync('src/ui/vendor/help-data.json.gz');
 assert.deepEqual(zlib.gunzipSync(compressed),original);assert(compressed.length<original.length/2);
 const data=JSON.parse(original);assert(data.licenses.length>500);assert(data.licenses.every(x=>typeof x.name==='string'&&typeof x.text==='string'));
});
