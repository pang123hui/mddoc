'use strict';
const {MAX_DOCUMENT}=require('./file-utils');
const {isRawText,documentExtension,validateTextScalars,detectEolPolicy,documentKind}=require('./document-kind');
// Validate the complete snapshot before restoring anything. Never silently omit a draft.
function parseRecovery(json,{maxTabs=20,maxSession=48*1024*1024}={}){
 const data=JSON.parse(json);
 if(!data||typeof data!=='object')throw Error('草稿格式无效。');
 const documents=Array.isArray(data.documents)?data.documents:[data];
 if(documents.length>maxTabs)throw Error('恢复草稿超过 20 个标签的限制。');
 if(data.version!==undefined&&![1,2,3,4].includes(data.version))throw Error('不支持此恢复草稿版本。');
 let bytes=0;
 for(const draft of documents){
  if(!draft||typeof draft.text!=='string')throw Error('草稿文本缺失或格式无效。');
  if(data.version===3||data.version===4){
   if(!(data.version===4?['markdown','txt','c','h','json']:['markdown','txt']).includes(draft.kind)||draft.extension!==documentExtension(draft.kind)||!['lf','crlf','none','mixed','cr'].includes(draft.eolPolicy)||typeof draft.readOnly!=='boolean'||typeof draft.bom!=='boolean'||!['\n','\r\n'].includes(draft.eol))throw Error('文档恢复元数据无效。');
   if(draft.path!==null&&typeof draft.path!=='string')throw Error('恢复草稿路径无效。');
   if(draft.path!==null&&documentKind(draft.path)!==draft.kind)throw Error('恢复草稿路径与文档类型不一致。');
   if(isRawText(draft.kind)){
    const actual=detectEolPolicy(draft.text);
    if(!draft.readOnly&&(['mixed','cr'].includes(actual)||['mixed','cr'].includes(draft.eolPolicy)))throw Error('原文恢复草稿的可编辑属性不安全。');
    if(!draft.readOnly&&actual==='crlf'&&draft.eolPolicy!=='crlf')throw Error('原文恢复草稿的换行元数据不一致。');
   }
  }else if(typeof draft.path==='string'&&/\.(txt|c|h|json)$/i.test(draft.path)){
   // Old snapshots did not retain a raw-text codec policy. Keep their exact draft,
   // but never grant editing or original-file overwrite authority.
   draft.kind=documentKind(draft.path);draft.extension=documentExtension(draft.kind);draft.eolPolicy=detectEolPolicy(draft.text);draft.readOnly=true;
  }else{
   // Legacy metadata cannot claim a new format capability.
   draft.kind='markdown';draft.extension='.md';draft.eolPolicy=detectEolPolicy(draft.text);draft.readOnly=false;
  }
  if(isRawText(draft.kind))validateTextScalars(draft.text,{editable:!draft.readOnly});
  const size=Buffer.byteLength(draft.text);if(size>MAX_DOCUMENT)throw Error('单篇恢复草稿超过 12 MB。');
  bytes+=size;if(bytes>maxSession)throw Error('恢复草稿合计超过 48 MB。');
 }
 return {documents,active:Math.max(0,Math.min(Number.isInteger(data.active)?data.active:0,documents.length-1))};
}
module.exports={parseRecovery};
