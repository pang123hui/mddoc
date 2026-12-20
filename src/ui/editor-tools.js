/* Source offsets are UTF-16, matching textarea selection and JavaScript strings. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('markdown-it'));else root.MdDocEditorTools=factory(root.markdownit);})(typeof window==='object'?window:globalThis,function(MarkdownIt){
 'use strict';
 let parser;
 const getParser=()=>parser||(parser=new MarkdownIt({html:false,linkify:false,typographer:false}));
 function headings(text){
  const lines=text.split('\n'),offsets=[0];for(let i=0;i<lines.length;i++)offsets.push(offsets[i]+lines[i].length+1);
  const md=getParser(),normalized=text.includes('\r')||text.includes('\u0000')?text.replace(/\r\n?/g,'\n').replace(/\u0000/g,'\ufffd'):text;
  const env={},tokens=[],result=[];
  // Block parse gathers headings and reference link definitions without running
  // inline rules over non-heading paragraphs. Parse inline only for headings.
  md.block.parse(normalized,md,env,tokens);
  for(let i=0;i<tokens.length;i++){const token=tokens[i];if(token.type!=='heading_open'||!token.map)continue;const inline=tokens[i+1];
   const children=[];md.inline.parse(inline.content,md,env,children);
   let label='';
   for(let j=0;j<children.length;j++){const t=children[j];if(t.type==='softbreak'||t.type==='hardbreak')label+=' ';else if(t.type==='text'||t.type==='text_special'||t.type==='code_inline'||t.type==='image'||t.type==='html_inline')label+=t.content;}
   result.push({level:Number(token.tag.slice(1)),text:label||inline.content,start:offsets[token.map[0]],end:Math.min(text.length,offsets[token.map[1]]-1),line:token.map[0]+1});
  }return result;
 }
 function changeRange(before,after){let start=0;while(start<before.length&&start<after.length&&before[start]===after[start])start++;let oldEnd=before.length,newEnd=after.length;while(oldEnd>start&&newEnd>start&&before[oldEnd-1]===after[newEnd-1]){oldEnd--;newEnd--;}return {start,end:oldEnd,text:after.slice(start,newEnd)};}
 // Block insertion preserves selected text and whole top-level Markdown blocks.
 function blockInsertion(text,start,end,markdown){
  start=Math.max(0,Math.min(text.length,start));end=Math.max(start,Math.min(text.length,end));
  const point=end>start?end-1:Math.min(start,Math.max(0,text.length-1)),lines=text.split('\n'),offsets=[0];
  for(const line of lines)offsets.push(offsets[offsets.length-1]+line.length+1);
  let line=0;while(line+1<lines.length&&offsets[line+1]<=point)line++;
  const token=getParser().parse(text,{}).find(token=>token.level===0&&token.map&&token.map[0]<=line&&line<token.map[1]);
  let at=token?Math.min(text.length,offsets[token.map[1]]):offsets[line];
  // An unterminated EOF fence would swallow a following Mermaid block. Put the
  // diagram before it instead of silently adding a closing fence to user text.
  if(token?.type==='fence'){
   const last=lines[token.map[1]-1].replace(/\r$/,'');
   const closed=token.map[1]>token.map[0]+1&&new RegExp('^ {0,3}'+token.markup[0]+'{'+token.markup.length+',}[ \t]*$').test(last);
   if(!closed)at=offsets[token.map[0]];
  }
  const before=text.slice(0,at),after=text.slice(at),block=markdown.replace(/^\n+|\n+$/g,'');
  const prefix=before?'\n'.repeat(Math.max(0,2-(before.endsWith('\n\n')?2:before.endsWith('\n')?1:0))):'';
  const suffix='\n'.repeat(Math.max(0,2-(after.startsWith('\n\n')?2:after.startsWith('\n')?1:0)));
  const inserted=prefix+block+suffix,caret=at+prefix.length+block.length+1;
  return {text:before+inserted+after,start:caret,end:caret};
 }
 // Upper bound returns the final equal position, preserving duplicate headings.
 function lastAtOrBefore(length,position,target){
  let low=0,high=length;
  while(low<high){const middle=low+Math.floor((high-low)/2);if(position(middle)<=target)low=middle+1;else high=middle;}
  return low-1;
 }
 // Match clone.textContent after removing editor decorations, without cloning
 // the heading or visiting the descendants of a removed marker.
 const outlineExcluded='.vditor-ir__marker,[data-type$="-marker"],.vditor-copy';
 function richHeadingText(heading){
  if(!heading.firstElementChild)return heading.textContent;
  let text='',node=heading.firstChild;
  const pending=[];
  while(node){
   if(node.nodeType===1&&!node.matches(outlineExcluded)&&node.firstChild){
    if(node.nextSibling)pending.push(node.nextSibling);
    node=node.firstChild;
    continue;
   }
   if(node.nodeType===3||node.nodeType===4)text+=node.nodeValue;
   node=node.nextSibling||pending.pop();
  }
  return text;
 }
 return {headings,richHeadingText,changeRange,blockInsertion,lastAtOrBefore};
});
