'use strict';
// Differential oracle uses actual bundled Lute and the production traversal.
// No test-only product exports, document scripts, or CSP changes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron:electron}=require('playwright');
const {cleanupOwnedApp}=require('../scripts/performance-baseline');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','table-conversion-'+Date.now());
fs.mkdirSync(out,{recursive:true});
const source=fs.readFileSync(path.join(root,'src/ui/line-status.js'),'utf8');
const prefix=source.slice(source.indexOf('  const MAX_CHARS'),source.indexOf('  function create({'));
const traversal=source.slice(source.indexOf('    function nodesFor('),source.indexOf('    function currentRoot('));
assert(prefix.includes('function createCellConverter'));assert(traversal.includes('const cellMarkdown = createCellConverter(lute);'));
const reference=traversal.slice(traversal.indexOf('    function unitsFor(')).replace('function unitsFor(', 'function referenceUnitsFor(').replace('const cellMarkdown = createCellConverter(lute);','const cellMarkdown = html => normalize(lute.VditorIRDOM2Md(\'<p data-block="0">\' + html + \'</p>\'));');
const fixtures=[
 {name:'repeated and interleaved Markdown cells',markdown:'| Name | Value |\n| :--- | ---: |\n'+Array.from({length:120},(_,i)=>'| '+(i%2?'Repeated **bold**':'Same \x60code\x60')+' | [link](relative.md) |\n').join('')},
 {name:'empty Unicode inline syntax and escapes',markdown:'| A | B | C |\n| --- | :---: | ---: |\n| | 中文 😀 | \x60a\\|b\x60 |\n| **b** | *i* | $x$ |\n| [x](a.md "title") | <br> | &amp; |\n'},
 {name:'tag alignment and attribute distinctions',html:'<table><thead><tr><th align="left">same</th><th align="right">same</th></tr></thead><tbody><tr><td align="left">same</td><td align="right">same</td></tr><tr><td><a href="a.md">x</a></td><td><a href="b.md">x</a></td></tr></tbody></table>'},
 {name:'entry budget overflow',markdown:'| A | B |\n| --- | --- |\n'+Array.from({length:300},(_,i)=>'| unique'+i+' | repeat |\n').join('')},
 {name:'character budget overflow',markdown:'| A | B |\n| --- | --- |\n'+Array.from({length:15},(_,i)=>'| '+('long'+i).repeat(1400)+' | repeat |\n').join('')},
 {name:'non-table traversal unchanged',markdown:'# Title\n\nParagraph **bold**.\n\n- outer\n  - nested\n\n> quote\n\n~~~js\nconst x=1;\n~~~\n'}
];
let app,child;
(async()=>{try{
 const executablePath=process.env.MDDOC_EXECUTABLE;
 if(executablePath)assert.equal(require('@electron/asar').extractFile(path.join(path.dirname(executablePath),'resources/app.asar'),path.join('src','ui','line-status.js')).toString('utf8'),source,'packaged source must match production source');
 const data=path.join(out,'data');
 app=await electron.launch({executablePath,args:executablePath?[]:[root],env:{...process.env,MDDOC_TEST_DATA:data,MDDOC_TEST_HIDDEN:'1'},timeout:60000});child=app.process();
 const page=await app.firstWindow();await page.waitForFunction(()=>window.appReady,{},{timeout:60000});
 assert.equal(await app.evaluate(({app})=>app.getPath('userData')),data);
 const program='(() => {'+prefix+'\nconst getEditor=()=>mdEditor;\n'+traversal+'\n'+reference+'\n'+"\n const summarize=units=>units.map(({key,text,shape,code,atomic,skipNested})=>({key,text,shape,code,atomic,skipNested}));\n const results=[],lute=mdEditor.vditor.lute,original=lute.VditorIRDOM2Md;\n for(const fixture of FIXTURES){\n   const holder=document.createElement('div');holder.innerHTML=fixture.html||lute.Md2VditorIRDOM(fixture.markdown);\n   let calls=0;lute.VditorIRDOM2Md=function(...args){calls++;return original.apply(this,args);};\n   try{\n     const expected=summarize(referenceUnitsFor(holder)),uncached=calls;calls=0;\n     const actual=summarize(unitsFor(holder)),cached=calls;calls=0;\n     const second=summarize(unitsFor(holder)),secondCalls=calls;\n     results.push({name:fixture.name,equal:JSON.stringify(actual)===JSON.stringify(expected),repeatEqual:JSON.stringify(second)===JSON.stringify(expected),uncached,cached,secondCalls,units:actual.length});\n   } finally {lute.VditorIRDOM2Md=original;}\n }\n const l=Lute.New(),holder=document.createElement('div');\n holder.innerHTML=l.Md2VditorIRDOM('| A | B |\\n| --- | --- |\\n| [x](relative.md) | [x](relative.md) |\\n');\n const converted=[];\n for(const base of ['file:///first/','file:///second/']){\n   l.SetLinkBase(base);\n   const convert=createCellConverter(l);\n   converted.push([...holder.querySelectorAll('th,td')].every(c=>convert(c.innerHTML)===normalize(l.VditorIRDOM2Md('<p data-block=\"0\">'+c.innerHTML+'</p>'))));\n }\n return {results,configurationPasses:converted};\n".replace('FIXTURES',JSON.stringify(fixtures))+'})()';
 const report=await page.evaluate(program);
 for(const row of report.results){assert(row.equal,row.name);assert(row.repeatEqual,row.name);assert.equal(row.cached,row.secondCalls,row.name);assert(row.cached<=row.uncached,row.name);console.log('PASS',JSON.stringify(row));}
 assert(report.results[0].cached<report.results[0].uncached/2);
 assert(report.configurationPasses.every(Boolean));
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
 console.log('OUTPUT',out);
}finally{if(app){const result=await cleanupOwnedApp(app,child);if(!result.safeToContinue){console.error(JSON.stringify(result));process.exitCode=1;}}}})().catch(e=>{console.error(e);process.exitCode=1;});
