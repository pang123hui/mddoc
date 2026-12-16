const {contextBridge, ipcRenderer, webUtils} = require('electron');
const invoke = (name) => (...args) => ipcRenderer.invoke('mddoc:'+name,...args);
// Paths stay in the isolated preload. Renderer code receives a one-use token,
// never a general-purpose API for opening arbitrary filesystem paths.
const pendingDrops=new Map();let nextDrop=0,documentDropListener;
function forgetDrop(token){const drop=pendingDrops.get(token);if(drop)clearTimeout(drop.timer);pendingDrops.delete(token);return drop;}
window.addEventListener('dragover',event=>{if(Array.from(event.dataTransfer?.types||[]).includes('Files'))event.preventDefault();},true);
window.addEventListener('drop',event=>{
 const files=Array.from(event.dataTransfer?.files||[]);
 if(!files.length)return;
 event.preventDefault();
 if(!event.isTrusted)return;
 const documents=files.filter(file=>/\.(md|markdown|mdown|txt|c|h|json)$/i.test(file.name));
 if(!documents.length)return; // Preserve existing image insertion in the editor.
 event.stopImmediatePropagation();
 if(!documentDropListener)return;
 const token=String(++nextDrop);
 // Bound abandoned drops (for example, when the editor is already busy).
 if(pendingDrops.size>=20)forgetDrop(pendingDrops.keys().next().value);
 pendingDrops.set(token,{paths:documents.slice(0,21).map(file=>webUtils.getPathForFile(file)),expires:Date.now()+60000,timer:setTimeout(()=>forgetDrop(token),60000)});
 documentDropListener(token);
},true);
// A local link is a one-use capability for a real Ctrl-click in the rendered document,
// not an IPC API that accepts a path from page code.
let pendingLink,linkSequence=0,renderedLinkListener;
window.addEventListener('click',event=>{
 if(!event.isTrusted||!event.ctrlKey||event.altKey||event.shiftKey||event.metaKey||event.button!==0||!renderedLinkListener)return;
 const target=event.target;
 if(!target.closest?.('#editor-area'))return;
 const ir=target.closest('span[data-type="a"]');
 const marker=ir&&Array.from(ir.children).find(node=>node.classList.contains('vditor-ir__marker--link'));
 const href=marker?.textContent??target.closest('a')?.getAttribute('href');
 if(!href||href.startsWith('#')||href.length>4096)return;
 event.preventDefault();event.stopImmediatePropagation();
 const token=String(++linkSequence);
 pendingLink={token,href,expires:Date.now()+30000};
 renderedLinkListener(token);
},true);
contextBridge.exposeInMainWorld('desktop', Object.freeze({
  externalPrepare:invoke('external-prepare'), externalFinish:invoke('external-finish'),
  onExternalChange:callback=>{const listener=(_event,state)=>callback(state);ipcRenderer.on('mddoc:external-change',listener);return()=>ipcRenderer.removeListener('mddoc:external-change',listener);},
  onDocumentDrop:callback=>{documentDropListener=callback;return()=>{if(documentDropListener===callback)documentDropListener=undefined;};},
  openDropped:token=>{const drop=forgetDrop(token);if(!drop||drop.expires<Date.now())return Promise.reject(Error('拖入文件已失效，请重新拖入。'));return ipcRenderer.invoke('mddoc:open-dropped',drop.paths);},
  preflightEdit:invoke('preflight-edit'), activate:invoke('activate'), showTabMenu:invoke('tab-context-menu'), closeDocument:invoke('close-document'), closeOtherDocuments:invoke('close-other-documents'), closeReady:invoke('close-ready'), closeCancel:invoke('close-cancel'), rendererReady:invoke('renderer-ready'), bootstrap:invoke('bootstrap'), refreshPreferences:invoke('refresh-preferences'), clearRecent:invoke('clear-recent'), open:invoke('open'), newDocument:invoke('new'), save:invoke('save'), change:invoke('change'),
  onTabAction:callback=>{const listener=(_e,payload)=>callback(payload);ipcRenderer.on('mddoc:tab-action',listener);return()=>ipcRenderer.removeListener('mddoc:tab-action',listener);},
  hasPendingLaunch:()=>ipcRenderer.invoke('mddoc:has-pending-launch'),
  openLaunch:()=>ipcRenderer.invoke('mddoc:open-launch'),
  copyDocument:invoke('copy-document'), importImages:invoke('import-images'), chooseImages:invoke('choose-images'), exportFile:invoke('export'),
  help:invoke('help'), openLink:invoke('open-link'), preferences:invoke('preferences'),
  onRenderedLink:callback=>{renderedLinkListener=callback;return()=>{if(renderedLinkListener===callback)renderedLinkListener=undefined;};},
  openRenderedLink:(token,id,generation)=>{
   if(pendingLink?.token!==token)return Promise.reject(Error('链接操作已失效，请重新点击。'));
   const link=pendingLink;pendingLink=undefined;
   if(link.expires<Date.now())return Promise.reject(Error('链接操作已失效，请重新点击。'));
   return ipcRenderer.invoke('mddoc:open-rendered-link',id,generation,link.href);
  },
  onCommand:(callback)=>{const listener=(_e,command)=>callback(command);ipcRenderer.on('mddoc:command',listener);return()=>ipcRenderer.removeListener('mddoc:command',listener);}
}));

