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
function offsetToLineColumn(text,at){
 const clamped=Math.max(0,Math.min(text.length,at));
 let line=1,lineStart=0,pos=text.indexOf('\n',0);
 while(pos!==-1&&pos<clamped){line++;lineStart=pos+1;pos=text.indexOf('\n',lineStart);}
 return {line,column:clamped-lineStart+1,offset:clamped};
}
function locateJsonError(text){
 const n=text.length;let i=0;
 const ws=()=>{while(i<n){const c=text.charCodeAt(i);if(c===32||c===9||c===10||c===13)i++;else break;}};
 const fail=at=>{const err=new Error('json');err.at=at;throw err;};
 function parseString(){
  i++;
  while(i<n){
   const c=text.charCodeAt(i);
   if(c===34){i++;return;}
   if(c===92){
    i++;if(i>=n)fail(i);
    const esc=text[i];
    if('"\\/bfnrt'.includes(esc)){i++;continue;}
    if(esc==='u'){i++;for(let k=0;k<4;k++){if(i>=n||!/[0-9a-fA-F]/.test(text[i]))fail(i);i++;}continue;}
    fail(i);
   }
   if(c<32)fail(i);
   i++;
  }
  fail(n);
 }
 function parseNumber(){
  if(text[i]==='-')i++;
  if(i>=n)fail(i);
  if(text[i]==='0')i++;
  else if(text[i]>='1'&&text[i]<='9'){while(i<n&&text[i]>='0'&&text[i]<='9')i++;}
  else fail(i);
  if(text[i]==='.'){i++;if(i>=n||!(text[i]>='0'&&text[i]<='9'))fail(i);while(i<n&&text[i]>='0'&&text[i]<='9')i++;}
  if(text[i]==='e'||text[i]==='E'){i++;if(text[i]==='+'||text[i]==='-')i++;if(i>=n||!(text[i]>='0'&&text[i]<='9'))fail(i);while(i<n&&text[i]>='0'&&text[i]<='9')i++;}
 }
 function parseValue(depth){
  if(depth>512)fail(i);
  ws();if(i>=n)fail(i);
  const c=text[i];
  if(c==='"'){parseString();return;}
  if(c==='-'||(c>='0'&&c<='9')){parseNumber();return;}
  if(c==='{'){
   i++;ws();if(text[i]==='}'){i++;return;}
   while(true){
    ws();if(text[i]!=='"')fail(i);
    parseString();ws();if(text[i]!==':')fail(i);i++;
    parseValue(depth+1);ws();
    if(text[i]===','){i++;continue;}
    if(text[i]==='}'){i++;return;}
    fail(i);
   }
  }
  if(c==='['){
   i++;ws();if(text[i]===']'){i++;return;}
   while(true){
    parseValue(depth+1);ws();
    if(text[i]===','){i++;continue;}
    if(text[i]===']'){i++;return;}
    fail(i);
   }
  }
  if(text.startsWith('true',i)){i+=4;return;}
  if(text.startsWith('false',i)){i+=5;return;}
  if(text.startsWith('null',i)){i+=4;return;}
  fail(i);
 }
 try{parseValue(0);ws();if(i<n)fail(i);return null;}
 catch(err){return Number.isInteger(err?.at)?offsetToLineColumn(text,err.at):null;}
}
function analyze(text,kind,preview=false){
 if(typeof text!=='string'||!['c','h','json'].includes(kind))throw Error('Invalid analysis request');
 let diagnostic=kind==='json'?'JSON 语法检查中…':'原文编辑；语法着色仅辅助阅读，不执行或编译代码。',errorLocation=null;
 if(kind==='json'){
  if(text.length>JSON_LIMIT)diagnostic='JSON 超过 1 Mi 字符，已跳过语法检查；可照常编辑和保存。';
  else try{JSON.parse(text);diagnostic='JSON 语法有效（不检查字段含义或重复键）。';}catch(e){
   const message=String(e.message);
   let where='';
   errorLocation=locateJsonError(text);
   if(errorLocation){
    where=`第 ${errorLocation.line} 行，第 ${errorLocation.column} 列附近`;
   }else{
    const position=message.match(/at position (\d+)(?:\s*\(line \d+ column \d+\))?$/i);
    const lineCol=message.match(/at line (\d+) column (\d+)$/i);
    if(position){
     errorLocation=offsetToLineColumn(text,Number(position[1]));
     where=`第 ${errorLocation.line} 行，第 ${errorLocation.column} 列附近`;
    }else if(lineCol){
     const line=Math.max(1,Number(lineCol[1])),column=Math.max(1,Number(lineCol[2]));
     errorLocation={line,column};
     where=`第 ${line} 行，第 ${column} 列附近`;
    }else if(/end of JSON/i.test(message)){
     errorLocation=offsetToLineColumn(text,text.length);
     where='文档末尾附近';
    }
   }
   diagnostic='JSON 语法未通过'+(where?'：'+where:'')+'。可继续编辑并保存，不自动格式化。';
  }
 }
 if(!preview)return {diagnostic,...(errorLocation?{errorLocation}:{})};
 if(text.length>PREVIEW_LIMIT)return {diagnostic,skipped:true,tokens:[],...(errorLocation?{errorLocation}:{})};
 return {diagnostic,...(errorLocation?{errorLocation}:{}),...tokens(text,kind)};
}
return {analyze,PREVIEW_LIMIT,JSON_LIMIT,TOKEN_LIMIT};
});
