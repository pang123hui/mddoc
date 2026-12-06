"use strict";
const path=require('node:path');
const RAW_KINDS=Object.freeze(['txt','c','h','json']);
const isRawText=kind=>RAW_KINDS.includes(kind);
const documentExtension=kind=>isRawText(kind)?'.'+kind:'.md';
function documentKind(file){
 const extension=path.extname(file||'').toLowerCase();
 if(RAW_KINDS.includes(extension.slice(1)))return extension.slice(1);
 if(['.md','.markdown','.mdown'].includes(extension))return 'markdown';
 throw Error('仅支持 UTF-8 Markdown、TXT、C、H 和 JSON 文档。');
}
function detectEolPolicy(text){
 // Constant memory even for a newline-dense 12 MiB file. Stop on the first mix.
 let policy='none';
 for(let i=0;i<text.length;i++){
  const code=text.charCodeAt(i);let next;
  if(code===13){next=text.charCodeAt(i+1)===10?'crlf':'cr';if(next==='crlf')i++;}
  else if(code===10)next='lf';else continue;
  if(policy!=='none'&&policy!==next)return 'mixed';policy=next;
 }
 return policy;
}
function textCapabilities(text,kind='markdown',policy,forceReadOnly=false){
 const actual=detectEolPolicy(text);policy=policy||actual;
 const readOnly=isRawText(kind)&&(forceReadOnly||['mixed','cr'].includes(policy)||['mixed','cr'].includes(actual));
 return {kind,extension:documentExtension(kind),eolPolicy:policy,readOnly,readOnlyReason:readOnly?(forceReadOnly&&!['mixed','cr'].includes(actual)?'此原文恢复草稿为只读，可另存为以保留草稿的原始字节。':'此原文含混合换行或独立 CR，为保留原始字节已设为只读；仍可查找、复制、保存或另存为。'):''};
}
function validateTextScalars(text,{editable=false}={}){
 for(let i=0;i<text.length;i++){
  const code=text.charCodeAt(i);
  if(editable&&code===0)throw Error('原文编辑内容不能包含 NUL 字符。');
  if(code>=0xd800&&code<=0xdbff){const next=text.charCodeAt(++i);if(!(next>=0xdc00&&next<=0xdfff))throw Error('原文包含不完整的 Unicode 字符，无法无损保存。');}
  else if(code>=0xdc00&&code<=0xdfff)throw Error('原文包含不完整的 Unicode 字符，无法无损保存。');
 }
}
function encodeTextDocument(doc){
 validateTextScalars(doc.text,{editable:!doc.readOnly});
 const text=doc.readOnly||!doc.dirty?doc.text:doc.text.replace(/\r\n/g,'\n').replace(/\n/g,doc.eolPolicy==='crlf'?'\r\n':'\n');
 return Buffer.from((doc.bom?'\ufeff':'')+text,'utf8');
}
module.exports={RAW_KINDS,isRawText,documentExtension,validateTextScalars,documentKind,detectEolPolicy,textCapabilities,encodeTextDocument};
