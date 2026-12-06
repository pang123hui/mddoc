'use strict';
// Pure VM + console tests. No GUI, Node integration or network in shipped code.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),cp=require('node:child_process');
const JSZip=require('jszip');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'test-output/webview2-word-tests');
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const context={TextEncoder,TextDecoder,Blob,Uint8Array,ArrayBuffer,setTimeout,clearTimeout,btoa:s=>Buffer.from(s,'binary').toString('base64')};context.window=context;context.globalThis=context;vm.createContext(context);
 const bundle=require('./word-build').build();vm.runInContext(bundle,context);
 const markdown='# 中文标题\n\n**bold** *italic* ~~strike~~ `code`\n\n> quote\n\n3. ordered\n   - nested\n\n| 列一 | 列二 |\n| --- | --- |\n| 完整内容 | 值 |\n\n:::note\ncallout body\n:::\n\n```mermaid\ngraph LR; A-->B;\n```\n\n$x^2$\n\n![替代文字](private/image.png)\n\n[link](https://example.com)\n\n---\n';
 const encoded=await context.MdDocWordExport.toBase64(markdown,{title:'中文 # title'});
 const zip=await JSZip.loadAsync(encoded,{base64:true});const xml=await zip.file('word/document.xml').async('string');
 for(const text of ['中文标题','bold','italic','strike','ordered','nested','完整内容','callout body','graph LR; A--&gt;B;','$x^2$','[替代文字]'])assert(xml.includes(text),text);
 assert(!Object.keys(zip.files).some(n=>n.startsWith('word/media/')));
 const stable=await JSZip.loadAsync(await require('../../src/export-docx').markdownToDocx(markdown,{title:'中文 # title'}));
 const stableXml=await stable.file('word/document.xml').async('string');
 const normalize=s=>s.replace(/r:id="[^"]+"/g,'r:id="ID"');assert.equal(normalize(xml),normalize(stableXml),'browser keeps stable exporter semantics');
 await assert.rejects(context.MdDocWordExport.toBase64('x'.repeat(4*1024*1024+1)));
 fs.writeFileSync(path.join(out,'valid.docx'),Buffer.from(encoded,'base64'));
 const cases=[];
 async function bad(name,edit){const z=await JSZip.loadAsync(encoded,{base64:true});await edit(z);fs.writeFileSync(path.join(out,name+'.docx'),await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));cases.push(name+'.docx');}
 await bad('macro',z=>z.file('word/vbaProject.bin','evil'));
 await bad('ole',z=>z.file('word/embeddings/oleObject.bin','evil'));
 await bad('field',async z=>z.file('word/document.xml',(await z.file('word/document.xml').async('string')).replace('<w:body>','<w:body><w:fldSimple w:instr="DDE evil"/>')));
 await bad('external-template',async z=>z.file('word/_rels/document.xml.rels',(await z.file('word/_rels/document.xml.rels').async('string')).replace('relationships/hyperlink','relationships/attachedTemplate')));
 await bad('file-link',async z=>z.file('word/_rels/document.xml.rels',(await z.file('word/_rels/document.xml.rels').async('string')).replace('https://example.com','file:///C:/secret')));
 await bad('traversal',z=>z.file('../escape.xml','x'));
 await bad('doctype',async z=>z.file('word/document.xml','<!DOCTYPE x [<!ENTITY x SYSTEM "file:///C:/secret">]>'+await z.file('word/document.xml').async('string')));
 await bad('expansion',z=>z.file('word/document.xml',' '.repeat(33*1024*1024)));
 await bad('missing',z=>z.remove('word/document.xml'));
 await bad('deep-xml',z=>z.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+'<w:p>'.repeat(150)+'</w:p>'.repeat(150)+'</w:document>'));
 await bad('many-nodes',z=>z.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+'<w:p/>'.repeat(200001)+'</w:document>'));
 await bad('macro-content-type',async z=>z.file('[Content_Types].xml',(await z.file('[Content_Types].xml').async('string')).replace('wordprocessingml.document.main+xml','wordprocessingml.macroEnabled.main+xml')));
 // Lie about the uncompressed size in the central directory, not just a normal
 // oversized file. The validator must bound bytes actually returned by inflate.
 const lied=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
 for(let i=0;i<lied.length-46;i++)if(lied.readUInt32LE(i)===0x02014b50){const size=lied.readUInt16LE(i+28);if(lied.subarray(i+46,i+46+size).toString()==='word/document.xml'){lied.writeUInt32LE(1,i+24);break;}}
 fs.writeFileSync(path.join(out,'lying-length.docx'),lied);cases.push('lying-length.docx');
 const images=await require('./word-image-fixtures')();fs.writeFileSync(path.join(out,'image-valid.docx'),images.valid);for(const [name,bytes]of Object.entries(images.cases)){fs.writeFileSync(path.join(out,name+'.docx'),bytes);cases.push(name+'.docx');}
 fs.writeFileSync(path.join(out,'Test.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0-windows</TargetFramework><UseWindowsForms>true</UseWindowsForms><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable></PropertyGroup><ItemGroup><Compile Include="'+path.join(__dirname,'ExportWord.cs')+'" /><Compile Include="'+path.join(__dirname,'ImageCodec.cs')+'" /></ItemGroup></Project>');
 fs.writeFileSync(path.join(out,'NuGet.Config'),'<configuration><packageSources><clear /></packageSources></configuration>');
 fs.writeFileSync(path.join(out,'Program.cs'),`using MdDocPrototype;
var valid=File.ReadAllBytes(args[0]);ExportWord.ValidateBase64(Convert.ToBase64String(valid));Console.WriteLine("PASS valid browser DOCX");
var image=File.ReadAllBytes(Path.Combine(Path.GetDirectoryName(args[0])!,"image-valid.docx"));var cleaned=ExportWord.ValidateBase64(Convert.ToBase64String(image));using(var z=new System.IO.Compression.ZipArchive(new MemoryStream(cleaned))){foreach(var e in z.Entries.Where(e=>e.FullName.EndsWith(".png"))){using var stream=e.Open();using var memory=new MemoryStream();stream.CopyTo(memory);if(System.Text.Encoding.UTF8.GetString(memory.ToArray()).Contains("private-metadata"))throw new Exception("Metadata leak");}}Console.WriteLine("PASS valid PNG DOCX rebuilt without source metadata");
foreach(var p in args.Skip(1)){bool rejected=false;try{ExportWord.ValidateBase64(Convert.ToBase64String(File.ReadAllBytes(p)));}catch(Exception e) when(e is IOException or System.Xml.XmlException or InvalidDataException){rejected=true;}if(!rejected)throw new Exception("Accepted unsafe package: "+p);Console.WriteLine("PASS rejected "+Path.GetFileName(p));}
`);
 const dotnet=process.env.MDDOC_DOTNET || path.join(root,'test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe');
 if(!fs.existsSync(dotnet))throw Error('Set MDDOC_DOTNET to the absolute .NET SDK 8 dotnet.exe path.');
 const env={...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',DOTNET_GENERATE_ASPNET_CERTIFICATE:'false',DOTNET_CLI_HOME:path.join(out,'home')};
 for(const args of [['restore','Test.csproj','--configfile','NuGet.Config'],['run','--project','Test.csproj','--no-restore','--',path.join(out,'valid.docx'),...cases.map(n=>path.join(out,n))]]){
  const result=cp.spawnSync(dotnet,args,{cwd:out,env,encoding:'utf8'});process.stdout.write(result.stdout||'');process.stderr.write(result.stderr||'');if(result.status!==0)throw Error('Word validation runner failed');
 }
 console.log('PASS browser/stable semantic equivalence, size bound, '+cases.length+' hostile ZIP cases; lazy bundle '+Buffer.byteLength(bundle)+' bytes.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
