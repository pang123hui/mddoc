'use strict';
// Experimental only. Not installed by renderer/build. Validation is deliberately
// mandatory: finite corpus coverage does not prove Lute's global semantics local.
function createBlockSerializer(serialize,{maxCharacters=16*1024*1024}={}){
  let cache=new Map();
  function invalidate(){cache.clear();}
  function evaluate(html,blocks){
    const stats={hits:0,misses:0,retainedCharacters:0,fallback:null};
    // Never substitute the editor DOM for clipboard/canonical/foreign input.
    if(!Array.isArray(blocks)||blocks.join('')!==html){stats.fallback='input-not-exact-dom-snapshot';return {output:serialize(html),candidate:null,stats};}
    const unsupported=blocks.some(h=>!/^<(?:p|h[1-6]|ul|ol|blockquote|table|div)\b/i.test(h)|| /(?:footnotes|link-ref|html-block|html-inline|toc-block|math|<wbr\b)/i.test(h)||(/^<div\b/i.test(h)&& !/data-type="code-block"/.test(h)));
    if(unsupported){stats.fallback='context-or-unsupported-block';return {output:serialize(html),candidate:null,stats};}
    const next=new Map(),parts=[];
    for(const block of blocks){
      let md;
      if(next.has(block)||cache.has(block)){stats.hits++;md=next.has(block)?next.get(block):cache.get(block);}else{stats.misses++;md=serialize(block);}
      // A standalone empty block canonicalizes to newline but emits nothing in
      // a nonempty document. Shadow validation catches any other boundary rule.
      if(md!=='\n'&&md!=='')parts.push(md);
      if(stats.retainedCharacters+block.length+md.length<=maxCharacters&&!next.has(block)){next.set(block,md);stats.retainedCharacters+=block.length+md.length;}
    }
    cache=next;
    const candidate=parts.length?parts.join('\n'):'\n';
    const output=serialize(html); // Required oracle until locality is proved.
    if(candidate!==output)stats.fallback='candidate-differs-from-full';
    return {output,candidate,stats};
  }
  function evaluateDOM(html,root){
    // Uses existing tree, no HTML parser or detached tree. Still O(HTML bytes).
    // Caller must serialize after pending edits, and invalidate on all Set/Put,
    // document changes and serializer replacement. No observer ownership stolen.
    const blocks=Array.from(root.childNodes,node=>node.nodeType===1?node.outerHTML:node.nodeType===3?node.textContent:NaN);
    return evaluate(html,blocks.every(x=>typeof x==='string')?blocks:null);
  }
  return {evaluate,evaluateDOM,invalidate};
}
module.exports={createBlockSerializer};

// Adjacent-context experiment. Caches exact singleton and adjacent-pair results;
// does not assume one universal separator or rewrite Lute whitespace.
function createAdjacentBlockSerializer(serialize,{maxCharacters=16*1024*1024}={}){
 let singles=new Map(),pairs=new Map();
 function invalidate(){singles.clear();pairs.clear();}
 function evaluate(html,blocks){
  const stats={singleHits:0,singleMisses:0,pairHits:0,pairMisses:0,retainedCharacters:0,fallback:null};
  const full=()=>serialize(html);
  if(!Array.isArray(blocks)||blocks.join('')!==html){stats.fallback='input-not-exact-dom-snapshot';return {output:full(),candidate:null,stats};}
  if(blocks.some(h=>!/^<(?:p|h[1-6]|ul|ol|blockquote|table|div)\b/i.test(h)||/(?:footnotes|link-ref|html-block|html-inline|toc|math|<wbr\b)/i.test(h)||(/^<div\b/i.test(h)&&!/data-type="code-block"/.test(h)))){stats.fallback='context-or-unsupported-block';return {output:full(),candidate:null,stats};}
  const ns=new Map(),np=new Map();
  function get(old,next,input,kind){let output;if(next.has(input)||old.has(input)){stats[kind+'Hits']++;output=next.has(input)?next.get(input):old.get(input);}else{stats[kind+'Misses']++;output=serialize(input);}if(!next.has(input)&&stats.retainedCharacters+input.length+output.length<=maxCharacters){next.set(input,output);stats.retainedCharacters+=input.length+output.length;}return output;}
  const values=blocks.map(h=>get(singles,ns,h,'single'));let candidate=values[0]??'\n';
  for(let i=1;i<blocks.length;i++){
   const pair=get(pairs,np,blocks[i-1]+blocks[i],'pair'),a=values[i-1],b=values[i];
   if(pair.length<a.length+b.length||!pair.startsWith(a)||!pair.endsWith(b)){candidate=null;stats.fallback='nonlocal-or-empty-boundary';break;}
   candidate+=pair.slice(a.length,pair.length-b.length)+b;
  }
  singles=ns;pairs=np;
  const output=full(); // Keep mandatory full oracle. Never silently trust corpus.
  if(candidate!==null&&candidate!==output)stats.fallback='candidate-differs-from-full';
  return {output,candidate,stats};
 }
 return {evaluate,invalidate};
}
module.exports.createAdjacentBlockSerializer=createAdjacentBlockSerializer;
