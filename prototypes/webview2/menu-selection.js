'use strict';
// No clipboard or CDP API is exposed to the page. These functions only validate
// selection state for a host-issued, single-use native Select All action.
(() => {
 let pending,keyboardCandidate;const MaxText=12*1024*1024,MaxMarkup=24*1024*1024,MaxNodes=200000;
 function limit(){window.toast?.('选区超过 12 MiB 文本、24 MiB 标记或 200000 个节点的限制。未复制或剪切任何内容。',true);return null;}
 function eligible() {
  if(loading||operation||!documentState||document.querySelector('dialog[open]'))return null;
  const el=document.activeElement,rich=editor?.vditor?.ir?.element;
  if(!el||!el.isConnected||el.getClientRects().length===0)return null;
  if(el===$('#source'))return sourceMode&&!el.readOnly&&!el.disabled?el:null;
  if(el===rich)return !sourceMode&&rich.getAttribute('contenteditable')==='true'?el:null;
  if(el.id==='document-search-query'||el.id==='document-search-replacement')return !el.readOnly&&!el.disabled?el:null;
  return null;
 }
 function selection(el) {
  if('selectionStart' in el)return {start:el.selectionStart,end:el.selectionEnd,direction:el.selectionDirection,value:el.value};
  const sel=getSelection();if(!sel||sel.rangeCount!==1)return null;const r=sel.getRangeAt(0);
  if(!el.contains(r.startContainer)||!el.contains(r.endContainer))return null;
  const fragment=r.cloneContents();if(fragment.querySelectorAll('*').length>MaxNodes||fragment.textContent.length>MaxText)return limit();
  const container=document.createElement('div');container.append(fragment);if(container.innerHTML.length>MaxMarkup)return limit();
  return {html:container.innerHTML,range:r.cloneRange(),anchor:sel.anchorNode,anchorOffset:sel.anchorOffset,focus:sel.focusNode,focusOffset:sel.focusOffset};
 }
 function valid(token) {
  const state=pending;if(!state||state.token!==token||performance.now()>state.expires||state.doc!==documentState||state.revision!==editRevision||state.mode!==sourceMode||eligible()!==state.el)return null;
  const now=selection(state.el),old=state.selected;if(!now)return null;
  if(old.range){if(now.html!==old.html||now.anchor!==old.anchor||now.anchorOffset!==old.anchorOffset||now.focus!==old.focus||now.focusOffset!==old.focusOffset)return null;}
  else if(now.start!==old.start||now.end!==old.end||now.direction!==old.direction||now.value!==old.value)return null;
  return state;
 }
 function focus(state){state.el.focus({preventScroll:true});return document.activeElement===state.el&&document.hasFocus();}
 function snapshot(token){const el=eligible();if(!el)return null;const selected=selection(el);if(!selected)return null;return {token,el,selected,doc:documentState,revision:editRevision,mode:sourceMode,expires:performance.now()+10000};}
 window.addEventListener('keydown',e=>{
  const cut=(!e.altKey&&!e.metaKey&&e.ctrlKey&&!e.shiftKey&&e.key.toLowerCase()==='x')||(!e.altKey&&!e.metaKey&&!e.ctrlKey&&e.shiftKey&&e.key==='Delete');
  if(!cut)return;e.preventDefault();e.stopImmediatePropagation();keyboardCandidate=null;
  if(!e.isTrusted||e.repeat||e.isComposing)return;
  keyboardCandidate=snapshot('keyboard');if(keyboardCandidate)keyboardCandidate.expires=performance.now()+500;
 },true);
 // Ordinary browser paste supplies the user's data; this does not read the OS clipboard.
 // Preserve image/HTML/RTF routes unchanged. Rich plain-text parity is a separate stage.
 window.addEventListener('paste',event=>{
  const data=event.clipboardData;if(!event.isTrusted||!data)return;
  const types=Array.from(data.types||[],x=>String(x).toLowerCase());
  if(!types.includes('text/plain')||types.some(x=>x!=='text/plain')||(data.files?.length||0)>0)return;
  const target=event.target,source=$('#source');
  const supported=target===source||target?.id==='document-search-query'||target?.id==='document-search-replacement';
  if(!supported)return;
  event.preventDefault();event.stopImmediatePropagation();
  if(pending&&performance.now()>pending.expires)pending=null;
  if(pending){window.toast?.('另一个选区操作尚未完成，未粘贴任何内容。',true);return;}
  try{
   const state=snapshot('browser-paste');if(!state||state.el!==target||!document.hasFocus())throw Error('粘贴目标当前不可编辑，未粘贴任何内容。');
   const text=data.getData('text/plain');
   // A browser-supplied snapshot is processed synchronously; no late event is replayed.
   pending=state;
   const budgets=tabs.map(t=>({id:t.id,bytes:t.utf8Bytes}));
   if(!window.prototypeSelectAll.commitPaste('browser-paste',text,budgets))throw Error('粘贴选区已改变，未粘贴任何内容。');
  }catch(error){pending=null;window.toast?.(error.message||String(error),true);}
 },true);
 // Browser/Vditor cut is never allowed to delete before a verified native write.
 window.addEventListener('cut',e=>{e.preventDefault();e.stopImmediatePropagation();},true);
 window.prototypeSelectAll=Object.freeze({
  prepareKeyboard(token){const candidate=keyboardCandidate;keyboardCandidate=null;pending=null;if(!candidate||typeof token!=='string'||!/^[a-f0-9]{32}$/.test(token))return false;candidate.token=token;pending=candidate;if(!valid(token)){pending=null;return false;}candidate.expires=performance.now()+10000;return true;},
  canPaste(token){const state=valid(token);return !!state&&!state.selected.range&&focus(state);},
  commitPaste(token,text,budgets){
   const state=valid(token);pending=null;if(!state||!focus(state)||typeof text!=='string')return false;
   if(state.selected.range)throw Error('纯文本粘贴仅支持 Markdown 源码和搜索框。请先切换到源码模式。');
   if(!text.length||text.includes('\0')||/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text)||new TextEncoder().encode(text).length>MaxText)throw Error('剪贴板文本无效或超过 12 MiB，未粘贴任何内容。');
   const input=state.el,old=state.selected,next=old.value.slice(0,old.start)+text+old.value.slice(old.end);
   if(next.includes('\0')||/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(next))throw Error('粘贴选区会截断 Unicode 字符或保留无效文本，未粘贴任何内容。');
   if(new TextEncoder().encode(next).length>MaxText)throw Error('粘贴后文本将超过 12 MiB 限制，未粘贴任何内容。');
   if(input.id==='document-search-query'||input.id==='document-search-replacement')return document.execCommand('insertText',false,text);
   if(!Array.isArray(budgets)||budgets.length>20||!budgets.some(x=>x.id===documentState.id)||new Set(budgets.map(x=>x.id)).size!==budgets.length)throw Error('无法取得文档容量快照，未粘贴任何内容。');
   let total=new TextEncoder().encode(next).length;for(const item of budgets){if(typeof item.id!=='string'||!Number.isSafeInteger(item.bytes)||item.bytes<0||item.bytes>MaxText)throw Error('文档容量快照无效，未粘贴任何内容。');if(item.id!==documentState.id){const cached=sessions.get(item.id);total+=Math.max(item.bytes,cached?new TextEncoder().encode(cached.history.text).length:0);}}
   if(total>24*1024*1024)throw Error('粘贴后将超过 24 MiB 会话容量限制，未粘贴任何内容。');
   session.history.boundary();session.history.select(captureSelection());input.setRangeText(text,old.start,old.end,'end');onInput();session.history.boundary();return true;
  },
  prepare(token){pending=null;if(typeof token!=='string'||!/^[a-f0-9]{32}$/.test(token))return false;const el=eligible();if(!el)return false;const selected=selection(el);if(!selected)return false;pending={token,el,selected,doc:documentState,revision:editRevision,mode:sourceMode,expires:performance.now()+10000};return true;},
  consume(token){const state=valid(token);pending=null;return !!state&&focus(state);},
  collect(token){
   const state=valid(token);if(!state||state.collected||!focus(state))return null;state.collected=true;
   let text;
   if(!state.selected.range)text=state.el.value.slice(state.selected.start,state.selected.end);
   else {
    const range=state.selected.range;if(range.collapsed)return null;
    // Reuse Vditor's own Markdown copy conversion, with an in-memory sink only.
    if(range.toString().length>MaxText)return limit();
    const fragment=range.cloneContents();if(fragment.querySelectorAll('*').length>MaxNodes)return limit();
    editor.vditor.ir.copy({stopPropagation(){},preventDefault(){},clipboardData:{setData(type,value){if(type==='text/plain')text=value;}}},editor.vditor);
   }
   if(typeof text!=='string'||!text.length||!valid(token))return null;
   if(text.length>MaxText||new TextEncoder().encode(text).length>MaxText)return limit();
   state.text=text;return {text};
  },
  cancel(token){if(pending?.token===token)pending=null;},
  commitCut(token){
   const state=valid(token);pending=null;if(!state||!state.collected||typeof state.text!=='string'||!focus(state))return false;
   const input=state.el,searchInput=input.id==='document-search-query'||input.id==='document-search-replacement';
   if(searchInput){return document.execCommand('delete',false);}
   // Nothing mutates text/history before the host's successful clipboard write.
   session.history.boundary();session.history.select(captureSelection());
   if(sourceMode){input.setRangeText('',state.selected.start,state.selected.end,'start');onInput();}
   else{editor.deleteValue();onInput();}
   session.history.boundary();return true;
  }
 });
})();
