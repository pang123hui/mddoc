'use strict';
// Verify staged portable release against owned source + the pre-pack data hash snapshot.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const asar=require('@electron/asar'),JSZip=require('jszip');
const root=path.resolve(__dirname,'..'),pkg=require('../package.json'),portable=path.join(root,'dist','win-unpacked');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const snapshotPath=process.argv[2];if(!snapshotPath)throw Error('Pass a pre-pack data hash snapshot path.');
(async()=>{const before=JSON.parse(fs.readFileSync(path.resolve(snapshotPath),'utf8')),archive=path.join(portable,'resources','app.asar'),checked=[];
 function owned(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,item.name);if(item.isDirectory()){if(item.name!=='vendor')owned(file);}else checked.push(path.relative(root,file));}}
 owned(path.join(root,'src'));checked.push(path.join('src','ui','vendor','help-data.json.gz'),path.join('src','ui','vendor','changelog.txt'),path.join('src','ui','vendor','vditor','dist','js','lute','lute.min.js'),path.join('src','ui','vendor','vditor','dist','index.min.js'));
 for(const relative of checked)assert.deepEqual(asar.extractFile(archive,relative),fs.readFileSync(path.join(root,relative)),'Packaged source differs: '+relative);
 const packed=JSON.parse(asar.extractFile(archive,'package.json'));for(const key of ['name','version','main','author','license','dependencies'])assert.deepEqual(packed[key],pkg[key],'Runtime metadata differs: '+key);
 for(const name of ['README.md','LICENSE','THIRD-PARTY-NOTICES.txt','CHANGELOG.md'])assert.deepEqual(fs.readFileSync(path.join(portable,name)),fs.readFileSync(path.join(root,name)),name+' differs');
 let afterDataCount=0;function countData(dir){if(!fs.existsSync(dir))return;for(const item of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,item.name);if(item.isDirectory())countData(file);else if(item.isFile())afterDataCount++;}}countData(path.join(portable,'data'));assert.equal(afterDataCount,before.files.length,'Portable data file count changed');
 for(const file of before.files){const target=path.join(portable,'data',file.path);assert(fs.existsSync(target),'Missing portable data: '+file.path);assert.equal(digest(fs.readFileSync(target)),file.sha256,'Portable data changed: '+file.path);}
 const zipPath=path.join(root,'dist',`MdDoc-${pkg.version}-Windows-x64.zip`),zip=await JSZip.loadAsync(fs.readFileSync(zipPath)),entries=Object.keys(zip.files);
 assert(entries.some(name=>name==='MdDoc.exe'));assert(entries.some(name=>name==='CHANGELOG.md'));assert(!entries.some(name=>/(^|\/)data(\/|$)/i.test(name)),'ZIP must exclude private data');
 const zipMatchedFiles=['MdDoc.exe','resources/app.asar','README.md','LICENSE','THIRD-PARTY-NOTICES.txt','CHANGELOG.md'];
 for(const relative of zipMatchedFiles){assert(zip.file(relative),'ZIP missing: '+relative);assert.equal(digest(await zip.file(relative).async('nodebuffer')),digest(fs.readFileSync(path.join(portable,...relative.split('/')))),'ZIP differs from validated portable file: '+relative);}

 const report={version:pkg.version,zipMatchedFiles,sourceFiles:checked.length,preservedDataFiles:before.files.length,zipEntries:entries.length,zipBytes:fs.statSync(zipPath).size,asarSha256:digest(fs.readFileSync(archive)),zipSha256:digest(fs.readFileSync(zipPath))};
 fs.writeFileSync(path.join(root,'test-output','release-integrity-'+pkg.version+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
