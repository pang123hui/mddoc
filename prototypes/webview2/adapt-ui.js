'use strict';
// Prototype-only adaptation. Fail closed if the upstream functions change.
const fs = require('node:fs');
const path = require('node:path');
const oldReading = 'async function changeReading(changes){Object.assign(preferences,changes);applyReadingPreferences();try{await desktop.preferences({fontSize:preferences.fontSize,pageWidth:preferences.pageWidth});}catch(e){toast(e.message,true);}}';
const oldTheme = "if(id==='theme'){theme(preferences.theme==='dark'?'light':'dark');await desktop.preferences({theme:preferences.theme});return;}";
const transaction = `let prototypePreferenceBusy=false;
async function prototypePreferences(changes){
 if(prototypePreferenceBusy)return;
 prototypePreferenceBusy=true;
 const before={theme:preferences.theme,fontSize:preferences.fontSize,pageWidth:preferences.pageWidth};
 try{
  Object.assign(preferences,changes);applyReadingPreferences();theme(preferences.theme);
  await desktop.preferences({theme:preferences.theme,fontSize:preferences.fontSize,pageWidth:preferences.pageWidth});
 }catch(error){Object.assign(preferences,before);applyReadingPreferences();theme(before.theme);throw error;}
 finally{prototypePreferenceBusy=false;}
}
async function changeReading(changes){try{await prototypePreferences(changes);}catch(e){toast(e.message,true);}}`;
const pasteGuard = `function prototypeImagePasteAllowed(event){
 if(!document.hasFocus()||document.querySelector('dialog[open]')||operation)return false;
 const root=sourceMode?$('#source'):editor?.vditor?.ir?.element;
 if(!root||root.readOnly||root.getAttribute('contenteditable')==='false')return false;
 const target=event.target,focused=document.activeElement;
 if(!target||!focused||!(target===root||root.contains(target))||!(focused===root||root.contains(focused)))return false;
 if(!sourceMode&&target.closest?.('[contenteditable="false"]'))return false;
 return true;
}`;
function adapt(source){
 for(const text of [oldReading,oldTheme])if(source.split(text).length!==2)throw Error('Prototype preference adapter contract changed; review upstream renderer before building.');
 const recent=source.split('\n').find(line=>line.startsWith('function renderRecent(){'));
 if(!recent||source.split(recent).length!==2)throw Error('Prototype recent renderer contract changed');
 const render=`function renderRecent(){const container=$('#recent');container.replaceChildren();(preferences.recent||[]).slice(0,4).forEach(item=>{const b=document.createElement('button');b.textContent='↗  '+item.name;b.title=item.name;b.onclick=()=>run(async()=>{await flush();await loadDocument(await desktop.open(item.id));});container.append(b);});}`;
 const load='async function loadDocument(state){if(!state||state.busy||state.canceled)return;';
 const saved='async function acceptSavedDocument(state){if(state.id!==documentState.id)return;';
 for(const text of [load,saved])if(source.split(text).length!==2)throw Error('Prototype recent refresh contract changed');
 const successToast="toast('已保存到本地');";
 if(source.split(successToast).length!==2)throw Error('Prototype save notification contract changed');
 const imageBaseSet='editor.vditor.lute.SetLinkBase(state.imageBase);';
 if(!source.includes(imageBaseSet))throw Error('Prototype image base contract changed');
 const refresh="if(state.recent){preferences.recent=state.recent;renderRecent();}if(state.recentWarning)toast(state.recentWarning,true);";
 let output=source.replace(oldReading,transaction).replace(oldTheme,"if(id==='theme'){await prototypePreferences({theme:preferences.theme==='dark'?'light':'dark'});return;}").replace(recent,render).replace(load,load+refresh).replace(saved,saved+"const previousImageBase=documentState.imageBase;"+refresh).replace(successToast,"toast(state.recentWarning||'已保存到本地',!!state.recentWarning);");
 const begin=output.indexOf('async function acceptSavedDocument');const end=output.indexOf('\n',begin);const savedPart=output.slice(begin,end);
 const link='editor.vditor.lute.SetLinkBase(state.imageBase);';
 if(!savedPart.includes(link))throw Error('Prototype saved image refresh contract changed');
 const updated=savedPart.replace(link,link+"if(previousImageBase&&previousImageBase!==state.imageBase){for(const image of document.querySelectorAll('img[src]')){const src=image.getAttribute('src');if(src.startsWith(previousImageBase))image.setAttribute('src',state.imageBase+src.slice(previousImageBase.length));}}");
 output=output.slice(0,begin)+updated+output.slice(end);
 const imageFunction=output.split('\n').find(line=>line.startsWith('async function imageFiles(files){'));
 if(!imageFunction)throw Error('Prototype image import contract changed');
 const adaptedImage=imageFunction.replace('const items=[];','if(files.length>20)throw Error("每次最多导入 20 张图片。");const items=[];let inputBytes=0;').replace('file.size>24*1024*1024','file.size>4*1024*1024||(inputBytes+=file.size)>16*1024*1024').replace('24 MB','4 MiB（每批 16 MiB）').replace("toast('图片已归档到文档旁的 .assets 文件夹');","toast(results.errors?.length?results.errors.join('\\n'):'图片已归档到文档旁的 .assets 文件夹',!!results.errors?.length);");
 output=output.replace(imageFunction,adaptedImage);
 output+='\nwindow.desktop.onImageDrop(token=>run(async()=>{await flush();rememberSession();const images=await desktop.importDroppedImages(token,documentState.id);for(const item of images)await insert("\\n"+item.markdown+"\\n",true);if(images.errors?.length)toast(images.errors.join("\\n"),true);}));\n';
 const paste="if(files.some(f=>f.type.startsWith('image/'))){e.preventDefault();e.stopImmediatePropagation();run(()=>imageFiles(files));}";
 if(output.split(paste).length!==2)throw Error('Prototype image paste focus contract changed');
 output=output.replace(paste,"if(files.some(f=>f.type.startsWith('image/'))){e.preventDefault();e.stopImmediatePropagation();if(!prototypeImagePasteAllowed(e))return;run(()=>imageFiles(files));}");
 output=pasteGuard+'\n'+output+'\n'+fs.readFileSync(path.join(__dirname,'menu-selection.js'),'utf8');
 return output;
}
module.exports={adapt,transaction,pasteGuard};
if(require.main===module){
 const directory=process.argv[2];if(!directory)throw Error('Pass copied prototype UI directory');
 const file=path.join(directory,'renderer.js');fs.writeFileSync(file,adapt(fs.readFileSync(file,'utf8')));

}
