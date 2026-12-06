(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MdDocTables=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const MAX_ROWS=32,MAX_COLUMNS=64,MAX_CHARS=256;
 function samples(length){if(length<=MAX_ROWS)return Array.from({length},(_,i)=>i);return Array.from({length:MAX_ROWS},(_,i)=>Math.round(i*(length-1)/(MAX_ROWS-1)));}
 function contentWidth(value){let width=0;for(const char of String(value||'').slice(0,MAX_CHARS)){if(char==='\n')continue;width+=char.codePointAt(0)>255?1.7:1;}return width;}
 function textWidth(value){return Math.min(48,Math.max(6,contentWidth(value)));}
 function profile(rows){
  const chosen=samples(rows.length),count=Math.min(MAX_COLUMNS,Math.max(0,...chosen.map(i=>rows[i].length)));if(!count)return {widths:[],widthEm:0};
  const sums=Array(count).fill(0),max=Array(count).fill(6),seen=Array(count).fill(0);
  for(const i of chosen)for(let col=0;col<count;col++){const natural=contentWidth(rows[i][col]),size=Math.min(48,Math.max(6,natural));sums[col]+=size;max[col]=Math.max(max[col],size);seen[col]++;}
  const weights=max.map((value,i)=>Math.max(7,value*.65+(sums[i]/Math.max(1,seen[i]))*.35));
  const total=weights.reduce((a,b)=>a+b,0),widths=weights.map(value=>value/total*100);
  // Keep the existing column ratios. Estimate a natural total width in font
  // units, including cell padding, without canvas/DOM geometry or resize work.
  // Every text table has a content-based ceiling. One long cell must not
  // switch the entire table to unbounded viewport-filling width.
  const widthEm=Math.ceil(Math.max(...max.map((value,i)=>(value*.6+2)*100/widths[i]))*10)/10;
  return {widths,widthEm};
 }
 function widths(rows){return profile(rows).widths;}
 function cellText(cell){
  const walker=cell.ownerDocument.createTreeWalker(cell,4);let node,text='',visited=0;
  while((node=walker.nextNode())&&text.length<MAX_CHARS&&visited++<256){
   const excluded=node.parentElement?.closest('.vditor-ir__marker,[data-type$="-marker"],.vditor-copy,.vditor-ir__preview');
   if(excluded&&cell.contains(excluded))continue;
   text+=node.data.slice(0,MAX_CHARS-text.length);
  }
  return text;
 }
 function layout(table){
  const rows=table.rows;if(!rows?.length)return false;const first=rows[0],chosen=samples(rows.length);
  // Complex pasted HTML is left to native auto layout rather than guessing spans.
  if(chosen.some(i=>rows[i].cells.length>MAX_COLUMNS||Array.from(rows[i].cells).some(cell=>cell.colSpan!==1||cell.rowSpan!==1))){
   table.style.removeProperty('--mddoc-table-width');
   if(table.dataset.mddocLayout==='content')for(const cell of first.cells)cell.style.removeProperty('width');
   if(table.dataset.mddocLayout!=='auto')table.dataset.mddocLayout='auto';return false;
  }
  const values=chosen.map(i=>Array.from(rows[i].cells,cellText));
  const result=profile(values),sizes=result.widths;let changed=false;
  const width=result.widthEm+'em';if(table.style.getPropertyValue('--mddoc-table-width')!==width){table.style.setProperty('--mddoc-table-width',width);changed=true;}
  for(let i=0;i<first.cells.length;i++){const value=Number(sizes[i].toFixed(4))+'%';if(first.cells[i].style.width!==value){first.cells[i].style.width=value;changed=true;}}
  if(table.dataset.mddocLayout!=='content')table.dataset.mddocLayout='content';return changed;
 }
 function apply(scope){let changed=0;for(const table of scope.querySelectorAll('table'))if(layout(table))changed++;return changed;}
 function observe(scope){
  let timer=null,stopped=false;const dirty=new Set();const view=scope.ownerDocument.defaultView;
  const schedule=table=>{dirty.add(table);if(timer===null)timer=view.setTimeout(flush,120);};
  function flush(){if(timer!==null)view.clearTimeout(timer);timer=null;if(stopped)return;for(const table of dirty)if(scope.contains(table))layout(table);dirty.clear();}
  const observer=new view.MutationObserver(records=>{for(const record of records){const target=record.target.nodeType===1?record.target:record.target.parentElement;const enclosing=target?.closest('table');if(enclosing)schedule(enclosing);for(const node of record.addedNodes){if(node.nodeType!==1)continue;if(node.matches('table'))schedule(node);for(const table of node.querySelectorAll('table'))schedule(table);}}});
  // Width/style writes are excluded from observation. No layout reads, scrolling
  // hooks, ResizeObserver, per-keystroke document scans or new dependencies.
  observer.observe(scope,{subtree:true,childList:true,characterData:true});apply(scope);
  return {flush,destroy(){stopped=true;observer.disconnect();if(timer!==null)view.clearTimeout(timer);dirty.clear();}};
 }
 return {widths,profile,textWidth,samples,cellText,layout,apply,observe,MAX_ROWS,MAX_COLUMNS};
});
