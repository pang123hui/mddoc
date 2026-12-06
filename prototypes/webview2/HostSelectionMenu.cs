using System.Text;
using System.Text.Json;
namespace MdDocPrototype;
sealed partial class Host
{
 bool keyboardSelectionBusy; readonly HashSet<Keys> selectionKeysDown=new(); List<ToolStripMenuItem> selectionEntries=new();
 [System.Diagnostics.Conditional("DEBUG")]
 void ClipboardTrace(string phase){
#if DEBUG
  if(Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST")!="1"||Environment.GetEnvironmentVariable("MDDOC_CLIPBOARD_TRACE")!="1")return;
  try{var file=System.IO.Path.Combine(data,"clipboard-timing.jsonl");if(File.Exists(file)&&new FileInfo(file).Length>1024*1024)return;File.AppendAllText(file,JsonSerializer.Serialize(new{phase,ticks=Environment.TickCount64,reads=Interlocked.Read(ref NativeClipboardText.ReadAttempts),dataRequests=Interlocked.Read(ref NativeClipboardText.DataRequests)})+"\n");}catch{}
#endif
 }
 long selectAllRequest;string? selectAllToken;long selectAllPage,selectAllPath;Doc? selectAllDoc;long selectAllStarted;
 void AddSelectAllMenu(ToolStripMenuItem edit)
 {
  var entries=selectionEntries;
  foreach(var action in new[]{"selectAll","copy","cut","pasteText"}){
   var item=new ToolStripMenuItem(action switch{"selectAll"=>"全选","copy"=>"复制","cut"=>"剪切",_=>"纯文本粘贴（源码/搜索框）"}){ShortcutKeyDisplayString=action switch{"selectAll"=>"Ctrl+A","copy"=>"Ctrl+C","cut"=>"Ctrl+X",_=>""},Enabled=false};entries.Add(item);edit.DropDownItems.Add(item);
   item.Click+=async(_,_)=>await RunNativeSelectionAction(action,entries);
  }
  edit.DropDownOpening+=async(_,_)=>{
   var request=++selectAllRequest;foreach(var item in entries)item.Enabled=false;selectAllToken=null;if(web.CoreWebView2==null||IsDisposed)return;
   var token=Guid.NewGuid().ToString("N");var page=navigationGeneration;var doc=active;
   try{var ready=await web.CoreWebView2.ExecuteScriptAsync("window.prototypeSelectAll?.prepare("+JsonSerializer.Serialize(token)+") === true");
    if(request!=selectAllRequest||ready!="true"||IsDisposed||page!=navigationGeneration||active!=doc||web.CoreWebView2.Source!=Origin||!edit.DropDown.Visible)return;
    selectAllToken=token;selectAllPage=page;selectAllDoc=doc;selectAllPath=doc.PathGeneration;selectAllStarted=Environment.TickCount64;foreach(var item in entries)item.Enabled=true;
   }catch{if(request==selectAllRequest)selectAllToken=null;}
  };
 }
 void ConfigureKeyboardSelection()
 {
  web.KeyUp+=(_,e)=>selectionKeysDown.Remove(e.KeyCode);
  web.LostFocus+=(_,_)=>selectionKeysDown.Clear();
  web.KeyDown+=async(_,e)=>{
   var exact=(e.KeyCode==Keys.X&&e.Modifiers==Keys.Control)||(e.KeyCode==Keys.Delete&&e.Modifiers==Keys.Shift);
   if(!exact)return;
   // Keep the WebView event flowing to the synchronous JS capture guard. Never invoke browser cut.
   if(!selectionKeysDown.Add(e.KeyCode)||keyboardSelectionBusy)return;
   var page=navigationGeneration;var doc=active;var path=doc.PathGeneration;keyboardSelectionBusy=true;
   try{
    await Task.Delay(25,imageLifetime.Token);
    if(IsDisposed||imageLifetime.IsCancellationRequested||page!=navigationGeneration||active!=doc||doc.PathGeneration!=path||web.CoreWebView2?.Source!=Origin)return;
    var token=Guid.NewGuid().ToString("N");
    var ready=await web.CoreWebView2.ExecuteScriptAsync("window.prototypeSelectAll?.prepareKeyboard("+JsonSerializer.Serialize(token)+") === true");
    if(ready!="true"||IsDisposed||page!=navigationGeneration||active!=doc||doc.PathGeneration!=path){if(!IsDisposed&&!imageLifetime.IsCancellationRequested)MessageBox.Show(this,"无法核实原选区，已取消剪切。请重新选中文本后，使用“编辑 > 剪切”。","原型操作提示");return;}
    selectAllToken=token;selectAllPage=page;selectAllDoc=doc;selectAllPath=path;selectAllStarted=Environment.TickCount64;
    await RunNativeSelectionAction("cut",selectionEntries);
   }catch(OperationCanceledException){}catch(Exception error){if(!IsDisposed&&!imageLifetime.IsCancellationRequested)MessageBox.Show(this,"已取消快捷键剪切："+UserMessages.Error(error),"原型操作提示");}finally{keyboardSelectionBusy=false;}
  };
 }
 async Task RunNativeSelectionAction(string action,List<ToolStripMenuItem> entries)
 {
  ClipboardTrace("action."+action);var token=selectAllToken;var page=selectAllPage;var doc=selectAllDoc;var path=selectAllPath;var started=selectAllStarted;selectAllToken=null;foreach(var item in entries)item.Enabled=false;
  bool Current()=>!IsDisposed&&!imageLifetime.IsCancellationRequested&&page==navigationGeneration&&doc==active&&doc.PathGeneration==path&&Environment.TickCount64-started<=10000&&web.CoreWebView2?.Source==Origin;
  void Notice(string message){if(!IsDisposed&&!imageLifetime.IsCancellationRequested&&page==navigationGeneration&&web.CoreWebView2?.Source==Origin)MessageBox.Show(this,message,"原型操作提示",MessageBoxButtons.OK,MessageBoxIcon.Information);}
  const string expired="选区操作已过期或选区已改变。未复制或剪切任何内容，请重新打开“编辑”菜单。";
  var copied=false;
  if(token==null||!Current()){ClipboardTrace("action.stale");Notice(expired);return;}var literal=JsonSerializer.Serialize(token);
  try{
   web.Focus();
   if(action=="selectAll"){
    var ready=await web.CoreWebView2.ExecuteScriptAsync("window.prototypeSelectAll?.consume("+literal+") === true");if(ready!="true"||!Current()){Notice("选区操作已过期或选区已改变，请重新打开“编辑”菜单。");return;}
    await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent","{\"type\":\"rawKeyDown\",\"commands\":[\"selectAll\"]}");return;
   }
   if(action=="pasteText"){
    var permitted=await web.CoreWebView2.ExecuteScriptAsync("window.prototypeSelectAll?.canPaste("+literal+") === true");
    if(permitted!="true"||!Current()){ClipboardTrace("paste.preflight.reject");Notice("未读取或粘贴任何内容。“纯文本粘贴”仅支持未改变的 Markdown 源码或搜索框选区。");return;}
    ClipboardTrace("paste.read.begin");var pasteText=await NativeClipboardText.ReadAsync(imageLifetime.Token);ClipboardTrace("paste.read.end");ClipboardTextPolicy.Validate(pasteText);if(!Current()){Notice(expired);return;}
    var budgets=JsonSerializer.Serialize(docs.Values.Select(d=>new{id=d.Id,bytes=Encoding.UTF8.GetByteCount(d.Text)}));
    var applied=await web.CoreWebView2.ExecuteScriptAsync("(()=>{try{return {ok:window.prototypeSelectAll?.commitPaste("+literal+","+JsonSerializer.Serialize(pasteText)+","+budgets+")===true}}catch(e){return {ok:false,error:String(e.message||e).slice(0,512)}}})()");
    using var pasteResult=JsonDocument.Parse(applied);var pasted=pasteResult.RootElement.ValueKind==JsonValueKind.Object&&pasteResult.RootElement.TryGetProperty("ok",out var okay)&&okay.ValueKind==JsonValueKind.True;
    ClipboardTrace(pasted?"paste.commit.ok":"paste.commit.reject");if(!pasted){var message="未粘贴文本。选区已改变，或目标不是源码/搜索框。";if(pasteResult.RootElement.ValueKind==JsonValueKind.Object&&pasteResult.RootElement.TryGetProperty("error",out var detail)&&detail.ValueKind==JsonValueKind.String)message=UserMessages.Text(detail.GetString()!);Notice(message);}return;
   }
   if(action is not ("copy" or "cut"))return;
   var result=await web.CoreWebView2.ExecuteScriptAsync("window.prototypeSelectAll?.collect("+literal+")");if(!Current()){Notice(expired);return;}
   if(result.Length>80*1024*1024)throw new IOException("Clipboard selection exceeds the limit.");
   using var json=JsonDocument.Parse(result);if(json.RootElement.ValueKind!=JsonValueKind.Object||!json.RootElement.TryGetProperty("text",out var value)||value.ValueKind!=JsonValueKind.String){Notice(expired);return;}
   var text=value.GetString()!;ClipboardTextPolicy.Validate(text);
   // No read-back of the previous clipboard, no retries, no deletion on failure.
   var dataObject=new DataObject();dataObject.SetData(DataFormats.UnicodeText,false,text);Clipboard.SetDataObject(dataObject,true,0,0);copied=true;
   if(action=="cut"){
    if(!Current()){Notice("复制成功，但选区操作已过期或选区已改变。未剪切任何内容。");return;}
    var applied=await web.CoreWebView2.ExecuteScriptAsync("window.prototypeSelectAll?.commitCut("+literal+") === true");
    if(applied!="true")Notice("复制成功，但选区已改变。未剪切任何内容。");
   }
  }catch(Exception error){ClipboardTrace("action.error");Notice((copied?"复制已成功，但无法确认后续操作。请先检查文档，不要重复剪切。":"剪贴板操作未完成。写入成功前不会剪切文本。")+UserMessages.Error(error));}
  finally{if(Current())try{await web.CoreWebView2.ExecuteScriptAsync("window.prototypeSelectAll?.cancel("+literal+")");}catch{}}
 }
}
