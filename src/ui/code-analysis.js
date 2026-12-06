(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else{root.MdDocCodeAnalysis=api;root.onmessage=event=>{const {id,text,kind,preview}=event.data;try{root.postMessage({id,...api.analyze(text,kind,preview)});}catch{root.postMessage({id,error:'分析未完成，原文仍可编辑和保存。'});}};}})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const PREVIEW_LIMIT=256*1024,JSON_LIMIT=1024*1024,TOKEN_LIMIT=12000;
const keywords=new Set(('auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while _Bool _Complex _Imaginary true false null').split(' '));
function tokens(text,kind){
 const result=[];let i=0;const n=text.length,c=kind!=='json';
 while(i<n&&result.length<TOKEN_LIMIT){let start=i,type=null,ch=text[i];
  if(c&&ch==='/'&&text[i+1]==='/'){i+=2;while(i<n&&text[i]!=='\n')i++;type='comment';}
  else if(c&&ch==='/'&&text[i+1]==='*'){i+=2;while(i<n&&!(text[i]==='*'&&text[i+1]==='/'))i++;i=Math.min(n,i+2);type='comment';}
  else if(ch==='"'||(c&&ch==="'")){const quote=ch;i++;while(i<n){if(text[i]==='\\'){i=Math.min(n,i+2);continue;}if(text[i++]===quote)break;}type='string';}
  else if(/[0-9]/.test(ch)){i++;while(i<n&&/[\w.]/.test(text[i]))i++;type='number';}
  else if(/[a-zA-Z_]/.test(ch)){i++;while(i<n&&/[a-zA-Z_0-9]/.test(text[i]))i++;if(keywords.has(text.slice(start,i)))type='keyword';}
  else if(c&&ch==='#'){i++;while(i<n&&text[i]!=='\n')i++;type='directive';}
  else i++;
  if(type)result.push([start,i,type]);
 }
 return {tokens:result,tokenLimited:i<n};
}
function analyze(text,kind,preview=false){
 if(typeof text!=='string'||!['c','h','json'].includes(kind))throw Error('Invalid analysis request');
 let diagnostic=kind==='json'?'JSON 语法检查中…':'原文编辑；语法着色仅辅助阅读，不执行或编译代码。';
 if(kind==='json'){
  if(text.length>JSON_LIMIT)diagnostic='JSON 超过 1 Mi 字符，已跳过语法检查；可照常编辑和保存。';
  else try{JSON.parse(text);diagnostic='JSON 语法有效（不检查字段含义或重复键）。';}catch(e){const message=String(e.message);const position=message.match(/position (\d+)/i);let where='';if(position){const at=Math.min(text.length,Number(position[1]));let line=1,column=1;for(let i=0;i<at;i++){if(text[i]==='\n'){line++;column=1;}else column++;}where=`第 ${line} 行，第 ${column} 列附近`;}else if(/end of JSON/i.test(message))where='文档末尾附近';diagnostic='JSON 语法未通过'+(where?'：'+where:'')+'。可继续编辑并保存，不自动格式化。';}
 }
 if(!preview)return {diagnostic};
 if(text.length>PREVIEW_LIMIT)return {diagnostic,skipped:true,tokens:[]};
 return {diagnostic,...tokens(text,kind)};
}
return {analyze,PREVIEW_LIMIT,JSON_LIMIT,TOKEN_LIMIT};
});
