'use strict';
const fs=require('node:fs'),path=require('node:path');
const {inside}=require('./file-utils');
const MAX_LINK=4096,MAX_DEPTH=64;
const bad=()=>Error('仅支持当前 Git 工作区内的相对 Markdown / HTML 文件链接。');
const blocked=()=>Error('链接目标越出 Git 工作区，或经过不受支持的路径。');
function inspect(target){
 try{return fs.lstatSync(target);}catch(error){if(error.code==='ENOENT'||error.code==='ENOTDIR')return null;throw error;}
}
function checkout(source){
 let dir=path.dirname(source);
 for(let depth=0;depth<MAX_DEPTH;depth++){
  const marker=inspect(path.join(dir,'.git'));
  if(marker){
   if(marker.isSymbolicLink()||!(marker.isDirectory()||marker.isFile()))throw blocked();
   return dir;
  }
  const parent=path.dirname(dir);if(parent===dir)break;dir=parent;
 }
 throw Error('找不到当前文档所属的 Git 工作区，未打开本地链接。');
}
function relativeParts(href){
 if(typeof href!=='string'||!href||href.length>MAX_LINK||/[\\:?#]/.test(href))throw bad();
 const encoded=href.split('/');
 if(encoded.length>MAX_DEPTH)throw bad();
 return encoded.map(raw=>{
  let name;try{name=decodeURIComponent(raw);}catch{throw bad();}
  if(name==='.'||name==='..')return name;
  if(!name||/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]/.test(name)||/[ .]$/.test(name)||/^\.git$/i.test(name)
   ||/^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])$/i.test(name.split('.')[0].trimEnd()))throw bad();
  return name;
 });
}
function resolveLocalLink(source,href){
 const parts=relativeParts(href),extension=path.extname(parts.at(-1)).toLowerCase();
 const kind=/^\.md(?:own|arkdown)?$/.test(extension)?'markdown':/^\.html?$/.test(extension)?'html':null;
 if(!kind)throw bad();
 if(typeof source!=='string'||!(process.platform==='win32'?/^[A-Z]:[\\/]/i.test(source):path.isAbsolute(source)))throw Error('请先打开 Git 工作区中的本地 Markdown 文档。');
 const sourceStat=inspect(source);
 if(!sourceStat?.isFile()||sourceStat.isSymbolicLink())throw blocked();
 const realSource=fs.realpathSync.native(source);
 if(path.relative(source,realSource)!=='')throw blocked();
 const root=checkout(realSource);
 const names=path.relative(root,path.dirname(realSource)).split(path.sep).filter(Boolean);
 // Validate lexical ancestry before filesystem probes or following an alternative path.
 for(const part of parts){
  if(part==='.')continue;
  if(part==='..'){if(!names.length)throw blocked();names.pop();}
  else names.push(part);
 }
 if(names.some(name=>name.toLowerCase()==='.git'))throw blocked();
 let target=root;
 for(const [index,name] of names.entries()){
  target=path.join(target,name);
  const item=inspect(target);
  if(!item)throw Error('找不到链接目标，请检查相对路径。');
  if(item.isSymbolicLink())throw blocked();
  if(index===names.length-1){
   if(!item.isFile()||item.nlink!==1)throw blocked();
  }else if(!item.isDirectory()||inspect(path.join(target,'.git')))throw blocked();
 }
 const realTarget=fs.realpathSync.native(target);
 if(!inside(root,realTarget)||path.relative(target,realTarget)!==''||path.extname(realTarget).toLowerCase()!==extension)throw blocked();
 return {target:realTarget,kind};
}
module.exports={resolveLocalLink};
