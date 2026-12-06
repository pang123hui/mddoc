/* One exact HTML-to-Markdown result per active Lute instance. No hash collisions,
   semantic guessing, per-tab DOM retention, or lost MutationObserver records. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MdDocSerializationCache=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const installed=new WeakMap();
 function install(lute,options={}){
  if(installed.has(lute))return installed.get(lute);
  if(!lute||typeof lute.VditorIRDOM2Md!=='function')throw Error('A Lute IR serializer is required.');
  const maxCharacters=options.maxCharacters??16*1024*1024;
  if(!Number.isSafeInteger(maxCharacters)||maxCharacters<0)throw Error('Invalid serialization cache limit.');
  const original=lute.VditorIRDOM2Md;
  let input=null,output=null,valid=false,hits=0,misses=0,bypassDepth=0;
  function invalidate(){input=null;output=null;valid=false;}
  // A synchronous line-baseline pass owns its own bounded fragment cache.
  // It must not evict the existing exact full-document entry. Invalidations
  // still apply immediately, including on any failure; never restore an entry.
  function withoutCaching(callback){
   bypassDepth++;
   try{return callback();}catch(error){invalidate();throw error;}finally{bypassDepth--;}
  }
  lute.VditorIRDOM2Md=function(html){
   if(bypassDepth){
    try{return original.apply(this,arguments);}catch(error){invalidate();throw error;}
   }
   if(arguments.length===1&&typeof html==='string'&&valid&&html===input){hits++;return output;}
   misses++;invalidate();
   const result=original.apply(this,arguments);
   if(arguments.length===1&&typeof html==='string'&&typeof result==='string'&&html.length+result.length<=maxCharacters){input=html;output=result;valid=true;}
   return result;
  };
  // Configuration (including relative link bases) is part of serialization input.
  // Invalidate before the setter, including when it throws after partial changes.
  for(const key of Object.keys(lute))if(/^(Set|Put)/.test(key)&&typeof lute[key]==='function'){
   const setter=lute[key];lute[key]=function(){invalidate();return setter.apply(this,arguments);};
  }
  const api={invalidate,withoutCaching,get stats(){return {hits,misses,cachedCharacters:(input?.length||0)+(output?.length||0),cachedInputCharacters:input?.length||0,cachedOutputCharacters:output?.length||0,maxCharacters};}};
  installed.set(lute,api);return api;
 }
 return {install};
});
