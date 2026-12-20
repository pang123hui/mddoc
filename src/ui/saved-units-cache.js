/* Bounded saved comparison snapshots. Never retain live DOM, geometry or history. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MdDocSavedUnitsCache=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 function create({maxEntries=8,maxOwners=4,maxCharacters=2*1024*1024,maxUnits=12000}={}){
  for(const value of [maxEntries,maxOwners,maxCharacters,maxUnits])if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid saved-unit cache limit.');
  const entries=new Map();let characters=0,unitCount=0,hits=0,misses=0;
  const key=(owner,kind)=>JSON.stringify([owner,kind]);
  function remove(k){const e=entries.get(k);if(e){characters-=e.characters;unitCount-=e.units.length;entries.delete(k);}}
  function forget(owner){for(const [k,e]of entries)if(e.owner===owner)remove(k);}
  function clear(){entries.clear();characters=0;unitCount=0;}
  function valid(owner,raw,canonical,context,kind){return typeof owner==='string'&&owner.length>0&&typeof raw==='string'&&typeof canonical==='string'&&typeof context==='string'&&(kind==='live'||kind==='detached');}
  function invalidateChanged(owner,raw,canonical,context){
   for(const e of entries.values())if(e.owner===owner&&(e.raw!==raw||e.canonical!==canonical||e.context!==context)){forget(owner);break;}
  }
  function get(owner,raw,canonical,context,kind){
   if(!valid(owner,raw,canonical,context,kind))return undefined;
   invalidateChanged(owner,raw,canonical,context);
   const k=key(owner,kind),e=entries.get(k);if(!e){misses++;return undefined;}
   entries.delete(k);entries.set(k,e);hits++;return e.units;
  }
  function put(owner,raw,canonical,context,kind,units){
   if(!valid(owner,raw,canonical,context,kind)||!Array.isArray(units))return undefined;
   let size=owner.length+raw.length+canonical.length+context.length+kind.length;
   for(const u of units){if(!u||['key','text','shape'].some(k=>typeof u[k]!=='string'))throw Error('Saved-unit snapshots must contain strings.');size+=u.key.length+u.text.length+u.shape.length;}
   if(!maxEntries||!maxOwners||size>maxCharacters||units.length>maxUnits)return undefined;
   invalidateChanged(owner,raw,canonical,context);const k=key(owner,kind);remove(k);
   while(entries.size&&(entries.size>=maxEntries||characters+size>maxCharacters||unitCount+units.length>maxUnits))remove(entries.keys().next().value);
   while(new Set([...entries.values()].map(e=>e.owner).concat(owner)).size>maxOwners)forget(entries.values().next().value.owner);
   const snapshot=Object.freeze(units.map(({key,text,shape})=>Object.freeze({key,text,shape})));
   entries.set(k,{owner,raw,canonical,context,units:snapshot,characters:size});characters+=size;unitCount+=snapshot.length;return snapshot;
  }
  return {get,put,forget,clear,get stats(){return {entries:entries.size,owners:new Set([...entries.values()].map(e=>e.owner)).size,characters,units:unitCount,hits,misses,maxEntries,maxOwners,maxCharacters,maxUnits};}};
 }
 // Vditor also calls setters during paste and ToC rendering. LinkBase is a
 // reversible context partition. Pinned Lute SetToC only assigns the two ToC
 // booleans; Vditor repeats the same value while hydrating. Only that known
 // idempotent call preserves entries; changed/unusual ToC and other setters clear.
 function watch(lute,cache,initialLinkBase,initialToC,onInvalidate){
  let context=typeof initialLinkBase==='string'?initialLinkBase:null,epoch=0,toc=typeof initialToC==='boolean'?initialToC:null;
  const notify=()=>{if(typeof onInvalidate==='function'){try{onInvalidate();}catch{}}};
  for(const name of Object.keys(lute))if(/^(Set|Put)/.test(name)&&typeof lute[name]==='function'){
   const original=lute[name];lute[name]=function(...args){
    epoch++;
    const base=name==='SetLinkBase'&&args.length===1&&typeof args[0]==='string';
    const sameToC=name==='SetToC'&&args.length===1&&typeof args[0]==='boolean'&&args[0]===toc;
    if(!base&&!sameToC){cache.clear();notify();}
    try{const result=Reflect.apply(original,this,args);if(name==='SetLinkBase'){context=base?args[0]:null;}if(name==='SetToC')toc=args.length===1&&typeof args[0]==='boolean'?args[0]:null;return result;}
    catch(error){context=null;toc=null;cache.clear();notify();throw error;}
   };
  }
  const getContext=()=>context;Object.defineProperty(getContext,'epoch',{get:()=>epoch});return getContext;
 }
 return {create,watch};
});
