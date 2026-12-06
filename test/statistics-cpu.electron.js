'use strict';
// Renderer CPU microbenchmark only. No new Function/eval, no CSP/security changes.
const {_electron:electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output','statistics-renderer-cpu-'+Date.now());fs.mkdirSync(out,{recursive:true});
const data=path.join(out,'data'),report={createdAt:new Date().toISOString(),method:'Same isolated hidden renderer, actual product scan versus literal old scan. Structure equality checked after reverting only the ASCII predicate and ignoring formatting whitespace. Two warmups and nine alternating paired rounds, 1 Mi UTF-16 units per fixture, full scan with unchanged 4 ms budget and 65536-unit slices. Not wall-clock UI, native input, IME, allocation or memory evidence.'};let app;
const save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
(async()=>{
 app=await electron.launch({...(process.env.MDDOC_EXECUTABLE?{executablePath:process.env.MDDOC_EXECUTABLE,args:[]}:{args:[root]}),env:{...process.env,MDDOC_TEST_DATA:data,MDDOC_TEST_HIDDEN:'1'},timeout:120000});const p=await app.firstWindow({timeout:120000});await p.waitForFunction(()=>window.appReady);
 report.runtime=await app.evaluate(({app,BrowserWindow})=>{const prefs=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();return {version:app.getVersion(),exe:process.execPath,userData:app.getPath('userData'),electron:process.versions.electron,v8:process.versions.v8,chrome:process.versions.chrome,sandbox:prefs.sandbox,contextIsolation:prefs.contextIsolation,webSecurity:prefs.webSecurity};});assert.equal(path.resolve(report.runtime.userData).toLowerCase(),data.toLowerCase());assert.equal(report.runtime.sandbox,true);assert.equal(report.runtime.contextIsolation,true);assert.equal(report.runtime.webSecurity,true);
 report.measurements=await p.evaluate(()=>{
  const whitespace=/\s/u;
  function scan(text,start,count,limit=65536,now=()=>performance.now(),budget=4){
   const deadline=now()+budget,end=Math.min(text.length,start+limit);
   let index=start,checked=0;
   while(index<end){
    const point=text.codePointAt(index);
    if(!whitespace.test(String.fromCodePoint(point)))count++;
    index+=point>0xffff?2:1;
    if(++checked%1024===0&&now()>=deadline)break;
   }
   return {index,count};
  }
  const actual=MdDocStatistics.scan,baselineSource=scan.toString(),productSource=actual.toString();
  const oldPredicate='if(!whitespace.test(String.fromCodePoint(point)))count++;',newPredicate='if(point<=0x7f ? !(point===0x20||(point>=0x09&&point<=0x0d)) : !whitespace.test(String.fromCodePoint(point)))count++;';
  if(productSource.split(newPredicate).length!==2)throw Error('Unrecognized product ASCII predicate');
  const normalized=source=>source.replace(/\s+/g,'');
  if(normalized(productSource.replace(newPredicate,oldPredicate))!==normalized(baselineSource))throw Error('Baseline differs beyond the allowed predicate/formatting');
  const cases={ascii:'int value = 123;\n',mixed:'abc \u4e2d\u6587\nvalue=12;\t',unicode:'A\t\n\r\v\f \u00a0\u1680\u2000\u200a\u2028\u2029\u202f\u205f\u3000\ufeff\u0085\u200b\u180e\ud800X\udc00\ud83d\ude00e\u0301'};
  const results=[];
  const consume=(fn,text)=>{let index=0,count=0,segments=0;while(index<text.length){({index,count}=fn(text,index,count,65536,()=>performance.now(),4));segments++;}return {index,count,segments};};
  for(const [name,unit]of Object.entries(cases)){
   const text=unit.repeat(Math.ceil(1048576/unit.length)).slice(0,1048576);let expected=0;for(const char of text)if(!/\s/u.test(char))expected++;
   for(let i=0;i<2;i++){consume(scan,text);consume(actual,text);}
   const rows={baseline:[],product:[]};for(let round=0;round<9;round++)for(const label of (round%2?['product','baseline']:['baseline','product'])){const start=performance.now(),result=consume(label==='baseline'?scan:actual,text),ms=performance.now()-start;if(result.count!==expected||result.index!==text.length)throw Error('Count or index mismatch');rows[label].push({round,ms,...result});}
   const stats=items=>{const a=items.map(x=>x.ms).sort((a,b)=>a-b);return {medianMs:a[4],minMs:a[0],maxMs:a.at(-1)};};results.push({name,utf16Units:text.length,utf8Bytes:new TextEncoder().encode(text).length,expected,rows,baseline:stats(rows.baseline),product:stats(rows.product)});
  }
  return {baselineSource,productSource,structureEquivalent:true,csp:document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content,results};
 });
 for(const name of ['baselineSource','productSource'])report.measurements[name+'Sha256']=crypto.createHash('sha256').update(report.measurements[name]).digest('hex');
 report.passed=true;save();console.log('OUTPUT',out);await app.evaluate(({app})=>app.exit(0));await app.close();app=null;
})().catch(async error=>{report.error=String(error.stack||error);save();console.error(error);if(app)await app.evaluate(({app})=>app.exit(1)).catch(()=>{});process.exitCode=1;});
