/* Shared MarkdownIt integration. The scanner alone decides which source ranges qualify. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./callout-syntax'));else root.MdDocCalloutMarkdown=factory(root.MdDocCalloutSyntax);})(typeof window==='object'?window:globalThis,function(syntax){
 'use strict';
 function install(md){
  const cache=Symbol('mddoc-callouts');
  md.block.ruler.before('fence','mddoc_callout',function(state,startLine,endLine,silent){
   if(state.blkIndent!==0||state.tShift[startLine]!==0)return false;
   if(!state[cache])state[cache]=new Map(syntax.scan(state.src).map(block=>[block.startLine,block]));
   const block=state[cache].get(startLine);
   if(!block||block.endLine>=endLine)return false;
   if(silent)return true;
   const open=state.push('callout_open','div',1);open.block=true;open.markup=':::';open.map=[startLine,block.endLine+1];open.meta={marker:block.marker};
   const parent=state.parentType,lineMax=state.lineMax;
   state.parentType='callout';state.lineMax=block.endLine;
   try{state.md.block.tokenize(state,startLine+1,block.endLine);}finally{state.parentType=parent;state.lineMax=lineMax;}
   const close=state.push('callout_close','div',-1);close.block=true;close.markup=':::';
   state.line=block.endLine+1;return true;
  },{alt:['paragraph','reference','blockquote','list']});
  md.renderer.rules.callout_open=(tokens,index)=>'<div class="mddoc-callout" role="note">'+(tokens[index].meta.marker?'<div class="mddoc-callout-marker">'+md.utils.escapeHtml(tokens[index].meta.marker)+'</div>':'')+'\n';
  md.renderer.rules.callout_close=()=>'</div>\n';
  return md;
 }
 return {install};
});
