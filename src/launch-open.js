'use strict';
// Only native process arguments enter this queue. No renderer-supplied paths.
const path=require('node:path');
const MAX_PENDING=40;
function validFile(file,paths=path){return typeof file==='string'&&file.length<=32768&&!file.includes('\0')&&paths.isAbsolute(file)&&(paths.sep!=='\\'||/^[a-z]:[\\/]/i.test(file))&&!/^[\\/]{2}/.test(file)&&/\.(md|markdown|mdown|txt|c|h|json)$/i.test(file)&&!file.slice(paths.parse(file).root.length).includes(':');}
function parseLaunchFiles(argv,cwd,packaged,paths=path){
 if(!Array.isArray(argv)||typeof cwd!=='string'||!paths.isAbsolute(cwd))return [];
 return argv.slice(packaged?1:2).filter(arg=>typeof arg==='string'&&!arg.startsWith('-')&&arg.length<=32768&&!arg.includes('\0')&&/\.(md|markdown|mdown|txt|c|h|json)$/i.test(arg)).map(arg=>paths.resolve(cwd,arg)).filter(file=>validFile(file,paths));
}
function secondLaunchFiles(argv,cwd,packaged,data,paths=path){
 // Electron may reorder native argv or add switches. Our explicit payload is authoritative,
 // including an empty list; older launchers without it use the event's working directory.
 if(data&&typeof data==='object'&&Object.prototype.hasOwnProperty.call(data,'mddocLaunch')){
  if(data.mddocLaunch!==1||!Array.isArray(data.files))return [];
  return data.files.filter(file=>validFile(file,paths));
 }
 return parseLaunchFiles(argv,cwd,packaged,paths);
}
function createLaunchQueue(initial=[]){
 const pending=[];let overflow=false;
 function enqueue(files){for(const file of files){if(pending.length>=MAX_PENDING){overflow=true;break;}pending.push(file);}}
 enqueue(initial);
 return {enqueue,shift:()=>pending.shift(),hasPending:()=>pending.length>0||overflow,takeNotice(){const notice=overflow?'待打开文件超过 40 份，超出部分未接收；请处理当前标签后重新打开。':'';overflow=false;return notice;}};
}
module.exports={parseLaunchFiles,secondLaunchFiles,createLaunchQueue,MAX_PENDING};
