'use strict';
(() => {
  if (window !== window.top) return;
  let sequence = 0, wordBundle;
  const pending = new Map(), listeners = new Set(), dropListeners = new Set(), imageListeners = new Set();
  chrome.webview.addEventListener('message', event => {
    const message = event.data;
    if(message.imageDrop){for(const listener of imageListeners)listener(message.imageDrop);return;}
    if(message.documentDrop){for(const listener of dropListeners)listener(message.documentDrop);return;}
    if(message.dropError){if(typeof window.toast==='function')window.toast(message.dropError,true);return;}
    if (message.command) { for (const listener of listeners) listener(message.command); return; }
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    message.error ? request.reject(Error(message.error)) : request.resolve(message.result);
  });
  const call = name => (...args) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    chrome.webview.postMessage({ id, name, args });
  });
  const raw = Object.fromEntries(['activate','closeDocument','closeReady','bootstrap','open','openDropped','newDocument','save','change','importImages','importDroppedImages','chooseImages','exportFile','help','openLink','preferences','view'].map(name => [name, call(name)]));
  const loadWord = () => wordBundle ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'mddoc://app/word-export.js';
    script.onload = () => resolve(window.MdDocWordExport);
    script.onerror = () => { wordBundle = null; script.remove(); reject(Error('无法加载本地 Word 导出组件。')); };
    document.head.append(script);
  });
  window.desktop = Object.freeze({
    ...raw,
    async importImages(items,id) {
      if(!Array.isArray(items)||items.length<1||items.length>20)throw Error('每次可导入 1 至 20 张 PNG/JPEG 图片。');let total=0;
      const encoded=items.map(item=>{if(!(item.bytes instanceof Uint8Array)||item.bytes.length>4*1024*1024||(total+=item.bytes.length)>16*1024*1024)throw Error('单张图片最多 4 MiB，每批最多 16 MiB。');let binary='';for(let i=0;i<item.bytes.length;i+=32768)binary+=String.fromCharCode(...item.bytes.subarray(i,i+32768));return {name:String(item.name||'Image').slice(0,100),base64:btoa(binary)};});
      const result=await raw.importImages(encoded,id);result.images.errors=result.errors;return result.images;
    },
    async importDroppedImages(token,id){const result=await raw.importDroppedImages(token,id);result.images.errors=result.errors;return result.images;},
    onImageDrop(listener){imageListeners.add(listener);return ()=>imageListeners.delete(listener);},
    async chooseImages(id) {
      const result=await raw.chooseImages(id);
      if(result.errors?.length && typeof window.toast==='function') window.toast(result.errors.join("\n"),true);
      return result.images;
    },
    async exportFile(kind, payload, id) {
      if (kind !== 'docx') return raw.exportFile(kind, payload, id);
      const boot = await raw.bootstrap();
      if (boot.document.id !== id) throw Error('当前文档已改变，请重新导出 Word。');
      const exporter = await loadWord();
      const warnings=new Set();const base64 = await exporter.toBase64(boot.document.text, { title: boot.document.name,imageBase:boot.document.imageBase,onWarning:message=>warnings.add(message) });
      return raw.exportFile('docx', { base64,warnings:[...warnings] }, id);
    },
    onCommand(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    onDocumentDrop(listener){dropListeners.add(listener);return ()=>dropListeners.delete(listener);}
  });
  window.addEventListener('DOMContentLoaded', () => {
    document.querySelector('.brand small').textContent = 'WEBVIEW2 PROTOTYPE · EXPERIMENTAL RECOVERY';
    document.title = 'MdDoc WebView2 PROTOTYPE';
  });
  const hasFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
  window.addEventListener('dragover',e=>{if(hasFiles(e)){e.preventDefault();e.stopImmediatePropagation();}},true);
  window.addEventListener('drop',e=>{
    if(!hasFiles(e))return;
    e.preventDefault();e.stopImmediatePropagation();
    try{chrome.webview.postMessageWithAdditionalObjects({kind:'markdown-drop'},Array.from(e.dataTransfer.files));}
    catch(error){if(typeof window.toast==='function')window.toast('无法使用原生文件拖入，请使用“打开”选择文件。',true);}
  },true);
  // IR links remain editable on ordinary clicks. Ctrl+click explicitly requests
  // the same per-action native confirmation used by ordinary anchors.
  document.addEventListener('click', event => {
    if(!event.ctrlKey||event.shiftKey||event.altKey||event.metaKey||event.button!==0)return;
    const link=event.target.closest?.('#editor-area span[data-type="a"]');
    if(!link)return;
    const marker=Array.from(link.children).find(child=>child.classList.contains('vditor-ir__marker--link'));
    if(!marker)return;
    event.preventDefault();event.stopImmediatePropagation();
    raw.openLink(marker.textContent).catch(error=>window.toast?.(error.message,true));
  },true);
  document.addEventListener('keydown', event => {
    if(event.isComposing||event.keyCode===229||event.getModifierState?.('AltGraph')||event.metaKey)return;
    const key=event.key.toLowerCase();let command,view;
    if(!event.ctrlKey&&!event.altKey&&!event.shiftKey){if(key==='f8')command='focus';if(key==='f11')view='fullscreen';}
    if(event.ctrlKey&&!event.altKey){
      if(event.shiftKey)command=({s:'save-as',p:'palette',tab:'previous-tab'})[key];
      else command=({n:'new',o:'open',s:'save',p:'export-pdf',w:'close-tab','/':'source',f:'find',tab:'next-tab'})[key];
      if(!event.shiftKey&&key==='0')view='reset';
      if((key==='+'||key==='=')&&(!event.shiftKey||key==='+'))view='in';
      if(!event.shiftKey&&key==='-')view='out';
    }
    if(event.ctrlKey&&event.altKey&&!event.shiftKey)command=({f:'replace',o:'switch-document'})[key];
    if(!command&&!view)return;event.preventDefault();event.stopImmediatePropagation();if(event.repeat)return;
    if(document.querySelector('dialog[open]'))return;
    if(view){raw.view(view).catch(error=>window.toast?.(error.message,true));return;}
    for(const listener of listeners)listener(command);
  }, true);
})();
