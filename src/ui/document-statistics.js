(function(root,factory){
 'use strict';
 if(typeof module==='object'&&module.exports)module.exports=factory();
 else root.MdDocStatistics=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 // Same non-whitespace Unicode code-point count as the former for-of loop.
 // A slice never splits a surrogate pair and never copies the document string.
 const whitespace=/\s/u;
 function scan(text,start,count,limit=65536,now=()=>performance.now(),budget=4){
  const deadline=now()+budget,end=Math.min(text.length,start+limit);
  let index=start,checked=0;
  while(index<end){
   const point=text.codePointAt(index);
   if(point<=0x7f ? !(point===0x20||(point>=0x09&&point<=0x0d)) : (point>=0x3001&&point<=0xfefe)||!whitespace.test(String.fromCodePoint(point)))count++;
   index+=point>0xffff?2:1;
   if(++checked%1024===0&&now()>=deadline)break;
  }
  return {index,count};
 }
 function create({publish,schedule=(fn,delay)=>setTimeout(fn,delay),unschedule=id=>clearTimeout(id),now=()=>performance.now(),limit=65536,budget=4,delay=120}){
  let timer=null,job=null,lastText=null,lastOwner=null,generation=0;
  function cancel(){
   generation++;
   if(timer!==null)unschedule(timer);
   timer=null;
   if(job)job.text=null;
   job=null;lastText=null;lastOwner=null;
  }
  function update(text,owner){
   if(text===lastText&&owner===lastOwner)return;
   cancel();lastText=text;lastOwner=owner;
   const active={text,index:0,count:0,generation};job=active;
   function step(){
    // Check before touching timer/state: even an already-queued obsolete callback
    // must not cancel or publish over its replacement.
    if(job!==active||active.generation!==generation)return;
    timer=null;
    const result=scan(active.text,active.index,active.count,limit,now,budget);
    active.index=result.index;active.count=result.count;
    if(active.index<active.text.length){timer=schedule(step,0);return;}
    job=null;active.text=null;
    publish(result.count,owner);
   }
   timer=schedule(step,delay);
  }
  // One active-document string reference, as before; no per-tab text/DOM cache.
  // cancel releases it, including any canceled callback's captured job text.
  return {update,cancel};
 }
 return {scan,create};
});
