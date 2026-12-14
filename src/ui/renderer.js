'use strict';
const isRaw=state=>['txt','c','h','json'].includes(state?.kind);
const rawLabel=state=>({txt:'TXT 纯文本',c:'C 原文',h:'H 原文',json:'JSON 原文'}[state?.kind]||'原文');
const $=s=>document.querySelector(s), CDN='mddoc://app/vendor/vditor';
const bootPromise=desktop.bootstrap();
let editor,documentState,baseline='',cleanText='',sourceMode=false,loading=false,changedTimer,toastTimer,preferences={},operation=false,search,palette,editRevision=0,outlineItems=[],outlineKey='',outlineButtons=[],activeOutline=-1,outlineTopLevel=false,richHydrated=true,help,documentSwitcher,commandItems,serializationCache,viewportLayout,toolbarLayout,calloutEditor;
const sessions=new Map();let tabs=[],session=null,sourceScroll=0,richScroll=0,visibleTabId=null;
let composition=null;
const externalPending=new Map(),externalNotices=new Map(),changeRequests=new Set();
const externalRetained=new Map();
let externalTimer=null,externalRunning=false,externalUncertain=false,externalRetry=null;
desktop.onExternalChange(queueExternalChange);
function queueExternalChange(event){
 if(!event||typeof event.id!=='string'||!Number.isInteger(event.version))return;
 const retained=externalRetained.get(event.id);
 if(retained&&retained.generation===event.generation&&retained.version===event.version)return;
 if(retained)externalRetained.delete(event.id);
 const previous=externalPending.get(event.id)||externalNotices.get(event.id);
 if(previous&&previous.version>event.version)return;
 if(event.status==='unchanged'){externalPending.delete(event.id);externalNotices.delete(event.id);renderExternalNotice();return;}
 externalPending.set(event.id,event);scheduleExternalChanges();
}
function scheduleExternalChanges(){if(!externalTimer&&!externalUncertain&&[...externalPending.keys()].some(id=>sessions.has(id)))externalTimer=setTimeout(()=>{externalTimer=null;drainExternalChanges().catch(error=>toast(error.message,true));},100);}
function retainExternalVersion(){const event=externalNotices.get(documentState.id);if(event){if(externalRetained.size>=20)externalRetained.delete(externalRetained.keys().next().value);externalRetained.set(event.id,{generation:event.generation,version:event.version});externalPending.delete(event.id);}externalNotices.delete(documentState.id);renderExternalNotice();}
function renderExternalNotice(){
 const box=$('#external-notice');if(!box)return;
 const event=externalNotices.get(documentState?.id);box.hidden=!event&&!externalUncertain;$('#external-retry').hidden=!externalUncertain;for(const id of ['external-keep','external-reload','external-save-as'])$('#'+id).disabled=externalUncertain;if(externalUncertain){$('#external-message').textContent='加载确认或显示恢复尚未完成，编辑和保存已暂停。请重试恢复，保留此窗口。';return;}if(!event)return;
 $('#external-message').textContent=event.status==='missing'?'原文件已删除或移动。当前内容仍保留，请另存或在保存时明确选择重新创建。':event.status==='error'?(event.message||'无法安全读取外部文件，当前内容保持不变。'):'磁盘文件已改变。当前编辑和撤销记录仍保留。';
 $('#external-reload').hidden=event.status!=='changed';
}
function externalSessionDirty(owner){return owner.state.readOnly?!!owner.state.dirty:owner.cleanText===null||owner.history.text!==owner.cleanText;}
async function drainExternalChanges(){
 if(externalRunning||externalUncertain)return;
 if(!editor||!session||loading||operation||composition){if(externalPending.size)scheduleExternalChanges();return;}
 externalRunning=true;
 try{for(const [id,event] of externalPending){
  if(loading||operation||composition)break;
  const owner=sessions.get(id);if(!owner){if(!tabs.some(tab=>tab.id===id))externalPending.delete(id);continue;}
  if((owner.state.generation||0)!==event.generation){externalPending.delete(id);continue;}
  externalPending.delete(id);
  if(event.status!=='changed'){externalNotices.set(id,event);renderExternalNotice();continue;}
  if(owner===session){captureEdit();owner.cleanText=cleanText;owner.state=documentState;}
  if(externalSessionDirty(owner)){externalNotices.set(id,event);renderExternalNotice();continue;}
  await reloadExternal(event,false);
 }}finally{externalRunning=false;if(externalPending.size)scheduleExternalChanges();}
}
// Unlike normal commands this path never settles composition, blurs, or activates a tab.
async function reloadExternal(event,discard){
 if(externalUncertain||loading||operation||composition){externalPending.set(event.id,event);scheduleExternalChanges();return;}
 const owner=sessions.get(event.id);if(!owner)return;
 const active=owner===session,focused=document.activeElement,activeView=captureSelection(true);
 let token,applied=false,old,uncertain=false;
 operation=true;
 try{
  // Even an inactive reload briefly locks the shared editor and cancels its
  // debounce. Preserve the active tab's latest committed input first.
  captureEdit();session.cleanText=cleanText;session.state=documentState;
  if(!discard&&externalSessionDirty(owner)){externalNotices.set(event.id,event);renderExternalNotice();return;}
  // Drain every older change request before reserving a new content generation.
  clearTimeout(changedTimer);clearTimeout(editor.vditor?.ir?.processTimeoutId);setEditLocked(true);await Promise.all([...changeRequests]);
  await syncCommitted();
  const result=await desktop.externalPrepare(event.id,event.generation,event.version,discard);
  if(result?.busy){externalPending.set(event.id,event);return;}
  if(!result?.token||!result.document)return;
  token=result.token;
  old={owner,state:owner.state,history:owner.history,cleanText:owner.cleanText,baseline:owner.baseline,renderedText:owner.renderedText,hydratedText:owner.hydratedText,view:active?captureSelection(true):owner.view,mode:active?sourceMode:owner.mode};
  try{applyExternalDocument(result.document,owner,old.view,focused);applied=true;}
  catch(error){try{restoreExternalSnapshot(old,focused);}catch(restoreError){uncertain=true;externalRetry=async()=>{restoreExternalSnapshot(old,focused);await desktop.externalFinish(event.id,token,false);};throw restoreError;}await desktop.externalFinish(event.id,token,false);token=null;throw error;}
  let committed;
  try{committed=await desktop.externalFinish(event.id,token,true);}
  catch{try{committed=await desktop.externalFinish(event.id,token,true);}catch(error){uncertain=true;externalRetry=async()=>{const confirmed=await desktop.externalFinish(event.id,token,true);if(!confirmed||confirmed.canceled||confirmed.stale)throw Error('加载确认仍未完成。');owner.state=confirmed;if(active)documentState=confirmed;tabs=confirmed.tabs||tabs;externalNotices.delete(event.id);externalRetained.delete(event.id);renderTabs();};throw error;}}
  if(!committed||committed.canceled||committed.stale){restoreExternalSnapshot(old,focused);throw Error('外部文件加载未确认，已保留原内容。');}
  owner.state=committed;if(active)documentState=committed;
  tabs=committed.tabs||tabs;externalNotices.delete(event.id);externalRetained.delete(event.id);renderTabs();renderExternalNotice();
 }catch(error){
  if(uncertain){externalUncertain=true;renderExternalNotice();toast('加载确认或显示恢复失败。为保护内容已暂停编辑和保存，请点击“重试恢复”。',true);}
  else{externalNotices.set(event.id,{...event,status:'error',message:error.message});renderExternalNotice();toast(error.message,true);}
 }finally{
  if(token&&!applied&&!uncertain)await desktop.externalFinish(event.id,token,false).catch(()=>{});
  loading=false;if(!externalUncertain){operation=false;setEditLocked(false);if(document.activeElement===focused||document.activeElement===document.body)restoreExternalView(activeView,focused);}
 }
}
function applyExternalDocument(state,owner,view,focused){
 const active=owner===session,text=state.text.replace(isRaw(state)?/\r\n?/g:/\r\n/g,'\n');
 owner.state={...state};owner.history=MdDocHistory.create(text,{maxBytes:2*1024*1024});owner.cleanText=text;owner.baseline=null;owner.renderedText=null;owner.hydratedText=null;owner.view=view;
 if(!active)return;
 loading=true;editRevision++;clearTimeout(changedTimer);clearTimeout(editor.vditor.ir.processTimeoutId);search?.cancelPending?.();statistics.cancel();lineStatus.pause();
 documentState=owner.state;cleanText=text;baseline=null;sourceMode=isRaw(state)||sourceMode;richHydrated=!sourceMode;
 serializationCache?.invalidate();viewportLayout?.reset(sourceMode?0:text.length);
 if(isRaw(state))editor.vditor.ir.element.replaceChildren();else{editor.vditor.options.preview.markdown.linkBase=state.imageBase;editor.vditor.lute.SetLinkBase(state.imageBase);setRichValue(sourceMode?'':text);}
 if(!sourceMode){MdDocTables.apply(editor.vditor.ir.element);owner.renderedText=editor.getValue();baseline=savedBaseline(text,owner.renderedText);owner.baseline=baseline;}
 $('#source').value=text;$('#filename').textContent=state.name;$('#filepath').textContent=state.path||'';$('#filepath').title=state.path||'';$('#eol').textContent=state.eol;
 outlineKey='';updateMode();loading=false;status(text);outline();historyIcons();search?.refresh();lineStatus.connect();lineStatus.remember(cleanText,baseline,{owner:documentState.id,useCurrent:!sourceMode&&baseline!==null&&owner.renderedText===baseline});
 restoreExternalView(view,focused);
}
function restoreExternalView(view,focused){
 // Never focus the editor when a search, toolbar, or other control owned focus.
 if(focused?.closest('#editor-area')&&(focused===$('#source')||editor.vditor.ir.element.contains(focused))){restoreSelection(view);return;}
 const scroller=sourceMode?$('#source'):editor.vditor.ir.element;scroller.scrollTop=view?.scroll||0;
}
function restoreExternalSnapshot(old,focused){
 const owner=old.owner;
 Object.assign(owner,{state:old.state,history:old.history,cleanText:old.cleanText,baseline:old.baseline,renderedText:old.renderedText,hydratedText:old.hydratedText,view:old.view,mode:old.mode});
 if(owner===session){documentState=old.state;cleanText=old.cleanText;baseline=old.baseline;sourceMode=old.mode;loading=true;updateMode();$('#filename').textContent=old.state.name;$('#eol').textContent=old.state.eol;if(sourceMode)$('#source').value=old.history.text;else{setRichValue(old.history.text);MdDocTables.apply(editor.vditor.ir.element);owner.renderedText=editor.getValue();}loading=false;status(old.history.text);outline();historyIcons();search?.refresh();lineStatus.remember(cleanText,baseline,{owner:documentState.id});restoreExternalView(old.view,focused);}
}
// Programmatic setValue schedules a redundant DOM-to-Markdown read for Vditor's
// disabled counter/cache/native history. MdDoc synchronizes explicitly below.
function setRichValue(text){viewportLayout?.reset(text.length);serializationCache?.invalidate();editor.setValue(text,true);clearTimeout(editor.vditor.ir.processTimeoutId);}
// Focusing an already-focused contenteditable after setValue may leave no Range.
function focusRich(){editor.focus();const root=editor.vditor.ir.element,selection=getSelection();if(!selection.rangeCount||!root.contains(selection.getRangeAt(0).startContainer)){const range=document.createRange();range.selectNodeContents(root);range.collapse(true);selection.removeAllRanges();selection.addRange(range);}}
// scrollTop may synchronously lay out a large textarea after each input. History
// snapshots use passive-scroll caches; explicit document navigation can refresh them.
function captureSelection(freshScroll=false){if(sourceMode){const el=$('#source');if(freshScroll)sourceScroll=el.scrollTop;return {mode:'source',start:el.selectionStart,end:el.selectionEnd,direction:el.selectionDirection,scroll:sourceScroll};}const root=editor.vditor.ir.element,sel=getSelection(),viewportAnchor=freshScroll?viewportLayout?.capture():viewportLayout?.cached();if(freshScroll)richScroll=root.scrollTop;if(!sel.rangeCount||!root.contains(sel.anchorNode))return {mode:'rich',scroll:richScroll,viewportAnchor};const r=sel.getRangeAt(0),nodePath=n=>{const out=[];while(n&&n!==root){out.unshift([...n.parentNode.childNodes].indexOf(n));n=n.parentNode;}return out;};return {mode:'rich',startPath:nodePath(r.startContainer),start:r.startOffset,endPath:nodePath(r.endContainer),end:r.endOffset,backward:sel.anchorNode===r.endContainer&&sel.anchorOffset===r.endOffset&&!r.collapsed,scroll:richScroll,viewportAnchor};}
function richCaretRange(root,view){const at=path=>path.reduce((n,i)=>n.childNodes[i],root),a=at(view.startPath||[]),b=at(view.endPath||[]),range=document.createRange();range.setStart(a,Math.min(view.start||0,a.nodeType===3?a.length:a.childNodes.length));range.setEnd(b,Math.min(view.end||0,b.nodeType===3?b.length:b.childNodes.length));return range;}
function applyRichCaret(range,backward){const sel=getSelection();sel.removeAllRanges();sel.addRange(range);if(backward)sel.setBaseAndExtent(range.endContainer,range.endOffset,range.startContainer,range.startOffset);}
function restoreRichCaret(root,view){try{applyRichCaret(richCaretRange(root,view),view.backward);}catch{}}
function restoreSelection(view){if(!view)return;if(sourceMode){const el=$('#source');el.focus({preventScroll:true});el.setSelectionRange(Math.min(view.start||0,el.value.length),Math.min(view.end||0,el.value.length),view.direction||'none');sourceScroll=view.scroll||0;el.scrollTop=sourceScroll;}else{const root=editor.vditor.ir.element;focusRich();if(view.mode==='rich')restoreRichCaret(root,view);richScroll=view.scroll||0;root.scrollTop=richScroll;viewportLayout?.restore(view.viewportAnchor);}}
function historyIcons(){if(!editor?.vditor?.toolbar)return;for(const name of ['undo','redo']){const el=editor.vditor.toolbar.elements[name]?.querySelector('button');if(el){const available=name==='undo'?session?.history.canUndo:session?.history.canRedo;el.classList.toggle('vditor-menu--disabled',!available);el.setAttribute('aria-disabled',String(!available));}}}
function captureEdit(value,group=false){if(!session||loading||composition||documentState?.readOnly)return;const text=typeof value==='string'?value:current();if(sourceMode||text!==session.renderedText){session.history.record(text,captureSelection(),group);if(!sourceMode)session.renderedText=text;}documentState.dirty=cleanText===null||session.history.text!==cleanText;historyIcons();}
function renderTabs(reveal=false){renderExternalNotice();if(externalPending.size)scheduleExternalChanges();const bar=$('#document-tabs');bar.replaceChildren();for(const tab of tabs){const state=sessions.get(tab.id)?.state||tab,row=document.createElement('div');row.className='document-tab';row.dataset.documentId=tab.id;row.classList.toggle('active',tab.id===documentState.id);row.addEventListener('mousedown',e=>{if(e.button===1)e.preventDefault();});row.addEventListener('auxclick',e=>{if(e.button===1){e.preventDefault();closeTab(tab.id);}});const b=document.createElement('button');b.className='tab-select';b.setAttribute('role','tab');b.setAttribute('aria-selected',String(tab.id===documentState.id));b.textContent=(state.dirty?'● ':'')+state.name;b.title=state.path||state.name;b.onclick=()=>switchTab(tab.id);const close=document.createElement('button');close.className='tab-close';close.textContent='×';close.title='关闭 '+state.name;close.setAttribute('aria-label',close.title);close.onclick=()=>closeTab(tab.id);row.append(b,close);bar.append(row);}const add=document.createElement('button');add.className='tab-new';add.textContent='+';add.title='新建文档 Ctrl+N';add.onclick=()=>command('new');bar.append(add);if(reveal||visibleTabId!==documentState.id)bar.querySelector('.document-tab.active')?.scrollIntoView({block:'nearest',inline:'nearest'});visibleTabId=documentState.id;documentSwitcher?.setCommands(tabs.map(tab=>({id:tab.id,label:(tab.dirty?'● ':'')+tab.name,keywords:tab.path||'',run:()=>switchTab(tab.id)})));}
function setEditLocked(locked){if(locked)hideLinkHint();$('#source').readOnly=locked||!!documentState?.readOnly;toolbarLayout?.setLocked(locked||!!documentState?.readOnly);editor?.vditor?.ir?.element.setAttribute('contenteditable',String(!locked&&!documentState?.readOnly&&!isRaw(documentState)));$('#editor-area').toggleAttribute('data-busy',locked);$('#editor-area').setAttribute('aria-busy',String(locked));}
function rememberSession(){if(!session)return;session.state={...documentState};session.mode=sourceMode;session.view=captureSelection(true);session.cleanText=cleanText;session.baseline=baseline;session.history.boundary();}
async function switchTab(id){if(id===documentState.id)return;await run(async()=>{await flush();rememberSession();await loadDocument(await desktop.activate(id));});}
async function closeTab(id=documentState.id){await run(async()=>{await flush();rememberSession();const result=await desktop.closeDocument(id);if(!result||result.busy)return;tabs=result.tabs;if(result.canceled){renderTabs();return;}sessions.delete(id);lineStatus.forget(id);externalPending.delete(id);externalNotices.delete(id);externalRetained.delete(id);await loadDocument(result);});}
async function closeOtherTabs(keepId=documentState.id){await run(async()=>{await flush();rememberSession();const result=await desktop.closeOtherDocuments(keepId);if(!result||result.busy)return;tabs=result.tabs;for(const closedId of result.closedIds||[]){sessions.delete(closedId);lineStatus.forget(closedId);externalPending.delete(closedId);externalNotices.delete(closedId);externalRetained.delete(closedId);}if(result.closedIds?.length){if(documentState.id!==result.id)await loadDocument(result);else{documentState={...result};session.state=documentState;renderTabs();}}else renderTabs();});}
async function historyStep(direction){if(loading||operation||!session||documentState?.readOnly||composition&&!composition.ended)return;if(composition)await settleComposition();captureEdit();session.history.boundary();const result=session.history[direction]();if(!result)return;loading=true;editRevision++;if(sourceMode)$('#source').value=result.text;else{clearTimeout(editor.vditor.ir.processTimeoutId);setRichValue(result.text);MdDocTables.apply(editor.vditor.ir.element);session.renderedText=editor.getValue();}loading=false;restoreSelection(result.selection);documentState.dirty=cleanText===null||session.history.text!==cleanText;historyIcons();status(session.history.text);outline();search?.refresh();await flush();}
// Provisional spelling never enters shared history or recovery. Native event
// dispatch can run microtasks between capture and Vditor's target listeners.
function finishComposition(pending){
 if(composition!==pending)return;
 clearTimeout(pending.timer);composition=null;
 try{if(session===pending.owner&&!loading){onInput();session.history.boundary();}}
 catch(error){pending.error=error;if(!pending.waiting)toast(error.message||String(error),true);}
 finally{pending.resolve();}
}
function startComposition(e){
 if(loading||!session||documentState?.readOnly||!e.target.closest('#editor-area'))return;
 if(composition?.ended){const previous=composition;finishComposition(previous);if(previous.error)return;}
 if(composition)return;
 captureEdit();session.history.boundary();session.history.select(captureSelection());
 clearTimeout(changedTimer);
 // Flush the already committed snapshot, never the subsequently changing DOM.
 syncCommitted().catch(error=>toast(error.message||String(error),true));
 const pending={owner:session,target:e.target,ended:false,timer:null};
 pending.done=new Promise(resolve=>{pending.resolve=resolve;});composition=pending;
}
function endComposition(e){
 const pending=composition;if(!pending||pending.target!==e.target)return;
 pending.ended=true;
 // Allow target/bubble handlers and their next-task final input to settle.
 // A new composition explicitly closes this one before changing the DOM.
 pending.timer=setTimeout(()=>{pending.timer=setTimeout(()=>finishComposition(pending),0);},0);
}
async function settleComposition(){
 const pending=composition;if(!pending)return;
 // Chromium can silently commit contenteditable composition on blur without an
 // end event. Leave its native candidate state untouched and ask for completion.
 if(!pending.ended&&!sourceMode)throw Error('请先完成或取消输入法候选，再重试。');
 pending.waiting=true;
 const refocus=!pending.ended&&document.activeElement===pending.target;
 if(!pending.ended){pending.target.blur();await new Promise(resolve=>setTimeout(resolve,0));}
 if(pending.ended)await pending.done;
 if(refocus&&session===pending.owner&&document.activeElement===document.body)pending.target.focus({preventScroll:true});
 if(pending.error)throw pending.error;
 if(composition){pending.waiting=false;throw Error('请先完成或取消输入法候选，再重试。');}
}
function historyAction(direction){return historyStep(direction).catch(error=>toast(error.message||String(error),true));}
// Pointer focus changes precede click handlers. Protect active rich candidates
// before app controls can blur the editor and implicitly commit raw spelling.
function guardCompositionControl(e){
 const pending=composition;
 if(!pending||pending.ended||sourceMode)return;
 const control=e.target.closest('button,a,input,select,textarea,[role="button"],[role="tab"]');
 if(!control||pending.target.contains(control))return;
 e.preventDefault();e.stopImmediatePropagation();
 if(!pending.controlBlocked){pending.controlBlocked=true;toast('请先完成或取消输入法候选，再重试。',true);}
}
function installHistory(){for(const type of ['pointerdown','mousedown','click'])document.addEventListener(type,guardCompositionControl,true);document.addEventListener('compositionstart',startComposition,true);document.addEventListener('compositionend',endComposition,true);const undo=editor.vditor.undo;undo.undo=()=>historyAction('undo');undo.redo=()=>historyAction('redo');undo.addToUndoStack=()=>historyIcons();undo.recordFirstPosition=()=>{};undo.resetIcon=()=>historyIcons();document.addEventListener('beforeinput',e=>{if(!e.target.closest('#editor-area'))return;if(documentState?.readOnly){e.preventDefault();return;}if(e.inputType==='historyUndo'||e.inputType==='historyRedo'){e.preventDefault();historyAction(e.inputType==='historyUndo'?'undo':'redo');}else{if(composition?.ended&&!e.isComposing&&!/Composition/.test(e.inputType||''))finishComposition(composition);if(!composition)session?.history.select(captureSelection());}},true);document.addEventListener('keydown',e=>{if(e.isComposing||!(e.ctrlKey||e.metaKey))return;const key=e.key.toLowerCase();if((key==='z'||key==='y')&&e.target.closest('#editor-area')){e.preventDefault();e.stopImmediatePropagation();historyAction(key==='y'||e.shiftKey?'redo':'undo');}},true);}

const lineStatus=MdDocLineStatus.create({getEditor:()=>editor,isSource:()=>sourceMode,getText:()=>current(),isLoading:()=>loading,isDirty:()=>!!documentState?.dirty,preserveSerialization:callback=>serializationCache?serializationCache.withoutCaching(callback):callback()});
function toast(message,error=false){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').style.background=error?'#8a493c':'';$('#toast').hidden=false;toastTimer=setTimeout(()=>$('#toast').hidden=true,error?6500:3200);}
function current(){return sourceMode?$('#source').value:editor.getValue();}
async function flush(){if(!documentState||loading)return;if(composition)await settleComposition();clearTimeout(changedTimer);if(documentState.readOnly){await syncCommitted();return;}const live=current();captureEdit(live);await syncCommitted(live);}
async function syncCommitted(live=session.history.text){const state=documentState,revision=editRevision,text=session.history.text,dirty=state.readOnly?state.dirty:cleanText===null||text!==cleanText;const request=desktop.change(state.id,state.readOnly?state.text:dirty?text:state.text,dirty,state.generation||0);changeRequests.add(request);let accepted;try{accepted=await request;}finally{changeRequests.delete(request);}if(!accepted)throw Error('文档标签已关闭，无法同步草稿。');if(documentState.id!==state.id)return;if(editRevision===revision){documentState.dirty=dirty;status(live);}}
const rawAssist=MdDocRawAssist.create({getState:()=>documentState,getText:()=>current(),onError:e=>toast(e.message,true)});
const statistics=MdDocStatistics.create({publish(chars,owner){if(owner!==documentState?.id)return;$('#count').textContent=chars.toLocaleString()+' \u5b57\u7b26';$('#reading-time').textContent=Math.max(1,Math.ceil(chars/500))+' \u5206\u949f\u9605\u8bfb';}});
window.addEventListener('pagehide',()=>{statistics.cancel();rawAssist.dispose();clearTimeout(launchTimer);});
function status(text=current()){if(session)session.state=documentState;const tab=tabs.find(t=>t.id===documentState.id);if(tab&&tab.dirty!==documentState.dirty){tab.dirty=documentState.dirty;renderTabs();}lineStatus.schedule();$('#dirty-dot').hidden=!documentState.dirty;$('#save-state').textContent=documentState.dirty?'有未保存的修改':(documentState.path?'已保存到本地':'本地文档 · 尚未保存');statistics.update(text,documentState.id);rawAssist.update(documentState,text);}
function onInput(value){if(loading||composition)return;if(documentState?.readOnly){$('#source').value=session.history.text;return;}outlineTopLevel=false;editRevision++;const text=typeof value==='string'?value:current();viewportLayout?.update(text.length);viewportLayout?.scheduleCapture();captureEdit(text,true);status(text);search?.refresh();clearTimeout(changedTimer);changedTimer=setTimeout(()=>{flush().then(refreshCalloutReferences).catch(e=>toast(e.message,true));outline();},250);}
function outline(){const nav=$('#outline');if(isRaw(documentState)){outlineItems=[];}else if(sourceMode){outlineItems=MdDocEditorTools.headings($('#source').value);}else{outlineItems=[...editor.vditor.ir.element.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(h=>!h.closest('.vditor-ir__preview')).map(h=>{return {level:Number(h.tagName[1]),text:MdDocEditorTools.richHeadingText(h),element:h};});}outlineTopLevel=!sourceMode&&outlineItems.every(h=>h.element.parentElement===editor.vditor.ir.element);const key=(documentState?.kind||'markdown')+JSON.stringify(outlineItems.map(h=>[h.level,h.text]));if(key!==outlineKey||!nav.childNodes.length){outlineKey=key;const fragment=document.createDocumentFragment();if(!outlineItems.length){const empty=document.createElement('div');empty.className='empty';empty.textContent=isRaw(documentState)?rawLabel(documentState)+'不生成 Markdown 大纲。':'写一个标题，大纲会在这里出现。';fragment.append(empty);}outlineItems.forEach((h,i)=>{const b=document.createElement('button');b.textContent=h.text;b.title=h.text;b.dataset.index=String(i);b.style.paddingLeft=(12+(h.level-1)*11)+'px';fragment.append(b);});nav.replaceChildren(fragment);outlineButtons=[...nav.querySelectorAll('button')];activeOutline=-1;}updateActiveOutline();}
// Ordinary top-level headings follow document flow. Nested headings retain the
// exhaustive geometry path because table/quote/list layouts need not be monotone.
// Read live geometry (no stale position cache) and mutate only changed buttons.
function setActiveOutline(index){
 if(index===activeOutline)return;
 const old=outlineButtons[activeOutline],next=outlineButtons[index];
 if(old){old.classList.remove('active');old.removeAttribute('aria-current');}
 if(next){next.classList.add('active');next.setAttribute('aria-current','location');}
 activeOutline=index;
}
function updateActiveOutline(){
 let index=-1;
 if(sourceMode)index=MdDocEditorTools.lastAtOrBefore(outlineItems.length,i=>outlineItems[i].start,$('#source').selectionStart);
 else {
  const root=editor?.vditor?.ir?.element;
  if(root){
   const top=root.getBoundingClientRect().top+36;
   if(outlineTopLevel)index=MdDocEditorTools.lastAtOrBefore(outlineItems.length,i=>outlineItems[i].element.getBoundingClientRect().top,top);
   else outlineItems.forEach((h,i)=>{if(h.element?.getBoundingClientRect().top<=top)index=i;});
  }
 }
 setActiveOutline(index);
}
function searchRangeVisible(range,root){
 const p=range.getBoundingClientRect(),v=root.getBoundingClientRect();
 return p.height>0&&p.bottom>v.top&&p.top<v.bottom&&p.right>=v.left&&p.left<v.right;
}
function captureSearchCloseState(closing=false){
 if(loading||operation||composition||!session)return null;
 if(sourceMode){
  if(!closing)return null;
  const input=$('#source'),hit=CSS.highlights?.get('mddoc-search-current')?.values().next().value;
  // Reuse the rendered mirror's range only for the actual selection,
  // not a queued result. Use live scrolling, even before its scroll event.
  const paper=hit?.startContainer.parentElement;
  if(!paper?.parentElement?.classList.contains('source-search-paint')||hit.startOffset!==input.selectionStart||hit.endOffset!==input.selectionEnd)return null;
  const p=hit.getBoundingClientRect(),m=paper.getBoundingClientRect();
  const x=p.left-m.left-input.scrollLeft,y=p.top-m.top-input.scrollTop;
  return {sourceMatchVisible:p.height>0&&y+p.height>0&&y<input.clientHeight&&x+p.width>=0&&x<input.clientWidth};
 }
 const root=editor.vditor.ir.element,sel=getSelection();
 if(!root.contains(sel.anchorNode)||!root.contains(sel.focusNode))return null;
 const {startPath,start,endPath,end,backward}=captureSelection();
 return {id:documentState.id,revision:editRevision,view:{startPath,start,endPath,end,backward}};
}
function focusAfterSearch(state,previous){
 if(sourceMode){
  if(state?.sourceMatchVisible!==true){$('[data-action=find]').focus({preventScroll:true});return false;}
  $('#source').focus({preventScroll:true});return;
 }
 const root=editor.vditor.ir.element;
 if(previous?.isConnected&&previous!==document.body&&!root.contains(previous)&&!previous.closest('#editor-area'))return;
 if(!loading&&!operation&&!composition&&state?.id===documentState.id&&state.revision===editRevision){
  try{
   const range=richCaretRange(root,state.view),caret=range.cloneRange();caret.collapse(state.view.backward);
   if(searchRangeVisible(caret,root)){
    root.focus({preventScroll:true});applyRichCaret(range,state.view.backward);return false;
   }
  }catch{}
 }
 // A deep match or manual scroll can leave the old caret offscreen. Never
 // re-enable typing into that hidden location or move the caret to a match.
 $('[data-action=find]').focus({preventScroll:true});return false;
}
let sourcePosMirror=null;
function revealSourceRange(start,end){const el=$('#source'),style=getComputedStyle(el),mirror=sourcePosMirror||(sourcePosMirror=Object.assign(document.createElement('div'),{className:'source-position-mirror'}));for(const property of ['fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','lineHeight','tabSize','paddingTop','paddingRight','paddingBottom','paddingLeft','textIndent','wordSpacing','boxSizing'])mirror.style[property]=style[property];mirror.style.width=el.clientWidth+'px';mirror.textContent=el.value.slice(0,start);const marker=document.createElement('span');marker.textContent='\u200b';mirror.append(marker);if(!mirror.isConnected)document.body.append(mirror);const top=marker.getBoundingClientRect().top-mirror.getBoundingClientRect().top;mirror.textContent='';el.focus({preventScroll:true});el.setSelectionRange(start,end);sourceScroll=Math.max(0,top-el.clientHeight/3);el.scrollTop=sourceScroll;updateActiveOutline();}
let searchPaint;
async function revealMatch(match,context){if(context&&!context.isCurrent())return;if(!sourceMode){searchPaint.reveal(match);return;}if(context&&!context.isCurrent())return;const focused=document.activeElement;revealSourceRange(match.start,match.end);if(focused?.closest('#document-search'))focused.focus({preventScroll:true});}
async function applyTextEdit(nextText,options={}){if(documentState?.readOnly)throw Error(documentState.readOnlyReason||'此文档为只读。');if(loading||operation)throw Error('请等待当前操作完成。');if(composition)throw Error('请先完成当前输入，再执行替换。');if(options.isCurrent&&!options.isCurrent())return false;captureEdit();if(session.history.text===nextText)return;const owner=session,id=documentState.id,generation=documentState.generation||0,revision=editRevision,before=current();await desktop.preflightEdit(id,nextText,generation);if((options.isCurrent&&!options.isCurrent())||session!==owner||documentState.id!==id||(documentState.generation||0)!==generation||editRevision!==revision||loading||operation||composition||documentState.readOnly||current()!==before)throw Error('文档状态已变化，未执行替换。请重试。');session.history.boundary();session.history.select(captureSelection());loading=true;if(sourceMode){const el=$('#source');el.value=nextText;el.setSelectionRange(options.selectionStart||0,options.selectionEnd||0);}else{clearTimeout(editor.vditor.ir.processTimeoutId);setRichValue(nextText);}loading=false;captureEdit(nextText);if(!sourceMode){MdDocTables.apply(editor.vditor.ir.element);session.renderedText=editor.getValue();}editRevision++;status(session.history.text);outline();search?.refresh();await flush();session.history.boundary();}
function canonicalText(text){if(isRaw(documentState))throw Error('原文文档不使用 Markdown 转换。');return editor.vditor.lute.VditorIRDOM2Md(editor.vditor.lute.Md2VditorIRDOM(text));}
// A rich baseline only serves bounded line comparison, never dirty/history.
// Keep live renderedText even when the saved baseline is out of budget.
function savedBaseline(text,reuse=null){if(typeof documentState!=='undefined'&&isRaw(documentState))return null;return MdDocLineStatus.withinSourceBudget(text)?(reuse??canonicalText(text)):null;}
async function acceptSavedDocument(state){if(state.id!==documentState.id)return;externalNotices.delete(state.id);externalPending.delete(state.id);externalRetained.delete(state.id);documentState={...state};tabs=state.tabs||tabs;cleanText=state.text.replace(isRaw(state)?/\r\n?/g:/\r\n/g,'\n');baseline=savedBaseline(cleanText,!sourceMode&&session.history.text===cleanText?session.renderedText:null);session.cleanText=cleanText;session.baseline=baseline;session.history.boundary();if(!isRaw(state)){editor.vditor.options.preview.markdown.linkBase=state.imageBase;editor.vditor.lute.SetLinkBase(state.imageBase);}$('#filename').textContent=state.name;$('#filepath').textContent=state.path||'';$('#filepath').title=state.path||'';$('#eol').textContent=state.eol;updateMode();lineStatus.remember(cleanText,baseline,{owner:documentState.id,useCurrent:!sourceMode&&baseline!==null&&baseline.length<=400000&&session.renderedText===baseline});await flush();preferences=await desktop.refreshPreferences();renderRecent();renderTabs();}
async function loadDocument(state){if(!state||state.busy||state.canceled)return;search?.cancelPending?.();if(state.id===documentState?.id&&session){tabs=state.tabs||tabs;documentState={...state};session.state=documentState;updateMode();renderTabs();return;}if(session)rememberSession();statistics.cancel();lineStatus.pause();loading=true;editRevision++;clearTimeout(changedTimer);clearTimeout(editor.vditor.ir.processTimeoutId);documentState={...state};tabs=state.tabs||tabs;sourceScroll=0;richScroll=0;const existing=sessions.get(state.id);if(existing)session=existing;else{const normalized=state.text.replace(isRaw(state)?/\r\n?/g:/\r\n/g,'\n');session={history:MdDocHistory.create(normalized,{maxBytes:2*1024*1024}),state:documentState,cleanText:state.dirty?null:normalized};}sessions.set(state.id,session);session.state=documentState;const text=session.history.text,large=text.length>400000;sourceMode=isRaw(state)||(existing?session.mode:large);richHydrated=!sourceMode;if(!isRaw(state)){editor.vditor.options.preview.markdown.linkBase=state.imageBase;editor.vditor.lute.SetLinkBase(state.imageBase);}if(isRaw(state)){viewportLayout?.reset(0);serializationCache?.invalidate();editor.vditor.ir.element.replaceChildren();}else setRichValue(sourceMode?'':text);if(!sourceMode)MdDocTables.apply(editor.vditor.ir.element);session.renderedText=sourceMode?null:editor.getValue();$('#source').value=text;cleanText=session.cleanText;baseline=MdDocLineStatus.withinSourceBudget(cleanText)?(existing?session.baseline:(state.dirty||sourceMode?null:session.renderedText)):null;if(!sourceMode&&baseline==null&&cleanText!==null)baseline=savedBaseline(cleanText,text===cleanText?session.renderedText:null);updateMode();$('#filename').textContent=state.name;$('#filepath').textContent=state.path||'开始一份新文档';$('#filepath').title=state.path||'';$('#eol').textContent=state.eol;loading=false;status(session.history.text);outline();applyReadingPreferences();renderRecent();renderTabs();lineStatus.connect();lineStatus.remember(cleanText,baseline,{owner:documentState.id,cache:sourceMode||text===cleanText||session.renderedText!==baseline,useCurrent:!sourceMode&&baseline!==null&&baseline.length<=400000&&session.renderedText===baseline});historyIcons();search?.refresh();if(existing)restoreSelection(session.view);if(state.openWarning)toast(state.openWarning,true);else if(large&&!existing&&!isRaw(state))toast('大文档已使用源码模式；可按需切换即时渲染。');}
function updateMode(){hideLinkHint();const txt=isRaw(documentState),readOnly=!!documentState?.readOnly;$('#source').hidden=!sourceMode;$('#editor').hidden=sourceMode;$('#rich-mode').hidden=txt;$('#rich-mode').disabled=txt;$('#source-mode').textContent=txt?rawLabel(documentState):'Markdown 源码';$('#source').setAttribute('aria-label',txt?rawLabel(documentState):'Markdown 源码');$('#rich-mode').classList.toggle('active',!sourceMode);$('#source-mode').classList.toggle('active',sourceMode);$('#mode-label').textContent=txt?(rawLabel(documentState)+(readOnly?' · 只读':'')):sourceMode?'Markdown 源码':'即时渲染';$('#rich-mode').setAttribute('aria-pressed',String(!sourceMode));$('#source-mode').setAttribute('aria-pressed',String(sourceMode));$('#export-toggle').disabled=txt;$('#export-toggle').closest('.export-wrap').hidden=txt;if(txt)$('#export-menu').hidden=true;const notice=$('#document-readonly');notice.hidden=!readOnly;notice.textContent=readOnly?(documentState.readOnlyReason||'为保留原始字节，此原文文档仅供查看、查找、复制和保存。'):'';toolbarLayout?.setPlainText(txt);toolbarLayout?.setSource(sourceMode);setEditLocked(operation);}
const SIDEBAR_DEFAULT=235,SIDEBAR_MIN=180,SIDEBAR_MAX=480,MAIN_MIN_WIDTH=480;
function clampSidebarWidth(width,viewport=window.innerWidth){const dynamicMax=Number.isFinite(viewport)?Math.min(SIDEBAR_MAX,Math.max(SIDEBAR_MIN,Math.floor(viewport)-MAIN_MIN_WIDTH)):SIDEBAR_MAX;if(!Number.isFinite(width))return Math.min(Math.max(SIDEBAR_DEFAULT,SIDEBAR_MIN),dynamicMax);return Math.min(Math.max(Math.round(width),SIDEBAR_MIN),dynamicMax);}
let appliedFontSize=null,appliedPageWidth=null;
function applyReadingPreferences(){lineStatus.schedule();const size=Number.isInteger(preferences.fontSize)?Math.max(14,Math.min(26,preferences.fontSize)):18;const width=preferences.pageWidth==='reading'?'reading':'wide';preferences.fontSize=size;preferences.pageWidth=width;if(appliedFontSize===size&&appliedPageWidth===width)return;appliedFontSize=size;appliedPageWidth=width;document.documentElement.style.setProperty('--editor-font-size',size+'px');document.body.classList.toggle('reading-width',width==='reading');$('#font-size-value').textContent=String(size);$('#font-smaller').disabled=size<=14;$('#font-larger').disabled=size>=26;$('#page-width').textContent=width==='wide'?'宽幅':'舒适';$('#page-width').setAttribute('aria-pressed',String(width==='wide'));}
function applyChromePreferences(){
 const custom=Number.isInteger(preferences.sidebarWidth);
 const width=custom?clampSidebarWidth(preferences.sidebarWidth):SIDEBAR_DEFAULT;
 document.body.classList.toggle('sidebar-custom-width',custom);
 if(custom)document.documentElement.style.setProperty('--sidebar-width',width+'px');
 else document.documentElement.style.removeProperty('--sidebar-width');
 const resizer=$('#sidebar-resizer');
 if(resizer){
  const maxNow=Math.min(SIDEBAR_MAX,Math.max(SIDEBAR_MIN,Math.floor(window.innerWidth)-MAIN_MIN_WIDTH));
  resizer.setAttribute('aria-valuemax',String(maxNow));
  resizer.setAttribute('aria-valuenow',String(custom?width:Math.round($('#sidebar')?.getBoundingClientRect().width||SIDEBAR_DEFAULT)));
 }
 const collapsed=preferences.headerCollapsed===true;
 document.body.classList.toggle('header-collapsed',collapsed);
 if(collapsed)$('#export-menu').hidden=true;
 const toggle=$('#toggle-header');
 if(toggle){
  toggle.textContent=collapsed?'⌄':'⌃';
  const label=collapsed?'展开顶部标题栏 Ctrl+Alt+H':'折叠顶部标题栏 Ctrl+Alt+H';
  toggle.title=label;toggle.setAttribute('aria-label',label);toggle.setAttribute('aria-pressed',String(collapsed));
 }
 const hidden=preferences.sidebarHidden===true;
 document.body.classList.toggle('sidebar-hidden',hidden);
 updateSidebarToggleState();
}
function updateSidebarToggleState(){const visible=!document.body.classList.contains('sidebar-hidden');for(const el of [$('#toggle-sidebar'),$('#toggle-sidebar-compact')])el?.setAttribute('aria-pressed',String(visible));}
async function toggleSidebar(force){
 const next=typeof force==='boolean'?force:!(preferences.sidebarHidden===true);
 preferences.sidebarHidden=next;applyChromePreferences();toolbarLayout?.refresh();
 try{await desktop.preferences({sidebarHidden:next});}catch(e){toast(e.message,true);}
}
async function toggleHeaderCollapsed(force){
 const next=typeof force==='boolean'?force:!(preferences.headerCollapsed===true);
 preferences.headerCollapsed=next;applyChromePreferences();toolbarLayout?.refresh();
 try{await desktop.preferences({headerCollapsed:next});}catch(e){toast(e.message,true);}
}
function persistSidebarWidth(width){
 const clamped=clampSidebarWidth(width);preferences.sidebarWidth=clamped;applyChromePreferences();toolbarLayout?.refresh();
 desktop.preferences({sidebarWidth:clamped}).catch(e=>toast(e.message,true));
}
function installSidebarResizer(){
 const resizer=$('#sidebar-resizer'),sidebar=$('#sidebar');
 if(!resizer||!sidebar)return;
 let drag=null;
 const setLiveWidth=w=>{const clamped=clampSidebarWidth(w);document.body.classList.add('sidebar-custom-width');document.documentElement.style.setProperty('--sidebar-width',clamped+'px');resizer.setAttribute('aria-valuenow',String(clamped));return clamped;};
 resizer.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  e.preventDefault();hideLinkHint();
  const startWidth=Math.round(sidebar.getBoundingClientRect().width);
  drag={pointerId:e.pointerId,startX:e.clientX,startWidth,current:setLiveWidth(startWidth)};
  document.body.classList.add('sidebar-resizing');
  resizer.setPointerCapture?.(e.pointerId);
 });
 resizer.addEventListener('pointermove',e=>{if(drag&&e.pointerId===drag.pointerId)drag.current=setLiveWidth(drag.startWidth+(e.clientX-drag.startX));});
 const endDrag=e=>{
  if(!drag||e.pointerId!==drag.pointerId)return;
  const finished=drag;drag=null;document.body.classList.remove('sidebar-resizing');
  try{if(resizer.hasPointerCapture?.(e.pointerId))resizer.releasePointerCapture(e.pointerId);}catch{}
  if(finished.current!==finished.startWidth||!Number.isInteger(preferences.sidebarWidth))persistSidebarWidth(finished.current);
  else toolbarLayout?.refresh();
 };
 resizer.addEventListener('pointerup',endDrag);
 resizer.addEventListener('pointercancel',endDrag);
 resizer.addEventListener('dblclick',()=>persistSidebarWidth(SIDEBAR_DEFAULT));
 resizer.addEventListener('keydown',e=>{
  const cur=Math.round(sidebar.getBoundingClientRect().width);
  if(e.key==='ArrowLeft'){e.preventDefault();persistSidebarWidth(cur-16);}
  else if(e.key==='ArrowRight'){e.preventDefault();persistSidebarWidth(cur+16);}
  else if(e.key==='Home'){e.preventDefault();persistSidebarWidth(SIDEBAR_MIN);}
  else if(e.key==='End'){e.preventDefault();persistSidebarWidth(SIDEBAR_MAX);}
 });
 window.addEventListener('resize',()=>{if(!drag)applyChromePreferences();});
}
async function changeReading(changes){Object.assign(preferences,changes);applyReadingPreferences();try{await desktop.preferences({fontSize:preferences.fontSize,pageWidth:preferences.pageWidth});}catch(e){toast(e.message,true);}}
function renderRecent(){const container=$('#recent'),recent=(preferences.recent||[]).slice(0,10),clearBtn=$('#clear-recent');container.replaceChildren();if(clearBtn)clearBtn.hidden=!recent.length;recent.forEach((file,i)=>{const b=document.createElement('button');b.textContent='↗  '+file.split(/[\\/]/).pop();b.title=file;b.onclick=()=>run(async()=>{await flush();const result=await desktop.open(i);if(result?.missingRecent){if(result.preferences)preferences=result.preferences;renderRecent();toast('原文件已不存在，已从最近打开列表移除。',true);return;}await loadDocument(result);});container.append(b);});}
async function toggleSource(force){if(loading||operation||isRaw(documentState))return;const next=typeof force==='boolean'?force:!sourceMode;if(next===sourceMode)return;operation=true;let origin,locked=false;try{if(composition)await settleComposition();origin=captureOperationView();setEditLocked(true);locked=true;await flush();session.history.boundary();session.view=captureSelection(true);loading=true;clearTimeout(editor.vditor.ir.processTimeoutId);if(next){session.hydratedText=session.history.text;$('#source').value=session.history.text;}else{if(!richHydrated||session.hydratedText!==session.history.text){setRichValue(session.history.text);MdDocTables.apply(editor.vditor.ir.element);session.renderedText=editor.getValue();}richHydrated=true;if(baseline===null&&cleanText!==null)baseline=savedBaseline(cleanText,session.history.text===cleanText?session.renderedText:null);}sourceMode=next;session.mode=next;updateMode();loading=false;search?.cancelPending();search?.refresh();if(next)$('#source').focus();else focusRich();outline();status(session.history.text);historyIcons();}finally{loading=false;operation=false;if(locked){setEditLocked(false);if(sourceMode)$('#source').focus();else focusRich();}restoreOperationView(origin);}}
function captureOperationView(){const active=document.activeElement;return session&&active?.closest('#editor-area')?{owner:session,mode:sourceMode,text:session.history.text,view:captureSelection(true)}:null;}
function restoreOperationView(origin){if(origin&&session===origin.owner&&sourceMode===origin.mode&&session.history.text===origin.text)restoreSelection(origin.view);}
async function run(action){if(operation){toast(externalUncertain?'加载确认尚未完成，当前操作未执行。请先点击“重试恢复”。':'正在处理上一个操作，当前操作未执行。请稍后重试。',true);return;}operation=true;let origin,locked=false;try{if(composition)await settleComposition();origin=captureOperationView();setEditLocked(true);locked=true;await action();}catch(e){toast(e.message||String(e),true);}finally{operation=false;if(locked)setEditLocked(false);restoreOperationView(origin);}}
async function insert(markdown,internal=false){if(isRaw(documentState)||documentState?.readOnly)return;if(loading||(operation&&!internal))return;session.history.boundary();session.history.select(captureSelection());if(sourceMode){const el=$('#source'),start=el.selectionStart,end=el.selectionEnd;el.setRangeText(markdown,start,end,'end');el.focus();onInput();}else{focusRich();editor.insertValue(markdown);onInput();}}
// A diagram is a standalone block, never inline Markdown inside a heading.
function insertDiagram(){
 if(loading||operation||isRaw(documentState)||documentState?.readOnly)return;
 if(!sourceMode)focusRich();
 captureEdit();session.history.boundary();session.history.select(captureSelection());
 const markdown='\n```mermaid\nflowchart LR\n    A[开始] --> B{条件}\n    B -->|满足| C[执行]\n    B -->|不满足| D[等待]\n```\n';
 if(sourceMode){
  const el=$('#source'),plan=MdDocEditorTools.blockInsertion(el.value,el.selectionStart,el.selectionEnd,markdown);
  el.value=plan.text;el.focus();el.setSelectionRange(plan.start,plan.end);
 }else{
  const root=editor.vditor.ir.element,selection=getSelection(),range=selection.getRangeAt(0);
  let block=range.endContainer===root?root.childNodes[Math.max(0,range.endOffset-1)]:range.endContainer;
  if(block?.nodeType!==1)block=block?.parentElement;
  while(block&&block!==root&&block.parentElement!==root)block=block.parentElement;
  let paragraph=block?.tagName==='P'&&!block.textContent.replace(/\u200b/g,'').trim()&&!block.querySelector('img,svg,input')?block:null;
  if(!paragraph){paragraph=document.createElement('p');paragraph.dataset.block='0';if(block&&block!==root)block.after(paragraph);else root.append(paragraph);}
  range.selectNodeContents(paragraph);range.collapse(true);selection.removeAllRanges();selection.addRange(range);
  editor.insertValue(markdown);
 }
 onInput();session.history.boundary();
}
async function imageFiles(files){if(isRaw(documentState))throw Error('原文文档不支持插入图片。');if(!documentState.path){toast('请先保存文档，再粘贴或插入图片。',true);return;}const items=[];for(const file of [...files].slice(0,20)){if(!file.type.startsWith('image/'))continue;if(file.size>24*1024*1024)throw Error('单张图片不能超过 24 MB。');items.push({name:file.name,bytes:new Uint8Array(await file.arrayBuffer())});}if(!items.length)return;const results=await desktop.importImages(items,documentState.id);for(const r of results)await insert('\n'+r.markdown+'\n',true);toast('图片已归档到文档旁的 .assets 文件夹');}
function theme(value){const dark=value==='dark';document.body.classList.toggle('dark',dark);editor.setTheme(dark?'dark':'classic',dark?'dark':'light',dark?'github-dark':'github',CDN+'/dist/css/content-theme');preferences.theme=value;}
const exportPipeline=MdDocExport.create({cdn:CDN,getDocumentState:()=>documentState,getCurrentText:()=>current(),isRaw,invokeCssForExport:(...args)=>cssForExport(...args)});
async function cssForExport(includeMath=false){return exportPipeline.cssForExport(includeMath);}
async function prepareExport(){if(isRaw(documentState))throw Error('原文文档不支持 Markdown 导出。');return exportPipeline.prepareExport();}
// Separate sanitizer: only this synchronous callout pass can retain the current
// document's local image capability. Never relax the shared/global URI policy.
let calloutSanitizer=null,calloutImageBase='';
function sanitizeCalloutHTML(html,imageBase){
 if(!calloutSanitizer){
  calloutSanitizer=DOMPurify(window);
  calloutSanitizer.addHook('uponSanitizeAttribute',(node,data)=>{
   if(node.tagName!=='IMG'||data.attrName!=='src')return;
   const raw=data.attrValue.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g,'').replace(/[\t\r\n]/g,'');
   if(/^mddoc:/i.test(raw))data.keepAttr=false;
   try{
    const url=new URL(raw),base=new URL(calloutImageBase);
    if(url.protocol!=='mddoc:')return;
    data.keepAttr=false;
    // Chromium's registered custom scheme can discard userinfo/ports while
    // canonicalizing. Check the raw authority as well as the resulting URL.
    if(!/^mddoc:\/\/doc\//i.test(raw)||!/^mddoc:\/\/doc\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/.test(calloutImageBase)||!url.href.startsWith(calloutImageBase)||url.hostname!=='doc'||url.port||url.username||url.password||!url.pathname.startsWith(base.pathname))return;
    const relative=decodeURIComponent(url.pathname.slice(base.pathname.length));
    if(!relative||relative.includes('\\')||relative.startsWith('/')||relative.split('/').includes('..')||/[\x00-\x1f:]/.test(relative)||!/\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(relative))return;
    node.setAttribute('src',url.href);data.attrValue=url.href;data.keepAttr=true;data.forceKeepAttr=true;
   }catch{} // Malformed URLs retain the default deny policy.
  });
 }
 calloutImageBase=imageBase;
 try{return calloutSanitizer.sanitize(html,{FORBID_TAGS:['script','iframe','object','embed','form','input','button','audio','video','style'],FORBID_ATTR:['srcset']});}
 finally{calloutImageBase='';}
}
let calloutReferenceSource=null,calloutReferenceSuffix='';
function calloutReferenceDefinitions(){const source=session?.history.text||'';if(source===calloutReferenceSource)return calloutReferenceSuffix;if(!source.includes(']:')){calloutReferenceSource=source;calloutReferenceSuffix='';return '';}const env={},md=markdownit({html:false,linkify:false});md.block.parse(source.replace(/\r\n?/g,'\n').replace(/\u0000/g,'\ufffd').replace(/^\ufeff/,''),md,env,[]);calloutReferenceSource=source;calloutReferenceSuffix=Object.entries(env.references||{}).map(([label,ref])=>'['+label.replace(/[\\\[\]]/g,c=>'\\'+c)+']: <'+ref.href.replace(/[<>\r\n]/g,c=>encodeURIComponent(c))+'>'+ (ref.title?' '+JSON.stringify(ref.title.replace(/[\r\n]+/g,' ')):'')).join('\n');return calloutReferenceSuffix;}
// Reference context is only consumed by callout previews. Drop the single-entry
// cache when the last directive is removed; a new preview resolves it lazily.
function refreshCalloutReferences(){if(sourceMode||!session)return;const text=session.history.text;if(!text.includes(':::callout')){calloutReferenceSource=null;calloutReferenceSuffix='';return;}if(text.includes(']:')||calloutReferenceSuffix){const previous=calloutReferenceSuffix;if(calloutReferenceDefinitions()!==previous)calloutEditor?.refreshContext();}}
async function renderCalloutPreview(element,block){if(isRaw(documentState))return;const imageBase=documentState.imageBase;const box=document.createElement('div');box.className='mddoc-callout';if(block.marker){const marker=document.createElement('div');marker.className='mddoc-callout-marker';marker.textContent=block.marker;box.append(marker);}const body=document.createElement('div');body.className='mddoc-callout-body';box.append(body);element.replaceChildren(box);await Vditor.preview(body,block.body+'\n\n'+calloutReferenceDefinitions(),{cdn:CDN,mode:document.body.classList.contains('dark')?'dark':'light',markdown:{sanitize:true,linkBase:imageBase},math:{engine:'KaTeX',inlineDigit:true},hljs:{style:'github',lineNumber:false,renderMenu:(code,control)=>MdDocCodeCopy.install(control,code,body)},transform:html=>sanitizeCalloutHTML(html,imageBase)});MdDocTables.apply(body);}
// Delegated, visual-only hint. It never decorates or mutates Markdown editor nodes.
let linkHint, hintedLink;
function hideLinkHint(){hintedLink=null;if(linkHint)linkHint.hidden=true;}
function installLinkHint(){
 const area=$('#editor-area');
 const findLink=target=>target?.closest?.('#editor span[data-type="a"],#editor a[href]');
 area.addEventListener('pointerover',event=>{
  if(event.pointerType==='touch'||sourceMode||loading||operation)return;
  const link=findLink(event.target);
  if(!link||link===hintedLink)return;
  hideLinkHint();
  const marker=link.matches('span[data-type="a"]')&&Array.from(link.children).find(child=>child.classList.contains('vditor-ir__marker--link'));
  const href=marker?.textContent??link.getAttribute('href');
  if(!href||href.startsWith('#'))return;
  let relative;
  try{relative=decodeURIComponent(href);}catch{return;}
  const web=/^https?:\/\//i.test(href);
  const local=!!documentState?.path&&!/^[\\/]|[\\:?#]/.test(href)&&/\.(?:md|markdown|mdown|html?)$/i.test(relative);
  if(!web&&!local)return;
  if(!linkHint){
   linkHint=document.createElement('div');linkHint.id='link-open-hint';
   linkHint.setAttribute('aria-hidden','true');
   linkHint.textContent='Ctrl + 单击打开';
   document.body.append(linkHint);
  }
  hintedLink=link;
  linkHint.style.left=Math.max(6,Math.min(event.clientX+12,window.innerWidth-146))+'px';
  linkHint.style.top=Math.max(6,Math.min(event.clientY+20,window.innerHeight-38))+'px';
  linkHint.hidden=false;
 },true);
 area.addEventListener('pointerout',event=>{if(hintedLink&&findLink(event.target)===hintedLink&&findLink(event.relatedTarget)!==hintedLink)hideLinkHint();},true);
 area.addEventListener('pointerleave',hideLinkHint);
 area.addEventListener('scroll',hideLinkHint,{capture:true,passive:true});
 window.addEventListener('blur',hideLinkHint);
 window.addEventListener('resize',hideLinkHint);
}
// Native launch requests wait for the same edit/transition lock as in-app opening.
let launchPending=false,launchDraining=false,launchTimer=null;
function scheduleLaunchOpen(){launchPending=true;if(launchTimer!==null||launchDraining)return;launchTimer=setTimeout(drainLaunchOpen,100);}
async function drainLaunchOpen(){
 launchTimer=null;if(!launchPending||launchDraining)return;
 if(!window.appReady||!session||operation||loading||composition||externalUncertain){scheduleLaunchOpen();return;}
 launchDraining=true;let entered=false,failed=false,again=false;
 if(typeof desktop.hasPendingLaunch==='function'){
  // Clear only the notification being handled. A native launch during this
  // non-consuming check schedules another pass even if its reply is empty.
  launchPending=false;
  let pending;
  try{pending=await desktop.hasPendingLaunch();}
  catch(error){launchDraining=false;launchPending=true;toast(error.message||String(error),true);return;}
  if(!pending||operation||loading||composition||externalUncertain){
   launchDraining=false;if(pending||launchPending)scheduleLaunchOpen();return;
  }
 }
 await run(async()=>{
  entered=true;launchPending=false;
  try{
   await flush();rememberSession();
   const result=await desktop.openLaunch();
   if(result?.busy){again=true;return;}
   if(result?.document)await loadDocument(result.document);
   if(result?.errors?.length)toast(result.errors.join('\n'),true);
   again=!!result?.pending;
  }catch(error){failed=true;launchPending=true;throw error;}
 });
 launchDraining=false;
 // Failed flush leaves main's queue intact, without spinning on a persistent error.
 if(!failed&&(!entered||again||launchPending))scheduleLaunchOpen();
}
// End native launch requests.
async function command(id){if(id==='open-launch'){scheduleLaunchOpen();return;}if(isRaw(documentState)&&(id==='copy-document'||id.startsWith('export-')))throw Error('原文文档不支持此 Markdown 功能。');if(id==='flush'){await flush();return;}if(id==='close-flush'){let handedOff=false;await run(async()=>{if(session&&!loading){await flush();rememberSession();}const result=await desktop.closeReady();if(!result?.busy)handedOff=true;if(result?.tabs&&session){tabs=result.tabs;for(const saved of result.documents||[]){const cached=sessions.get(saved.id);if(cached&&!saved.dirty){cached.cleanText=saved.text.replace(isRaw(saved)?/\r\n?/g:/\r\n/g,'\n');cached.baseline=null;cached.state=saved;if(saved.id===documentState.id){documentState=saved;cleanText=cached.cleanText;baseline=sourceMode?null:savedBaseline(cleanText);cached.baseline=baseline;$('#filename').textContent=saved.name;$('#filepath').textContent=saved.path||'';$('#filepath').title=saved.path||'';$('#eol').textContent=saved.eol;}}}lineStatus.remember(cleanText,baseline,{owner:documentState.id,useCurrent:!sourceMode&&baseline!==null&&session.renderedText===baseline});renderTabs();status(session.history.text);}if(result?.error)toast(result.error,true);});if(!handedOff)await desktop.closeCancel?.().catch(()=>{});return;}if(id==='recovery-error'){toast('草稿写入失败。请立即保存文档并检查磁盘空间。',true);return;}if(id==='undo'||id==='redo'){if(document.activeElement?.closest('dialog,#document-search')){document.execCommand(id);return;}await historyStep(id);return;}if(id==='close-tab'){await closeTab();return;}if(id==='close-other-tabs'){await closeOtherTabs();return;}if(id==='next-tab'||id==='previous-tab'){const index=tabs.findIndex(t=>t.id===documentState.id);await switchTab(tabs[(index+(id==='next-tab'?1:tabs.length-1))%tabs.length].id);return;}if(id==='switch-document'){documentSwitcher.open();return;}if(id==='focus'){document.body.classList.toggle('focus');return;}if(id==='toggle-sidebar'){await toggleSidebar();return;}if(id==='toggle-header'){await toggleHeaderCollapsed();return;}if(id==='find'||id==='replace'){if(id==='replace'&&!sourceMode)await toggleSource(true);search.open({replace:id==='replace'&&!documentState.readOnly});return;}if(id==='palette'){palette.setCommands(commandItems.filter(item=>!(isRaw(documentState)&&(item.id==='source'||item.id==='copy-document'||item.id.startsWith('export-')))&&!(documentState?.readOnly&&['replace','undo','redo'].includes(item.id))));palette.open();return;}if(id.startsWith('help-')){await help.open(id.slice(5));return;}if(id==='source'){await toggleSource();return;}if(id==='theme'){theme(preferences.theme==='dark'?'light':'dark');await desktop.preferences({theme:preferences.theme});return;}await run(async()=>{await flush();if(id==='new')await loadDocument(await desktop.newDocument());if(id==='open')await loadDocument(await desktop.open());if(id==='save'||id==='save-as'){session.history.boundary();const state=await desktop.save(id==='save-as',documentState.id);if(state&&!state.busy){await acceptSavedDocument(state);toast(state.saveWarning||'已保存到本地',!!state.saveWarning);}}if(id==='copy-document'){const result=await desktop.copyDocument(documentState.id);if(result?.busy)throw Error('正在处理文档，请稍后重试。');if(result)toast('已复制文档和 '+result.imageCount+' 张本地图片到：'+result.directory+(result.remoteCount?'；另有 '+result.remoteCount+' 个远程图片链接保持原样，未下载。':''));}if(id.startsWith('export-')){const kind=id.slice(7);toast('正在准备 '+kind.toUpperCase()+'…');const file=await desktop.exportFile(kind,kind==='docx'?null:await prepareExport(),documentState.id);if(file&&!file.busy)toast('已导出：'+file);}});}
(async()=>{const boot=await bootPromise;preferences=boot.preferences;documentState=boot.document;$(".version").textContent="v"+boot.version;
 const initialDark=preferences.theme==='dark';preferences.theme=initialDark?'dark':'light';document.body.classList.toggle('dark',initialDark);applyReadingPreferences();applyChromePreferences();updateSidebarToggleState();installSidebarResizer();
 // Reserve Ctrl/Cmd+O for Open; an empty hotkey disables Vditor's ordered-list binding.
 // Mermaid loads on demand; the guarded build adapter enforces strict configuration.
 editor=new Vditor('editor',{cdn:CDN,lang:'zh_CN',mode:'ir',theme:initialDark?'dark':'classic',height:'100%',value:'',cache:{enable:false},placeholder:'写下你的想法…',icon:'ant',toolbar:['headings','|','bold','italic','strike','|','quote','list','ordered-list','check','|','code','inline-code','link','table','|','undo','redo'].map(name=>name==='|'?name:{name,tipPosition:name==='headings'?'se':'s',...(name==='ordered-list'?{hotkey:''}:{})}),toolbarConfig:{pin:true},outline:{enable:false},hint:{emojiPath:CDN+'/dist/images/emoji'},preview:{delay:180,maxWidth:1600,mode:'editor',markdown:{toc:true,sanitize:true,linkBase:boot.document.imageBase,codeBlockPreview:true,mathBlockPreview:true},math:{engine:'KaTeX',inlineDigit:true},hljs:{style:initialDark?'github-dark':'github',lineNumber:false,renderMenu:(code,control)=>MdDocCodeCopy.install(control,code,document.querySelector('#editor .vditor-ir'))},theme:{current:initialDark?'dark':'light',path:CDN+'/dist/css/content-theme'}},upload:{accept:'image/*',handler:files=>run(()=>imageFiles(files)).then(()=>null).catch(e=>{toast(e.message,true);return e.message;})},input:onInput,after:async()=>{toolbarLayout=MdDocToolbar.create({editor,captureSelection,restoreSelection});viewportLayout=MdDocViewportLayout.create(editor.vditor.ir.element);calloutEditor=MdDocCalloutEditor.install(editor.vditor.lute,editor.vditor.ir.element,{renderPreview:renderCalloutPreview});serializationCache=MdDocSerializationCache.install(editor.vditor.lute);installHistory();MdDocTables.observe(editor.vditor.ir.element);await loadDocument(boot.document);editor.vditor.ir.element.addEventListener('scroll',()=>{richScroll=editor.vditor.ir.element.scrollTop;updateActiveOutline();},{passive:true});window.appReady=true;if(typeof desktop.openLaunch==='function')scheduleLaunchOpen();}});
 $('#outline').addEventListener('click',event=>{const button=event.target.closest('button[data-index]');if(!button)return;const index=Number(button.dataset.index),item=outlineItems[index];if(!item)return;if(sourceMode)revealSourceRange(item.start,item.end);else item.element?.scrollIntoView({block:'start'});setActiveOutline(index);});
 window.mdEditor=editor;
 $('#external-retry').onclick=async()=>{if(!externalRetry)return;try{await externalRetry();externalRetry=null;externalUncertain=false;operation=false;loading=false;setEditLocked(false);renderExternalNotice();scheduleExternalChanges();}catch(error){toast(error.message,true);}};
 $('#external-keep').onclick=retainExternalVersion;
 $('#external-reload').onclick=()=>{const event=externalNotices.get(documentState.id);if(event)reloadExternal(event,true);};
 $('#external-save-as').onclick=()=>command('save-as');
 desktop.onCommand(id=>command(id).catch(e=>toast(e.message,true)));
 desktop.rendererReady?.().catch(()=>{});
 if(desktop.onRenderedLink)installLinkHint();
 desktop.onRenderedLink?.(token=>{
  hideLinkHint();
  if(sourceMode||!session||loading||operation)return;
  run(async()=>{
   await flush();rememberSession();
   const result=await desktop.openRenderedLink(token,documentState.id,documentState.generation||0);
   if(result?.busy)throw Error('正在处理文档，请稍后重新点击链接。');
   if(result)await loadDocument(result);
  });
 });
 desktop.onDocumentDrop(token=>{
  if(operation||loading||!session){toast('正在处理文档，请稍后重新拖入。',true);return;}
  run(async()=>{await flush();rememberSession();const result=await desktop.openDropped(token);if(result?.busy){toast('正在处理文档，请稍后重新拖入。',true);return;}if(result?.document)await loadDocument(result.document);if(result?.errors?.length)toast(result.errors.join('\n'),true);});
 });
 document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('click',()=>{$('#export-menu').hidden=true;command(b.dataset.action).catch(e=>toast(e.message,true));}));
 $('#source').addEventListener('input',onInput);$('#rich-mode').onclick=()=>toggleSource(false);$('#source-mode').onclick=()=>toggleSource(true);$('#toggle-sidebar').onclick=()=>toggleSidebar();$('#toggle-sidebar-compact').onclick=()=>toggleSidebar();$('#toggle-header').onclick=()=>toggleHeaderCollapsed();$('#export-toggle').onclick=()=>$('#export-menu').hidden=!$('#export-menu').hidden;
 $('#document-tabs').addEventListener('wheel',e=>{const el=e.currentTarget;if(el.scrollWidth>el.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();el.scrollLeft+=e.deltaY;}},{passive:false});
 $('#clear-recent')?.addEventListener('click',()=>run(async()=>{preferences=await desktop.clearRecent();renderRecent();toast('已清空最近打开记录');}));
 $('#font-smaller').onclick=()=>changeReading({fontSize:preferences.fontSize-1});$('#font-larger').onclick=()=>changeReading({fontSize:preferences.fontSize+1});$('#font-size-value').onclick=()=>changeReading({fontSize:18});$('#page-width').onclick=()=>changeReading({pageWidth:preferences.pageWidth==='wide'?'reading':'wide'});
 $('#insert-image').onclick=()=>run(async()=>{if(isRaw(documentState))throw Error('原文文档不支持插入图片。');const images=await desktop.chooseImages(documentState.id);for(const img of images)await insert('\n'+img.markdown+'\n',true);});$('#insert-diagram').onclick=insertDiagram;$('#insert-math').onclick=()=>insert('\n$$\nx_{k+1} = A x_k + B u_k\n$$\n');$('#insert-toc').onclick=()=>insert('\n[TOC]\n');
 documentSwitcher={items:[],setCommands(next){this.items=next;},open(){palette.setCommands(this.items);palette.open();}};
 help=MdDocHelp.create({desktop});
 searchPaint=MdDocSearchPaint.create($('#source'),()=>editor.vditor.ir.element);
 search=MdDocSearch.createController({canEdit:()=>sourceMode&&!documentState?.readOnly,getKind:()=>documentState?.kind,isRendered:()=>!sourceMode,getText:()=>searchPaint.text(sourceMode),onMatches:(matches,index)=>searchPaint.paint(matches,index,sourceMode),applyTextEdit,revealMatch,onError:e=>toast(e.message,true),captureCloseState:captureSearchCloseState,onClose:focusAfterSearch});
 palette=MdDocCommandPalette.create({commands:commandItems=[['switch-document','快速切换文档','Ctrl+Alt+O'],['next-tab','下一个文档标签','Ctrl+Tab'],['previous-tab','上一个文档标签','Ctrl+Shift+Tab'],['close-tab','关闭当前标签','Ctrl+W'],['close-other-tabs','关闭其他标签',''],['undo','撤销编辑','Ctrl+Z'],['redo','重做编辑','Ctrl+Shift+Z'],['new','新建文档','Ctrl+N'],['open','打开文档','Ctrl+O'],['save','保存文档','Ctrl+S'],['save-as','另存为','Ctrl+Shift+S'],['copy-document','复制文档和图片',''],['find','查找文档','Ctrl+F'],['replace','查找替换','Ctrl+Alt+F'],['source','切换源码 / 即时渲染','Ctrl+/'],['focus','切换专注模式','F8'],['toggle-sidebar','显示 / 隐藏侧边栏','Ctrl+Alt+B'],['toggle-header','折叠 / 展开顶部栏','Ctrl+Alt+H'],['theme','切换浅色 / 深色主题',''],['export-pdf','导出 PDF','Ctrl+P'],['export-docx','导出 Word',''],['export-html','导出 HTML',''],['export-png','导出 PNG',''],['help-changelog','帮助：升级记录',''],['help-licenses','帮助：开源许可',''],['help-about','关于 MdDoc','']].map(([id,label,shortcut])=>({id,label,shortcut,run:()=>command(id)})),onError:e=>toast(e.message,true)});
 $('#source').addEventListener('scroll',()=>{sourceScroll=$('#source').scrollTop;},{passive:true});$('#source').addEventListener('click',updateActiveOutline);$('#source').addEventListener('keyup',()=>{updateActiveOutline();if(!composition)session?.history.select(captureSelection());});
 document.addEventListener('click',e=>{const a=e.target.closest('a');if(a){e.preventDefault();if(a.getAttribute('href')?.startsWith('#')){document.getElementById(a.getAttribute('href').slice(1))?.scrollIntoView();return;}desktop.openLink(a.href).catch(err=>toast(err.message,true));}if(!e.target.closest('.export-wrap'))$('#export-menu').hidden=true;});
 document.addEventListener('paste',e=>{const files=[...(e.clipboardData?.files||[])];if(files.some(f=>f.type.startsWith('image/'))){e.preventDefault();e.stopImmediatePropagation();run(()=>imageFiles(files));}},true);
 $('#editor-area').addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('Files'))e.preventDefault();});$('#editor-area').addEventListener('drop',e=>{if(e.dataTransfer.files.length){e.preventDefault();e.stopImmediatePropagation();run(()=>imageFiles(e.dataTransfer.files));}},true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){hideLinkHint();document.body.classList.remove('focus');$('#export-menu').hidden=true;}});
})().catch(e=>toast('初始化失败：'+e.message,true));





