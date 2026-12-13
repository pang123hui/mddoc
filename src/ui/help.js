(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;else root.MdDocHelp=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 let serial=0;
 // Intentionally small, text-only renderer for our local release notes. No HTML,
 // links, remote resources or runtime Markdown dependency are introduced.
 function parseChangelog(markdown){
  const releases=[];let current=null,list=null;
  for(const raw of String(markdown||'').replace(/\r/g,'').split('\n')){
   const line=raw.trim();if(!line||/^# /.test(line)){list=null;continue;}
   if(/^## /.test(line)){current={title:line.slice(3),blocks:[]};releases.push(current);list=null;continue;}
   if(!current){current={title:'变更说明',blocks:[]};releases.push(current);}
   if(/^[-*] /.test(line)){if(!list){list={type:'list',items:[]};current.blocks.push(list);}list.items.push(line.slice(2));}
   else {list=null;current.blocks.push({type:'paragraph',text:line});}
  }
  return releases;
 }
 function create(options={}){
  const doc=options.document||document,desktop=options.desktop;
  const el=(tag,className,text)=>{const node=doc.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  let dialog=null,title,intro,closeButton,body,select,text,changelog,status,source,done;
  let previous=null,selection=null,ranges=[],request=0,sections=[];
  function restore(){
   if(previous?.isConnected){previous.focus({preventScroll:true});if(selection)previous.setSelectionRange(...selection);}
   const current=doc.getSelection();if(!selection&&current&&ranges.length){current.removeAllRanges();for(const range of ranges){if(range.startContainer.isConnected&&range.endContainer.isConnected)current.addRange(range);}}
   previous=null;selection=null;ranges=[];
  }
  function clear(){if(!dialog)return;sections=[];select.replaceChildren();select.hidden=true;text.textContent='';changelog.replaceChildren();status.textContent='';}
  function close(){if(!dialog?.open)return;request++;dialog.close();clear();restore();}
  function showSection(){text.textContent=sections[Number(select.value)]?.text||'';body.scrollTop=0;}
  function showChangelog(markdown){
   const fragment=doc.createDocumentFragment();fragment.append(el('h3','mddoc-help-section-title','变更记录'));
   for(const release of parseChangelog(markdown)){
    const section=el('section','mddoc-release'),label=el('h4','mddoc-release-version',release.title);section.append(label);
    for(const block of release.blocks){
     if(block.type==='list'){const list=el('ul');for(const item of block.items)list.append(el('li',null,item));section.append(list);}
     else section.append(el('p',null,block.text));
    }
    fragment.append(section);
   }
   changelog.replaceChildren(fragment);
  }
  function ensureDialog(){
   if(dialog)return;
   dialog=el('dialog','mddoc-help');dialog.setAttribute('aria-modal','true');
   const header=el('div','mddoc-help-header'),heading=el('div');
   title=el('h2');title.id='mddoc-help-title-'+(++serial);dialog.setAttribute('aria-labelledby',title.id);
   intro=el('p','mddoc-help-intro','随应用提供的离线资料');heading.append(title,intro);
   closeButton=el('button','mddoc-help-close','×');closeButton.type='button';closeButton.setAttribute('aria-label','关闭帮助');header.append(heading,closeButton);
   body=el('div','mddoc-help-body');
   select=el('select');select.setAttribute('aria-label','选择许可证');select.hidden=true;
   text=el('pre','mddoc-help-content');text.tabIndex=0;text.setAttribute('aria-label','帮助内容');
   changelog=el('article','mddoc-help-changelog');changelog.hidden=true;changelog.tabIndex=0;changelog.setAttribute('aria-label','变更记录');
   status=el('p','mddoc-help-status');status.setAttribute('role','status');body.append(select,text,changelog,status);
   const footer=el('div','mddoc-help-footer'),metadata=el('div','mddoc-help-meta');
   source=el('span','mddoc-help-source');const copyright=el('span','mddoc-help-copyright','Copyright © pang hui');metadata.append(source,copyright);
   done=el('button','mddoc-help-done','关闭');done.type='button';footer.append(metadata,done);dialog.append(header,body,footer);doc.body.append(dialog);
   select.addEventListener('change',showSection);closeButton.addEventListener('click',close);done.addEventListener('click',close);
   dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
   dialog.addEventListener('keydown',event=>event.stopPropagation());
  }
  async function open(kind){
   if(!['changelog','licenses','about'].includes(kind))throw Error('Invalid help topic');
   ensureDialog();
   const token=++request;
   if(!dialog.open){
    previous=doc.activeElement;selection=typeof previous?.selectionStart==='number'?[previous.selectionStart,previous.selectionEnd,previous.selectionDirection]:null;
    const current=doc.getSelection();ranges=current?Array.from({length:current.rangeCount},(_,i)=>current.getRangeAt(i).cloneRange()):[];
    dialog.showModal();
   }
   clear();dialog.dataset.topic=kind;
   title.textContent=({changelog:'升级记录',licenses:'开源许可',about:'关于 MdDoc'})[kind];
   intro.textContent=({changelog:'查看 MdDoc 的版本变化与功能改进',licenses:'随应用提供的许可原文与第三方通知',about:'轻量、离线的 Markdown 编辑空间'})[kind];
   source.textContent=({changelog:'源文件：CHANGELOG.md',licenses:'来源：随应用分发的许可证文件',about:'MdDoc · Windows 便携版'})[kind];
   text.hidden=kind==='changelog';changelog.hidden=kind!=='changelog';
   status.textContent='正在读取本地资料…';closeButton.focus();
   try{
    const data=await desktop.help(kind);if(token!==request||!dialog?.open)return;
    title.textContent=data.title;sections=Array.isArray(data.sections)?data.sections:[];
    if(sections.length){
     sections.forEach((section,index)=>{const option=el('option',null,section.name);option.value=String(index);select.append(option);});
     select.hidden=false;select.value='0';showSection();status.textContent=`共 ${sections.length} 项许可与通知。保留上游版权及许可原文。`;
    }else if(kind==='changelog'){showChangelog(data.text||'');status.textContent='本地版本说明，不联网检查更新。';}
    else {text.textContent=data.text||'';status.textContent='';}
    body.scrollTop=0;
   }catch(error){if(token===request&&dialog?.open){clear();status.textContent='无法读取帮助资料，请确认应用文件完整或重新构建。';}}
  }
  return {open,close,isOpen:()=>!!dialog?.open,destroy(){request++;close();dialog?.remove();dialog=null;}};
 }
 return {create,parseChangelog};
});
