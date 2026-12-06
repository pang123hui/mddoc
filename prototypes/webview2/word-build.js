'use strict';
// Build-time only. The shipped bundle has no Node runtime or filesystem APIs.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
// Serialized into the browser bundle. The host remains the image authority.
function imageResolver(options) {
  let count=0,total=0,pixels=0;
  const warn=()=>{if(typeof options.onWarning==='function')options.onWarning('Some Word images were omitted: unsupported, unavailable or over the image limit. Alternative text was preserved.');};
  return async src=>{
    try {
      if(++count>32||total>=8*1024*1024||pixels>=32000000)throw Error();
      const base=options.imageBase;
      if(typeof base!=='string'||!/^mddoc:\/\/doc\/[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+\/$/.test(base))throw Error();
      // Decode exactly once per segment. A literal percent (100%25) is a valid
      // filename; residual escape triplets remain rejected as ambiguous encoding.
      const segments=src.split('/').map(segment=>decodeURIComponent(segment));
      if(segments.some(segment=>!segment||segment==='..'||segment==='.'||/[\/\\:\x00-\x1f]/.test(segment)||/%[0-9a-f]{2}/i.test(segment)))throw Error();
      const url=base+segments.map(encodeURIComponent).join('/');
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
      let data;
      try {
        const response=await fetch(url,{credentials:'omit',redirect:'error',signal:controller.signal});
        if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='image/png'||!response.body)throw Error();
        const reader=response.body.getReader(),chunks=[];let size=0;
        try { for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;total+=part.value.length;if(size>4*1024*1024||total>8*1024*1024)throw Error();chunks.push(part.value);} }
        finally {await reader.cancel();}
        data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
      } finally {clearTimeout(timer);}
      if(data.length<33||![137,80,78,71,13,10,26,10].every((n,i)=>data[i]===n)||String.fromCharCode(...data.slice(12,16))!=='IHDR')throw Error();
      const view=new DataView(data.buffer),width=view.getUint32(16),height=view.getUint32(20);
      if(!width||!height||width>4096||height>4096||width*height>16000000||(pixels+=width*height)>32000000)throw Error();
      return {data,width,height};
    } catch (_) {warn();return null;}
  };
}
function build() {
  let source = fs.readFileSync(path.join(root, 'src/export-docx.js'), 'utf8');
  const replace = (from, to) => { if (source.split(from).length !== 2) throw Error('Word adapter source changed: review required'); source = source.replace(from, to); };
  replace("const MarkdownIt = require('markdown-it');", 'const MarkdownIt = globalThis.markdownit;');
  replace("require('./ui/table-layout')", 'globalThis.MdDocTables');
  replace("require('docx')", 'docx');
  replace("require('./ui/callout-markdown')", 'globalThis.MdDocCalloutMarkdown');
  const start = source.indexOf("        const src = token.attrGet('src');");
  const end = source.indexOf("      } else if (token.type === 'softbreak'", start);
  if (start < 0 || end < start) throw Error('Word image adapter source changed');
  source = source.slice(0, start) + `        const resolved = await options.resolveImage(token.attrGet('src') || '');
        if(resolved){const scale=Math.min(1,600/resolved.width,800/resolved.height);push(new ImageRun({type:'png',data:resolved.data,transformation:{width:Math.max(1,Math.round(resolved.width*scale)),height:Math.max(1,Math.round(resolved.height*scale))},altText:{title:token.content||'Image',description:token.content||'Image',name:token.content||'Image'}}));}
        else push(new TextRun({ ...format, text: \`[\${token.content || 'Image'}]\`, italics: true, color: '777777' }));\n` + source.slice(end);
  replace('  return Packer.toBuffer(document);', '  return new Uint8Array(await (await Packer.toBlob(document)).arrayBuffer());');
  replace('module.exports = { markdownToDocx };', `globalThis.MdDocWordExport = Object.freeze({ async toBase64(markdown, options = {}) {
    if (typeof markdown !== 'string' || markdown.length > 4 * 1024 * 1024 || new TextEncoder().encode(markdown).length > 4 * 1024 * 1024) throw Error('Word source exceeds 4 MB.');
    const bytes = await markdownToDocx(markdown, {title: String(options.title || 'Markdown document').slice(0, 256),resolveImage:imageResolver(options)});
    if (bytes.length > 8 * 1024 * 1024) throw Error('Word export exceeds 8 MB.');
    let binary = ''; for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(binary);
  }});`);
  // Dead Node-only image helpers must not remain in the browser artifact.
  source = source.replace(/function localImage\(value\) \{[\s\S]*?\n\/\*\*/, '/**');
  if (/\brequire\(|\bBuffer\b|\bmodule\.exports/.test(source)) throw Error('Unexpected Node API in Word adapter');
  const files = ['node_modules/markdown-it/dist/markdown-it.min.js', 'src/ui/table-layout.js', 'src/ui/callout-syntax.js', 'src/ui/callout-markdown.js', 'node_modules/docx/dist/index.iife.js'];
  return '(function(){\n' + files.map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n;\n') + '\n;\n' + imageResolver.toString() + '\n' + source + '\n})();\n';
}
module.exports = {build};
if (require.main === module) {
  const target = process.argv[2]; if (!target) throw Error('Usage: node word-build.js <output-ui-directory>');
  fs.mkdirSync(target, {recursive:true}); fs.writeFileSync(path.join(target, 'word-export.js'), build());
  fs.copyFileSync(path.join(root, 'node_modules/docx/LICENSE'), path.join(target, 'WORD-DOCX-LICENSE.txt'));
  fs.copyFileSync(path.join(root, 'node_modules/markdown-it/LICENSE'), path.join(target, 'WORD-MARKDOWN-IT-LICENSE.txt'));
}
