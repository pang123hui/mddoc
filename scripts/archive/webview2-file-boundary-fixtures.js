'use strict';
const assert=require('assert/strict');const MAX=12*1024*1024;
function normalized(config,finalBytes){const unit=config.multi?'界😀 line\n':'ASCII line\n',prefix=unit.repeat(4096),lineCount=4096;const desired=finalBytes-(config.bom?3:0)-(config.eol==='CRLF'?lineCount:0),padding=desired-Buffer.byteLength(prefix);assert(padding>=0);return prefix+'x'.repeat(padding);}
function encode(text,config){const body=text.replace(/\r\n/g,'\n').replace(/\r/g,'\n').replace(/\n/g,config.eol==='CRLF'?'\r\n':'\n');return Buffer.concat([config.bom?Buffer.from([239,187,191]):Buffer.alloc(0),Buffer.from(body,'utf8')]);}
const formats=[];for(const eol of ['LF','CRLF'])for(const bom of [false,true])for(const multi of [false,true])formats.push({eol,bom,multi,name:[eol,bom?'BOM':'noBOM',multi?'unicode':'ascii'].join('-')});
if(require.main===module){for(const c of formats){for(const size of [MAX,MAX+1]){const text=normalized(c,size);assert.equal(encode(text,c).length,size);}console.log(c.name,'exact/over byte oracle passed');}}
module.exports={MAX,formats,normalized,encode};
