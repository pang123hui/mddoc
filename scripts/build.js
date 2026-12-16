'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const vendor=path.join(root,'src','ui','vendor');fs.mkdirSync(vendor,{recursive:true});
const vditorDistSrc=path.join(root,'node_modules','vditor','dist');
const vditorVendorRoot=path.join(vendor,'vditor');
const vditorDistDst=path.join(vditorVendorRoot,'dist');
fs.rmSync(vditorVendorRoot,{recursive:true,force:true});
function keepVditorAsset(src){
 const rel=path.relative(vditorDistSrc,src).split(path.sep).join('/');
 if(!rel)return true;
 if(rel==='ts'||rel.startsWith('ts/')||rel==='types'||rel.startsWith('types/')||rel.endsWith('.d.ts'))return false;
 if(rel==='index.js'||rel==='method.js')return false;
 if(rel==='js/mathjax'||rel.startsWith('js/mathjax/'))return false;
 if(rel==='js/icons/material.js')return false;
 if(rel.startsWith('js/i18n/')&&rel!=='js/i18n/zh_CN.js')return false;
 if(rel.startsWith('js/highlight.js/styles/')&&rel!=='js/highlight.js/styles/github.min.css'&&rel!=='js/highlight.js/styles/github-dark.min.css')return false;
 if(rel.startsWith('js/katex/fonts/')&&(rel.endsWith('.ttf')||rel.endsWith('.woff')))return false;
 return true;
}
fs.cpSync(vditorDistSrc,vditorDistDst,{recursive:true,filter:keepVditorAsset});
const katexCssFile=path.join(vditorDistDst,'js','katex','katex.min.css');
if(fs.existsSync(katexCssFile)){
 const katexCss=fs.readFileSync(katexCssFile,'utf8').replace(/,url\(([^)]+\.(?:woff|ttf))\) format\("(?:woff|truetype)"\)/g,'');
 fs.writeFileSync(katexCssFile,katexCss,'utf8');
}
// Apply checksum-guarded loader/traversal adapters; upstream files stay untouched.
const {patchVditorMermaidPolicy}=require('./vditor-mermaid-policy-patch');
fs.writeFileSync(path.join(vditorDistDst,'index.min.js'),patchVditorMermaidPolicy(fs.readFileSync(path.join(vditorDistSrc,'index.min.js'))));
const {patchLute}=require('./lute-performance-patch');
fs.writeFileSync(path.join(vditorDistDst,'js','lute','lute.min.js'),patchLute(fs.readFileSync(path.join(vditorDistSrc,'js','lute','lute.min.js'))));
fs.copyFileSync(path.join(root,'node_modules','dompurify','dist','purify.min.js'),path.join(vendor,'purify.min.js'));
fs.copyFileSync(path.join(root,'node_modules','markdown-it','dist','markdown-it.min.js'),path.join(vendor,'markdown-it.min.js'));
console.log('Offline editor assets prepared.');

// Generate offline help from the repository and installed, locked upstream files.
// Generated data lives under vendor so it is rebuilt, not hand-edited or committed.
const licenses=[];
const add=(name,file)=>licenses.push({name,text:fs.readFileSync(file,'utf8')});
add('MdDoc — MIT',path.join(root,'LICENSE'));
add('Third-party notices',path.join(root,'THIRD-PARTY-NOTICES.txt'));
const lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'),'utf8'));
for(const [relative,meta] of Object.entries(lock.packages||{})){
 if(!relative||meta.dev)continue;
 const folder=path.join(root,relative);
 const packageFile=path.join(folder,'package.json');
 if(!fs.existsSync(packageFile))continue;
 const pkg=JSON.parse(fs.readFileSync(packageFile,'utf8'));
 const names=fs.readdirSync(folder).filter(name=>/^(licen[cs]e|copying|notice|copyright)([.-]|$)/i.test(name)&&fs.statSync(path.join(folder,name)).isFile()).sort();
 if(names.length){for(const name of names)add(`${pkg.name} ${pkg.version} — ${name}`,path.join(folder,name));}
 else {const readme=fs.readdirSync(folder).find(name=>/^readme(?:\.|$)/i.test(name)&&fs.statSync(path.join(folder,name)).isFile());if(readme)add(`${pkg.name} ${pkg.version} — ${readme} (upstream documentation)`,path.join(folder,readme));licenses.push({name:`${pkg.name} ${pkg.version} — package metadata`,text:`${pkg.name} ${pkg.version}\nDeclared license: ${typeof pkg.license==='string'?pkg.license:'Not specified'}\n\nThis installed package does not include a root-level license text. This entry reports package metadata only; it does not replace upstream license terms.`});}
}
function collectBundled(folder){
 for(const item of fs.readdirSync(folder,{withFileTypes:true})){
  const file=path.join(folder,item.name);
  if(item.isDirectory())collectBundled(file);
  else if(/^(licen[cs]e|copying|notice|copyright)([.-]|$)/i.test(item.name))add('Vditor bundled / '+path.relative(path.join(root,'node_modules','vditor','dist'),file).split(path.sep).join('/'),file);
 }
}
collectBundled(path.join(root,'node_modules','vditor','dist'));
add('Electron — MIT',path.join(root,'node_modules','electron','dist','LICENSE'));
// Chromium ships an HTML credits document. Extract its actual text blocks at build
// time, never inject upstream HTML into the privileged application page.
const {decodeHTML}=require('entities');
const chromium=fs.readFileSync(path.join(root,'node_modules','electron','dist','LICENSES.chromium.html'),'utf8');
let chromiumCount=0;
for(const match of chromium.matchAll(/<div class="product">([\s\S]*?)<\/pre>/g)){
 const name=match[1].match(/<span class="title">([\s\S]*?)<\/span>/)?.[1];
 const body=match[1].match(/<pre[^>]*>([\s\S]*)$/)?.[1];
 if(name&&body){licenses.push({name:'Chromium / '+decodeHTML(name.replace(/<[^>]*>/g,'')),text:decodeHTML(body.replace(/<[^>]*>/g,''))});chromiumCount++;}
}
if(!chromiumCount)throw Error('Chromium license extraction produced no entries');
fs.writeFileSync(path.join(vendor,'changelog.txt'),fs.readFileSync(path.join(root,'CHANGELOG.md'),'utf8'));
const helpJson=JSON.stringify({licenses});
fs.writeFileSync(path.join(vendor,'help-data.json'),helpJson);
// Keep the full license text losslessly compressed in the portable runtime.
fs.writeFileSync(path.join(vendor,'help-data.json.gz'),require('node:zlib').gzipSync(Buffer.from(helpJson),{level:9}));
console.log(`Offline help prepared: ${licenses.length} license/notice entries.`);
