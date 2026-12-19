/* Paint search matches without changing either editor's editable content. */
(function (root) {
  'use strict';
  function create(source, getRich) {
    const registry = CSS.highlights, container = source.parentElement;
    const all = 'mddoc-search-hit', active = 'mddoc-search-current';
    const view = document.createElement('div'), paper = document.createElement('div');
    view.className = 'source-search-paint'; view.hidden = true;
    view.setAttribute('aria-hidden', 'true');
    view.append(paper); source.before(view);
    let resize = null;
    function ensureResizeObserver() {
      if (resize) return;
      resize = new ResizeObserver(() => { geometry(); onScroll(); });
      resize.observe(source);
    }
    let rich = null, richText = '', parts = [], dirty = true, mirrorText = null, painted = null;
    const batchSize = 1024;
    let paintStart = -1, paintEnd = -1, lastPaint = null, frame = 0;
    const observer = new MutationObserver(() => { dirty = true; });
    const geometry = () => {
      if (view.hidden) return;
      const frame = container.getBoundingClientRect(), input = source.getBoundingClientRect(), style = getComputedStyle(source);
      Object.assign(view.style, {left: (input.left - frame.left + container.scrollLeft - container.clientLeft) + 'px',
        top: (input.top - frame.top + container.scrollTop - container.clientTop) + 'px',
        width: source.clientWidth + 'px', height: source.clientHeight + 'px'});
      for (const p of ['fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','lineHeight','tabSize','paddingTop','paddingRight','paddingBottom','paddingLeft','textIndent','wordSpacing','overflowWrap','wordBreak','whiteSpace','direction']) paper.style[p] = style[p];
      paper.style.transform = 'translate(' + (-source.scrollLeft) + 'px,' + (-source.scrollTop) + 'px)';
    };
    function onScroll() {
      if (frame || !lastPaint || lastPaint.matches.length <= batchSize) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (lastPaint) paint(lastPaint.matches,lastPaint.index,lastPaint.inSource);
      });
    }
    source.addEventListener('scroll', () => {
      if (!view.hidden) paper.style.transform = 'translate(' + (-source.scrollLeft) + 'px,' + (-source.scrollTop) + 'px)';
      onScroll();
    }, {passive:true});
    function text(inSource) {
      if (inSource) return source.value;
      const root = getRich();
      if (!root) return '';
      if (root !== rich) {
        observer.disconnect();
        rich?.removeEventListener('scroll',onScroll);
        root.addEventListener('scroll',onScroll,{passive:true});
        observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style','hidden']});
        rich = root; dirty = true;
      }
      if (observer.takeRecords().length) dirty = true;
      if (!dirty) return richText;
      dirty = false; painted = null; parts = []; richText = '';
      const chunks = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const blocks = 'p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,div';
      const excludedSel = '.vditor-ir__marker,[hidden],button,script,style,.katex-mathml';
      let previousBlock = null, offset = 0, node, lastParent = undefined, lastExcluded = false, lastBlock = null;
      while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (!node.length || /^\u200b+$/.test(node.data)) continue;
        if (parent !== lastParent) {
          lastParent = parent;
          lastExcluded = !parent || !!parent.closest(excludedSel);
          lastBlock = lastExcluded ? null : parent.closest(blocks);
        }
        if (lastExcluded) continue;
        if (previousBlock && lastBlock !== previousBlock) { chunks.push('\n'); offset++; }
        previousBlock = lastBlock; chunks.push(node.data);
        parts.push({node,start:offset,end:offset += node.length});
      }
      richText = chunks.join('');
      return richText;
    }
    function endpoint(offset, end) {
      let low=0, high=parts.length;
      while(low<high){const mid=(low+high)>>>1;if(end?parts[mid].end<offset:parts[mid].end<=offset)low=mid+1;else high=mid;}
      const part = parts[low]; return part && offset >= part.start ? [part.node, offset-part.start] : null;
    }
    function range(match, inSource) {
      const node = paper.firstChild;
      const start=inSource && node ? [node,match.start]:endpoint(match.start,false);
      const end=inSource && node ? [node,match.end]:endpoint(match.end,true);
      if(!start||!end)return null;
      const r=document.createRange();r.setStart(...start);r.setEnd(...end);return r;
    }
    // Use a moving range window only for dense results. Scroll changes recenter
    // the window with logarithmic geometry probes, rather than allocating one
    // Range per match in a multi-megabyte source buffer.
    function visibleWindow(matches,inSource) {
      if(matches.length<=batchSize)return [0,matches.length];
      const viewport=(inSource?view:rich).getBoundingClientRect();
      function boundary(edge, side) {
        let low=0,high=matches.length;
        while(low<high){
          const mid=(low+high)>>>1,r=range(matches.get(mid),inSource);
          if(r&&r.getBoundingClientRect()[side]<edge)low=mid+1;else high=mid;
        }
        return low;
      }
      const first=boundary(viewport.top,'bottom');
      const last=boundary(viewport.bottom,'top');
      const start=Math.max(0,Math.min(matches.length-batchSize,Math.floor(first/256)*256-256));
      return [start,Math.min(matches.length,Math.max(start+batchSize,Math.ceil(last/256)*256+256))];
    }
    function paint(matches,index,inSource) {
      if(!registry || !globalThis.Highlight)return;
      if (!matches.length) {
        registry.delete(all); registry.delete(active); painted = null; mirrorText = null; lastPaint = null;
        view.hidden = true; paper.replaceChildren(); source.classList.remove('source-search-active'); return;
      }
      if (inSource) {
        ensureResizeObserver();
        if(mirrorText!==source.value){mirrorText=source.value;paper.textContent=mirrorText+'\n';painted=null;}
        view.hidden=false;source.classList.add('source-search-active');geometry();
      } else {
        view.hidden=true; source.classList.remove('source-search-active');
        if(mirrorText!==null){paper.replaceChildren();mirrorText=null;painted=null;}
      }
      lastPaint={matches,index,inSource};
      const [start,end]=visibleWindow(matches,inSource);
      if (painted!==matches || paintStart!==start || paintEnd!==end) {
        const hits=new Highlight();
        for(let i=start;i<end;i++){const r=range(matches.get(i),inSource);if(r)hits.add(r);}
        registry.set(all,hits);painted=matches;paintStart=start;paintEnd=end;
      }
      const current=index<0?null:range(matches.get(index),inSource);
      if(current){const emphasis=new Highlight(current);emphasis.priority=1;registry.set(active,emphasis);}
      else registry.delete(active);
    }
    function reveal(match) {
      const r=range(match,false);
      if(!r || !rich)return;
      const spot=r.getBoundingClientRect(), viewport=rich.getBoundingClientRect();
      if(spot.top<viewport.top || spot.bottom>viewport.bottom)rich.scrollTop+=spot.top-viewport.top-rich.clientHeight/3;
    }
    function measureSourceTop(start, end) {
      if (view.hidden || mirrorText !== source.value || !paper.firstChild) return null;
      const node = paper.firstChild;
      if (node.nodeType !== 3) return null;
      const len = node.length;
      const r = document.createRange();
      r.setStart(node, Math.max(0, Math.min(start, len)));
      r.setEnd(node, Math.max(0, Math.min(Math.max(start, end), len)));
      const rect = r.getBoundingClientRect();
      if (!rect.height && !rect.width) return null;
      return rect.top - paper.getBoundingClientRect().top;
    }
    return {text,paint,reveal,measureSourceTop};
  }
  root.MdDocSearchPaint={create};
})(globalThis);
