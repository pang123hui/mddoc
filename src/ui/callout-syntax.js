/* Conservative top-level directive scanner. Offsets are UTF-16, end-exclusive.
 * Only column-zero :::callout [plain-text marker] and ::: are reserved.
 * Openers require BOF (optional BOM) or a preceding physically blank line.
 * Closers need no preceding blank line. This never interrupts an existing paragraph,
 * including lazy list/quote continuation or a multiline inline-code paragraph.
 * Nested/unknown directives are left unchanged as a whole; no implicit closing.
 * Code and HTML literal blocks are skipped. Never renders or rewrites source.
 */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.MdDocCalloutSyntax=factory();})(typeof window==='object'?window:globalThis,function(){
 'use strict';
 const blockTags=new Set('address article aside base basefont blockquote body caption center col colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option p param search section summary table tbody td tfoot th thead title tr track ul'.split(' '));
 function htmlStart(line){
  if(line.startsWith('<!--'))return {end:'-->'};
  if(line.startsWith('<?'))return {end:'?>'};
  if(line.startsWith('<![CDATA['))return {end:']]>'};
  if(/^<![A-Z]/.test(line))return {end:'>'};
  const raw=line.match(/^<(script|pre|style|textarea)(?:[ \t>]|$)/i);
  if(raw)return {tag:raw[1].toLowerCase(),close:new RegExp('</'+raw[1]+'[ \\t]*>','i')};
  const tag=line.match(/^<\/?([a-z][a-z0-9-]*)(?:[ \t/>]|$)/i);
  if(tag&&blockTags.has(tag[1].toLowerCase()))return {blank:true};
  const trimmed=line.trimEnd();
  if(tag&&trimmed.endsWith('>')&&!trimmed.slice(1,-1).includes('<')&&!trimmed.slice(1,-1).includes('>'))return {blank:true};
  return null;
 }
 function htmlEnds(state,line){return state.blank?line.trim()==='':state.tag?state.close.test(line):line.includes(state.end);}
 function fenceLine(line){
  const m=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);if(!m)return null;
  if(m[1][0]==='`'&&m[2].includes('`'))return null;
  return {char:m[1][0],length:m[1].length,rest:m[2]};
 }
 function scan(text){
  if(typeof text!=='string')throw new TypeError('Callout source must be a string');
  const blocks=[];let position=0,lineNumber=0,fence=null,html=null,active=null,depth=0,previousBlank=true;
  while(position<text.length){
   const start=position,nl=text.indexOf('\n',start),end=nl<0?text.length:nl+1;
   const contentEnd=nl<0?text.length:(nl>start&&text[nl-1]==='\r'?nl-1:nl);
   let line=text.slice(start,contentEnd),semanticStart=start;
   if(start===0&&line.charCodeAt(0)===0xfeff){line=line.slice(1);semanticStart++;}
   position=end;const currentLine=lineNumber++;
   const canOpen=currentLine===0||previousBlank;previousBlank=/^[ \t]*$/.test(line);
   if(line.includes('\r'))continue;
   if(fence){const f=fenceLine(line);if(f&&f.char===fence.char&&f.length>=fence.length&&/^[ \t]*$/.test(f.rest))fence=null;continue;}
   if(html){if(htmlEnds(html,line))html=null;continue;}
   if(/^(?: {4}|\t)/.test(line))continue;
   const f=fenceLine(line);if(f){fence=f;continue;}
   const h=htmlStart(line.replace(/^ {0,3}/,''));if(h){if(!htmlEnds(h,line))html=h;continue;}
   const opener=line.match(/^:::([A-Za-z][A-Za-z0-9_-]*)(?:[ \t]+([^\r\n]*))?[ \t]*$/);
   if(opener){
    if(depth){depth++;active.valid=false;}
    else if(canOpen){depth=1;active={valid:opener[1]==='callout',start:semanticStart,openerEnd:end,bodyStart:end,startLine:currentLine,marker:(opener[2]||'').trim()};}
    continue;
   }
   if(/^:::[ \t]*$/.test(line)&&depth){
    depth--;if(depth)continue;
    if(active.valid)blocks.push({start:active.start,end,openerStart:active.start,openerEnd:active.openerEnd,bodyStart:active.bodyStart,bodyEnd:start,closerStart:start,closerEnd:end,startLine:active.startLine,endLine:currentLine,marker:active.marker,opener:text.slice(active.start,active.openerEnd),body:text.slice(active.bodyStart,start),closer:text.slice(start,end)});
    active=null;
   }
  }
  return blocks;
 }
 return {scan,parse:scan};
});