(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MdDocViewportLayout=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const CLASS_NAME='mddoc-viewport-layout',DEFAULT_THRESHOLD=400000;
 function create(element,{threshold=DEFAULT_THRESHOLD}={}){
  if(!element?.classList||!Number.isSafeInteger(threshold)||threshold<0)throw Error('Invalid viewport layout target or threshold.');
  const view=element.ownerDocument?.defaultView,css=view?.CSS;
  const supported=!!(css?.supports('content-visibility','auto')&&css.supports('contain-intrinsic-block-size','auto 160px'));
  let enabled=false,suspended=false,frame=0,destroyed=false,contextStyle=null,contextRule="",restoreFrame=0,anchorFrame=0,cachedAnchor=null;
  const CONTEXT_RADIUS=32;
  function clearContext(){contextRule="";if(contextStyle)contextStyle.textContent="";}
  function context(nodes){
   const selection=view.getSelection?.();if(!nodes){if(!selection?.focusNode)return;nodes=[selection.anchorNode,selection.focusNode];}
   const windows=[];
   for(const node of nodes){
    let top=node?.nodeType===1?node:node?.parentElement;
    while(top&&top.parentElement!==element)top=top.parentElement;
    if(!top)continue;
    const index=Array.prototype.indexOf.call(element.children,top)+1;if(index<1)continue;
    const start=Math.max(1,index-CONTEXT_RADIUS),end=index+CONTEXT_RADIUS;
    windows.push(`:nth-child(n+${start}):nth-child(-n+${end})`);
   }
   const selector=[...new Set(windows)].map(w=>`#editor .${CLASS_NAME} > ${w}`).join(",");
   const rule=selector?`${selector}{content-visibility:visible!important}`:"";
   if(rule===contextRule)return;
   if(!contextStyle){contextStyle=element.ownerDocument.createElement("style");element.ownerDocument.head.append(contextStyle);}
   contextRule=rule;contextStyle.textContent=rule;
   // This stylesheet is outside the editable DOM: selection and the exact HTML
   // serialization cache are unchanged. Only bounded neighboring blocks resolve.
   void element.scrollHeight;
  }
  const apply=()=>element.classList.toggle(CLASS_NAME,enabled&&!suspended&&!destroyed);
  function cancel(){if(frame)view.cancelAnimationFrame(frame);frame=0;}
  function cancelRestore(){if(restoreFrame)view.cancelAnimationFrame(restoreFrame);restoreFrame=0;}
  function update(characters){if(!Number.isSafeInteger(characters)||characters<0)throw Error('Invalid document length.');const next=!destroyed&&supported&&characters>threshold;if(next===enabled)return;enabled=next;if(!enabled){cancel();cancelRestore();suspended=false;clearContext();cachedAnchor=null;if(anchorFrame)view.cancelAnimationFrame(anchorFrame);anchorFrame=0;}apply();}
  function reset(characters){cancel();cancelRestore();if(anchorFrame)view.cancelAnimationFrame(anchorFrame);anchorFrame=0;cachedAnchor=null;clearContext();suspended=false;update(characters);apply();}
  function revealCaret(key){
   if(destroyed||!enabled||key==='a'||key==='A'||element.ownerDocument.activeElement!==element)return;
   const selection=view.getSelection?.();if(!selection?.focusNode||!element.contains(selection.focusNode))return;
   if(key==='End')element.scrollTop=element.scrollHeight;
   else if(key==='Home')element.scrollTop=0;
   try{
    const range=element.ownerDocument.createRange();range.setStart(selection.focusNode,selection.focusOffset);range.collapse(true);
    let rect=range.getBoundingClientRect();
    // Empty preformatted lines can have a zero collapsed rect in Chromium.
    // Read the existing LF line box without changing the actual selection.
    if(!rect.height&&selection.focusNode.nodeType===3&&selection.focusNode.data[selection.focusOffset]==='\n'&&selection.focusNode.parentElement?.closest('pre.vditor-ir__marker--pre')){
     const line=range.cloneRange();line.setEnd(selection.focusNode,selection.focusOffset+1);rect=line.getBoundingClientRect();
    }
    const box=element.getBoundingClientRect();
    if(rect.height){if(rect.bottom>box.bottom-8)element.scrollTop+=rect.bottom-box.bottom+8;else if(rect.top<box.top+8)element.scrollTop+=rect.top-box.top-8;}
   }catch{}
  }
  // Explicit tab transitions may read one visible block. Typing/history capture
  // never calls this: no whole-document scan or per-key forced layout is added.
  // Copy the short edges so a sliced-string backing store cannot retain a huge block.
  function signature(block){const text=block.textContent||"";const copy=s=>s.split('').join('');return [block.tagName,text.length,copy(text.slice(0,64)),copy(text.slice(-64))];}
  function scheduleCapture(){if(!enabled||destroyed||anchorFrame)return;anchorFrame=view.requestAnimationFrame(()=>{anchorFrame=0;capture();});}
  function cached(){if(!enabled||destroyed)return null;const a=cachedAnchor;return a&&element.children[a.data.index]===a.block?{...a.data}:null;}
  function capture(){
   if(!enabled||destroyed)return null;
   const box=element.getBoundingClientRect();if(!box.width||!box.height)return null;
   for(const x of [.5,.25,.75]){
    let block=element.ownerDocument.elementFromPoint(box.left+box.width*x,box.top+box.height*.5);
    while(block&&block.parentElement!==element)block=block.parentElement;
    if(!block)continue;
    const index=Array.prototype.indexOf.call(element.children,block);
    if(index>=0){const data={index,offset:block.getBoundingClientRect().top-box.top,signature:signature(block)};cachedAnchor={block,data};return {...data};}
   }
   cachedAnchor=null;return null;
  }
  function restore(anchor){
   cancelRestore();if(!enabled||destroyed)return false;
   let block=Number.isSafeInteger(anchor?.index)&&anchor.index>=0&&Number.isFinite(anchor.offset)?element.children[anchor.index]:null;
   if(block&&(!Array.isArray(anchor.signature)||JSON.stringify(signature(block))!==JSON.stringify(anchor.signature)))block=null;
   if(block)context([block]);else context();
   const adjust=()=>{
    if(destroyed||!enabled)return;
    if(block?.parentElement===element)element.scrollTop+=block.getBoundingClientRect().top-element.getBoundingClientRect().top-anchor.offset;
    else revealCaret('');
   };
   adjust();restoreFrame=view.requestAnimationFrame(()=>{restoreFrame=0;adjust();});return true;
  }
  function interaction(){cancelRestore();cancel();if(suspended){suspended=false;apply();}}
  function navigation(event){
   cancelRestore();
   if(frame){cancel();if(suspended){context();suspended=false;apply();revealCaret('');}}
   if(!enabled||event.isComposing||event.defaultPrevented||(element.ownerDocument.activeElement&&element.ownerDocument.activeElement!==element))return;
   const key=event.key,modified=event.ctrlKey||event.metaKey,wholeDocument=modified&&['a','A'].includes(key),boundary=modified&&['Home','End'].includes(key);
   if(boundary){context([view.getSelection?.()?.anchorNode,key==='End'?element.lastElementChild:element.firstElementChild]);frame=view.requestAnimationFrame(()=>{frame=view.requestAnimationFrame(()=>{frame=0;revealCaret(key);frame=view.requestAnimationFrame(()=>{frame=0;revealCaret(key);});});});return;}
   if(!wholeDocument){
    if(["PageUp","PageDown"].includes(key)||((event.ctrlKey||event.metaKey)&&["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(key)))context();
    if(["PageUp","PageDown"].includes(key)){cancel();frame=view.requestAnimationFrame(()=>{frame=view.requestAnimationFrame(()=>{frame=0;revealCaret(key);});});}
    return;
   }
   // Whole-document selection retains the conservative complete-geometry path.
   cancel();suspended=true;apply();void element.scrollHeight;
   frame=view.requestAnimationFrame(()=>{frame=view.requestAnimationFrame(()=>{frame=0;context();suspended=false;apply();revealCaret(key);frame=view.requestAnimationFrame(()=>{frame=0;revealCaret(key);});});});
  }
  element.addEventListener('keydown',navigation,true);
  element.addEventListener('wheel',interaction,{passive:true});element.addEventListener('pointerdown',interaction,true);
  element.addEventListener('scroll',scheduleCapture,{passive:true});element.ownerDocument.addEventListener?.('selectionchange',scheduleCapture);
  element.ownerDocument.addEventListener?.('pointerdown',interaction,true);element.ownerDocument.addEventListener?.('wheel',interaction,{capture:true,passive:true});element.ownerDocument.addEventListener?.('keydown',cancelRestore,true);
  return {update,reset,capture,cached,scheduleCapture,restore,get enabled(){return enabled;},get suspended(){return suspended;},supported,threshold,destroy(){cancel();cancelRestore();if(anchorFrame)view.cancelAnimationFrame(anchorFrame);anchorFrame=0;cachedAnchor=null;contextStyle?.remove();contextStyle=null;contextRule="";destroyed=true;enabled=false;suspended=false;element.removeEventListener('keydown',navigation,true);element.removeEventListener('wheel',interaction);element.removeEventListener('pointerdown',interaction,true);element.removeEventListener('scroll',scheduleCapture);element.ownerDocument.removeEventListener?.('selectionchange',scheduleCapture);element.ownerDocument.removeEventListener?.('pointerdown',interaction,true);element.ownerDocument.removeEventListener?.('wheel',interaction,true);element.ownerDocument.removeEventListener?.('keydown',cancelRestore,true);element.classList.remove(CLASS_NAME);}};
 }
 return {create,CLASS_NAME,DEFAULT_THRESHOLD};
});
