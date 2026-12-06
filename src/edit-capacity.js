'use strict';
const {MAX_DOCUMENT}=require('./file-utils');
const {isRawText,validateTextScalars}=require('./document-kind');
// Only used for planned edits. Ordinary input and the final save retain their own guards.
function validatePlannedEdit(doc,text,documents,{maxDocument=MAX_DOCUMENT,maxSession=48*1024*1024}={}){
 if(!doc||doc.readOnly)throw Error('此文档为只读，未执行替换。');
 if(typeof text!=='string')throw Error('替换内容无效。');
 const textBytes=Buffer.byteLength(text,'utf8');
 if(textBytes>maxDocument)throw Error('替换后文档超过 12 MiB，未执行替换。请缩小替换范围或内容。');
 const raw=isRawText(doc.kind);
 if(raw){validateTextScalars(text,{editable:true});if(text.includes('\r'))throw Error('原文替换内容必须使用 LF 换行，未执行替换。');}
 const crlf=raw?doc.eolPolicy==='crlf':doc.eol==='\r\n';
 let encodedBytes=textBytes+(doc.bom?3:0);
 for(let i=0;i<text.length;i++)if(text.charCodeAt(i)===10)encodedBytes+=(crlf?1:0)-(i>0&&text.charCodeAt(i-1)===13?1:0);
 if(encodedBytes>maxDocument)throw Error('替换后文件含换行和编码标记超过 12 MiB，未执行替换。');
 let otherBytes=0;for(const item of documents)if(item.id!==doc.id)otherBytes+=Buffer.byteLength(item.text,'utf8');
 if(otherBytes+Math.max(textBytes,encodedBytes-(doc.bom?3:0))>maxSession)throw Error('替换后打开文档总量超过 48 MiB，未执行替换。请先关闭其他文档。');
 return {textBytes,encodedBytes};
}
module.exports={validatePlannedEdit};
