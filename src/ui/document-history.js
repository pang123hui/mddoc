/* Shared Markdown history. Only text deltas are retained, never inactive editor DOM. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MdDocHistory=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 function detachedSlice(text,start,end){
  const length=end-start;
  // V8 can retain an entire document behind a small sliced string. Copy only
  // bounded deltas from large parents; full-document edits stay on the fast path.
  // Index UTF-16 code units (not code points) to preserve lone/split surrogates.
  if(text.length<65536||length<13||length>4096||length*8>text.length)return text.slice(start,end);
  const units=new Array(length);for(let i=0;i<length;i++)units[i]=text[start+i];
  return units.join('');
 }
 function change(before,after){
  let start=0,end=before.length,tail=after.length;const chunk=8192;
  // Compare unchanged blocks in native string code. Only the two boundary blocks
  // need JS character reads; scanning every character stalls multi-MiB typing.
  // All offsets remain UTF-16 code units, exactly matching textarea selections.
  while(start+chunk<=end&&start+chunk<=tail&&before.slice(start,start+chunk)===after.slice(start,start+chunk))start+=chunk;
  while(start<end&&start<tail&&before[start]===after[start])start++;
  while(end-start>=chunk&&tail-start>=chunk&&before.slice(end-chunk,end)===after.slice(tail-chunk,tail)){end-=chunk;tail-=chunk;}
  while(end>start&&tail>start&&before[end-1]===after[tail-1]){end--;tail--;}
  return {start,removed:detachedSlice(before,start,end),inserted:detachedSlice(after,start,tail)};
 }
 function create(text='',options={}){
  let value=text,undo=[],redo=[],bytes=0,lastTime=0,selection=null,trimmed=false;
  const maxEntries=options.maxEntries||200,maxBytes=options.maxBytes||8*1024*1024;
  const size=e=>2*(e.removed.length+e.inserted.length)+128;
  function trim(){while(undo.length>maxEntries||(bytes>maxBytes&&undo.length>1)){bytes-=size(undo.shift());trimmed=true;}}
  function record(next,view,group=false,knownDelta=null){if(next===value){selection=view||selection;return false;}
   let delta=null;
   if(knownDelta&&Number.isInteger(knownDelta.start)&&typeof knownDelta.removed==='string'&&typeof knownDelta.inserted==='string'){
    const s=knownDelta.start,rLen=knownDelta.removed.length,iLen=knownDelta.inserted.length;
    if(
     s>=0&&
     s+rLen<=value.length&&
     value.length-rLen+iLen===next.length&&
     value.slice(s,s+rLen)===knownDelta.removed&&
     next.slice(s,s+iLen)===knownDelta.inserted&&
     value.slice(0,s)===next.slice(0,s)&&
     value.slice(s+rLen)===next.slice(s+iLen)
    ){
     delta={start:s,removed:detachedSlice(value,s,s+rLen),inserted:detachedSlice(next,s,s+iLen)};
    }
   }
   if(!delta)delta=change(value,next);
   const now=Date.now(),previous=undo[undo.length-1];
   // Coalesce adjacent insertion only. Replacement/paste/deletion stay explicit transactions.
   if(group&&previous&&now-lastTime<600&&!delta.removed&&!previous.removed&&delta.inserted.length<64&&previous.inserted.length<4096&&delta.start===previous.start+previous.inserted.length){bytes-=size(previous);previous.inserted+=delta.inserted;previous.after=view;bytes+=size(previous);}else{const entry={...delta,before:selection,after:view};undo.push(entry);bytes+=size(entry);}
   for(const entry of redo)bytes-=size(entry);redo=[];value=next;selection=view||selection;lastTime=group?now:0;trim();return true;
  }
  function step(from,to,back){const e=from.pop();lastTime=0;if(!e)return null;const remove=back?e.inserted:e.removed,insert=back?e.removed:e.inserted;value=value.slice(0,e.start)+insert+value.slice(e.start+remove.length);to.push(e);selection=(back?e.before:e.after)||{mode:'source',start:e.start,end:e.start};return {text:value,selection};}
  return {get text(){return value;},record,undo:()=>step(undo,redo,true),redo:()=>step(redo,undo,false),boundary:()=>{lastTime=0;},select:view=>{selection=view;},get canUndo(){return undo.length>0;},get canRedo(){return redo.length>0;},get stats(){return {undo:undo.length,redo:redo.length,bytes,trimmed,maxBytes,maxEntries};}};
 }
 return {create,change};
});
