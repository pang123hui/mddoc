'use strict';
const crypto=require('node:crypto');
const expectedSha256='aac93a3647a200b324dbb40734c173893205fe2ed7330336dd376582d33a04cd';
const originalLoader='i=function(e,t){return new Promise((function(n,r){if(document.getElementById(t))return n(!0),!1;var i=document.createElement("script");i.src=e,i.async=!0,document.head.appendChild(i),i.onerror=function(e){r(e)},i.onload=function(){if(document.getElementById(t))return i.remove(),n(!0),!1;i.id=t,n(!0)}}))}';
// Retain upstream's loaded-script ID contract, but share one in-flight Promise.
// Setting the ID before load would wrongly tell callers the library is ready.
function createScriptLoader(document){
 const pending=new Map();
 return function(path,id){
  if(document.getElementById(id))return Promise.resolve(true);
  const key=JSON.stringify([id,path]);
  if(pending.has(key))return pending.get(key);
  let resolve,reject;
  const promise=new Promise((done,fail)=>{resolve=done;reject=fail;});
  pending.set(key,promise);
  let script;
  const clear=()=>{pending.delete(key);if(script){script.onload=null;script.onerror=null;}};
  const fail=error=>{clear();if(script)script.remove();reject(error);};
  try{
   script=document.createElement('script');script.src=path;script.async=true;
   script.onload=()=>{if(document.getElementById(id))script.remove();else script.id=id;clear();resolve(true);};
   script.onerror=fail;document.head.appendChild(script);
  }catch(error){fail(error);}
  return promise;
 };
}
function patchVditorLoader(bytes){
 if(crypto.createHash('sha256').update(bytes).digest('hex')!==expectedSha256)throw Error('Vditor loader input changed; review the in-flight load patch before building.');
 const source=bytes.toString('utf8');
 if(source.split(originalLoader).length!==2)throw Error('Vditor loader patch must match exactly once.');
 return source.replace(originalLoader,'i=('+createScriptLoader.toString()+')(document)');
}
module.exports={patchVditorLoader,createScriptLoader,expectedSha256};
