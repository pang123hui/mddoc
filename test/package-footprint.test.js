'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {minimatch}=require('minimatch');
const root=path.resolve(__dirname,'..'),pkg=require('../package.json');
const exclusions=pkg.build.files.filter(rule=>typeof rule==='string'&&rule.startsWith('!')).map(rule=>rule.slice(1));
const relative=file=>path.relative(root,file).split(path.sep).join('/');
const excluded=file=>exclusions.some(rule=>minimatch(file,rule,{dot:true}));
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
test('package trims debug metadata and duplicate bundles only',()=>{
 for(const file of ['node_modules/markdown-it/dist/index.cjs.js.map','node_modules/docx/dist/index.d.cts','node_modules/docx/dist/index.umd.cjs','node_modules/docx/dist/index.iife.js','node_modules/docx/dist/index.mjs','node_modules/jszip/dist/jszip.min.js','node_modules/pako/dist/pako.min.js','node_modules/xml-js/dist/xml-js.js','node_modules/markdown-it/dist/markdown-it.js','node_modules/markdown-it/dist/markdown-it.min.js','src/ui/vendor/vditor/dist/index.js','src/ui/vendor/vditor/dist/method.js'])assert(excluded(file),file);
});
test('all production CommonJS entries and compression/XML libraries remain available',()=>{
 for(const name of ['docx','markdown-it','jszip','pako','xml-js','entities'])assert(!excluded(relative(require.resolve(name))),name);
 for(const name of ['jszip','pako','xml-js','entities'])for(const file of files(path.join(root,'node_modules',name,'lib')).filter(f=>f.endsWith('.js')))assert(!excluded(relative(file)),relative(file));
 assert(!excluded('node_modules/pako/index.js'));
 assert.equal(relative(require.resolve('docx')),'node_modules/docx/dist/index.cjs');
 assert.equal(relative(require.resolve('markdown-it')),'node_modules/markdown-it/dist/index.cjs.js');
});
test('dynamic Vditor method, all math/diagram engines, fonts and upstream licenses remain',()=>{
 for(const file of files(path.join(root,'src/ui/vendor/vditor/dist'))){const rel=relative(file);if(/\/js\/|\/fonts\/|(?:license|notice|copyright)/i.test(rel))assert(!excluded(rel),rel);}
 for(const rel of ['src/ui/vendor/vditor/dist/index.min.js','src/ui/vendor/vditor/dist/method.min.js','src/ui/vendor/vditor/dist/index.css','src/ui/vendor/markdown-it.min.js','src/ui/vendor/purify.min.js'])assert(!excluded(rel),rel);
 assert(fs.readFileSync(path.join(root,'src/ui/vendor/vditor/dist/index.min.js'),'utf8').includes('method.min.js'));
 for(const name of ['docx','markdown-it','jszip','pako','xml-js','entities'])for(const file of files(path.join(root,'node_modules',name)).filter(f=>/^(?:licen[cs]e|notice|copyright)(?:[.-]|$)/i.test(path.basename(f))))assert(!excluded(relative(file)),relative(file));
});
test('owned runtime source does not reference removed browser entry points',()=>{
 const sources=files(path.join(root,'src')).filter(f=>!relative(f).includes('/vendor/')&&/\.(?:js|html)$/.test(f)).map(f=>fs.readFileSync(f,'utf8')).join('\n');
 for(const fragment of ['vditor/dist/index.js','vditor/dist/method.js','docx/dist/index.umd.cjs','docx/dist/index.iife.js','docx/dist/index.mjs','jszip/dist/','pako/dist/','xml-js/dist/','node_modules/markdown-it/dist/markdown-it'])assert(!sources.includes(fragment),fragment);
});
test('packaging keeps the configured Chromium locales and does not strip graphics or licenses',()=>{
 assert.deepEqual(pkg.build.electronLanguages,['zh-CN','en-US']);
 for(const file of ['locales/en-US.pak','locales/zh-CN.pak','dxcompiler.dll','vk_swiftshader.dll','d3dcompiler_47.dll','ffmpeg.dll','LICENSES.chromium.html'])assert(!excluded(file),file);
});

test('license help keeps the lossless compressed archive rather than its duplicate JSON',()=>{
 assert(excluded('src/ui/vendor/help-data.json'));
 assert(!excluded('src/ui/vendor/help-data.json.gz'));
});
