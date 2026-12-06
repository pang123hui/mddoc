using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.IO.Compression;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MdDocPrototype;
static class Program {
 [STAThread] static void Main(string[] args) { StartupTrace.Mark("main.enter"); ApplicationConfiguration.Initialize(); StartupTrace.Mark("app.configured"); try {
#if DEBUG
 if(args.Contains("--test-drop-capability") && Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST")=="1"){Application.Run(new DropCapabilityProbe());return;}
#endif
#if DEBUG || MDDOC_PROFILE
 if(args.Contains("--test-dialog-probe") && Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST")=="1") { Application.Run(new DialogProbe()); return; }
#endif
 _=CoreWebView2Environment.GetAvailableBrowserVersionString(); StartupTrace.Mark("runtime.available"); var host=new Host(args);StartupTrace.Mark("host.constructed");Application.Run(host); } catch(Exception e) { MessageBox.Show("MdDoc WebView2 原型无法启动。请确认已安装 .NET Desktop Runtime 8 x64 和 Microsoft Edge WebView2 Runtime。\n\n"+UserMessages.Error(e),"原型启动失败"); } }
}
sealed class Doc { public string Id=Guid.NewGuid().ToString(); public string? Path; public long PathGeneration; public string Text="",Original="",Eol="LF"; public bool Bom; public string? Hash; public bool ForceDirty; public bool Dirty=>ForceDirty||Text!=Original; }
sealed partial class Host:Form {
 const string Origin="mddoc://app/index.html"; const int MaxText=DocumentEncoding.MaxFileBytes;
 readonly WebView2 web=new(){Dock=DockStyle.Fill}; readonly Dictionary<string,Doc> docs=new(); readonly Dictionary<string,string> resources=new(StringComparer.Ordinal); readonly SemaphoreSlim gate=new(1,1); readonly string data; Doc active=new(); bool closing,closeRequested; readonly System.Windows.Forms.Timer closeRetry=new(){Interval=500}; CoreWebView2Environment? env;
 Dictionary<string,object> prefs=new(){{"theme","light"},{"fontSize",18},{"pageWidth","wide"}};
 public Host(string[] args) { Text="MdDoc · WebView2 原型 · 实验性恢复"; Width=1320;Height=900; Controls.Add(web);
#if DEBUG || MDDOC_PROFILE
 if(Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST")=="1" && int.TryParse(Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST_CLIENT_WIDTH"),out var clientWidth) && int.TryParse(Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST_CLIENT_HEIGHT"),out var clientHeight) && clientWidth>=800 && clientWidth<=2400 && clientHeight>=600 && clientHeight<=1800) ClientSize=new Size(clientWidth,clientHeight);
#endif
 InitializeNativeMenu();data=Environment.GetEnvironmentVariable("MDDOC_TEST_DATA")??System.IO.Path.Combine(AppContext.BaseDirectory,"prototype-data"); OpenPersistence();StartupTrace.Configure(data);docs.Add(active.Id,active);
 try{foreach(var p in args.Where(p=>!p.StartsWith("--"))) { OpenPath(p); }}catch{recoveryTimer.Dispose();store?.Dispose();throw;} Shown+=async(_,_)=>{try{StartupTrace.Mark("host.shown");InitializePersistence();await Init();}catch(Exception ex){MessageBox.Show(this,UserMessages.Error(ex),"原型启动失败");closing=true;Close();}};
 closeRetry.Tick+=(_,_)=>{if(closeRequested&&web.CoreWebView2!=null)web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{command="close-flush"}));};closeRetry.Start();FormClosed+=(_,_)=>{closeRetry.Dispose();InvalidateDrops();imageLifetime.Cancel();};
 FormClosing+=(_,e)=>{if(closing)return;e.Cancel=true;if(!closeRequested&&web.CoreWebView2!=null){closeRequested=true;web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{command="close-flush"}));}};
 }
 static void NoLinks(string path) { if(path.Length<3||!char.IsAsciiLetter(path[0])||path[1]!=':'||path[2]!='\\'||path[3..].Contains(':')||path.Contains('/')||new DriveInfo(path[..3]).DriveType!=DriveType.Fixed)throw new IOException("Only local fixed-drive paths are supported; UNC, device and mapped network paths are blocked."); var current=System.IO.Path.GetFullPath(path); while(!string.IsNullOrEmpty(current)) {if((File.Exists(current)||Directory.Exists(current))&&(File.GetAttributes(current)&FileAttributes.ReparsePoint)!=0)throw new IOException("Symbolic links/reparse points are not supported.");current=System.IO.Path.GetDirectoryName(current)!;} }
 async Task Init(){
 var root=System.IO.Path.Combine(AppContext.BaseDirectory,"ui"); NoLinks(root);
 foreach(var path in Directory.EnumerateFiles(root,"*",new EnumerationOptions{RecurseSubdirectories=true,AttributesToSkip=FileAttributes.ReparsePoint})){NoLinks(path);var key=System.IO.Path.GetRelativePath(root,path).Replace('\\','/');resources.Add("mddoc://app/"+key,path);}
 StartupTrace.Mark("manifest.ready"); var scheme=new CoreWebView2CustomSchemeRegistration("mddoc"){TreatAsSecure=true,HasAuthorityComponent=true,AllowedOrigins=new List<string>{"mddoc://app"}};
 var options=new CoreWebView2EnvironmentOptions(null,"zh-CN",null,false,new List<CoreWebView2CustomSchemeRegistration>{scheme});
 #if DEBUG || MDDOC_PROFILE
 var port=Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_CDP_PORT");if(Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST")=="1"&&int.TryParse(port,out var n)&&n>=1024&&n<=65535) options.AdditionalBrowserArguments=$"--remote-debugging-port={n} --remote-debugging-address=127.0.0.1";
 #endif
 StartupTrace.Mark("environment.begin"); env=await CoreWebView2Environment.CreateAsync(null,System.IO.Path.Combine(data,"webview"),options);StartupTrace.Mark("environment.end");StartupTrace.Mark("ensure.begin");await web.EnsureCoreWebView2Async(env);StartupTrace.Mark("ensure.end");var core=web.CoreWebView2;ConfigureKeyboardSelection();
 core.Settings.AreDevToolsEnabled=false;core.Settings.AreDefaultContextMenusEnabled=false;core.Settings.AreBrowserAcceleratorKeysEnabled=false;core.Settings.IsStatusBarEnabled=false;core.Settings.IsPasswordAutosaveEnabled=false;core.Settings.IsGeneralAutofillEnabled=false;
 core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);core.WebResourceRequested+=(_,e)=>{if(ImageResource(e))return;var uri=e.Request.Uri;var query=uri.IndexOf('?');if(query>=0&&Regex.IsMatch(uri[query..],@"^\?v=[A-Za-z0-9._-]{1,64}$"))uri=uri[..query]; if(e.Request.Method!="GET"||!resources.TryGetValue(uri,out var resourcePath)){e.Response=env.CreateWebResourceResponse(new MemoryStream(),403,"Blocked","Content-Type: text/plain");return;}try{NoLinks(resourcePath);e.Response=env.CreateWebResourceResponse(File.OpenRead(resourcePath),200,"OK","Content-Type: "+Mime(uri)+"\r\nX-Content-Type-Options: nosniff");}catch{e.Response=env.CreateWebResourceResponse(new MemoryStream(),403,"Blocked","Content-Type: text/plain");}};
 core.NavigationStarting+=(_,e)=>{InvalidateDrops();if(e.Uri!=Origin)e.Cancel=true;else navigationGeneration++;};core.FrameNavigationStarting+=(_,e)=>e.Cancel=true;core.NewWindowRequested+=(_,e)=>e.Handled=true;core.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;core.DownloadStarting+=(_,e)=>e.Cancel=true;
 await core.AddScriptToExecuteOnDocumentCreatedAsync(File.ReadAllText(System.IO.Path.Combine(AppContext.BaseDirectory,"bridge.js")));
  StartupTrace.Mark("bridge.ready");
#if DEBUG || MDDOC_PROFILE
 if(StartupTrace.Enabled)await core.AddScriptToExecuteOnDocumentCreatedAsync("if(window===window.top){document.addEventListener('DOMContentLoaded',()=>{chrome.webview.postMessage({startupEvent:'dom',timeOrigin:performance.timeOrigin,now:performance.now()});let n=0;const t=setInterval(()=>{if(window.appReady){clearInterval(t);chrome.webview.postMessage({startupEvent:'ready',timeOrigin:performance.timeOrigin,now:performance.now()});}else if(++n>6000)clearInterval(t);},20);},{once:true});}");
#endif
 core.NavigationCompleted+=(_,e)=>{if(e.IsSuccess)StartupTrace.Mark("navigation.completed");};
 nativeMenu.Enabled=true;core.WebMessageReceived+=Message;StartupTrace.Mark("navigate");core.Navigate(Origin);
 }
 static string Mime(string s)=>System.IO.Path.GetExtension(s).ToLowerInvariant() switch {".html"=>"text/html; charset=utf-8",".js"=>"application/javascript; charset=utf-8",".css"=>"text/css; charset=utf-8",".json"=>"application/json",".svg"=>"image/svg+xml",".png"=>"image/png",".jpg" or ".jpeg"=>"image/jpeg",".woff"=>"font/woff",".woff2"=>"font/woff2",".ttf"=>"font/ttf",_=>"application/octet-stream"};
 object Tabs()=>docs.Values.Select(d=>new{id=d.Id,name=d.Path==null?"Untitled.md":System.IO.Path.GetFileName(d.Path),path=d.Path,dirty=d.Dirty,utf8Bytes=Encoding.UTF8.GetByteCount(d.Text)}).ToArray();
 object Safe(Doc? d=null){d??=active;return new{id=d.Id,path=d.Path,name=d.Path==null?"Untitled.md":System.IO.Path.GetFileName(d.Path),text=d.Text,dirty=d.Dirty,imageBase=$"mddoc://doc/{d.Id}/{d.PathGeneration}/",eol=d.Eol,tabs=Tabs(),recent=RecentItems(),recentWarning};}
 static string Hash(byte[] b)=>Convert.ToHexString(SHA256.HashData(b));
 static string HashFile(string path){using var stream=File.OpenRead(path);return Convert.ToHexString(SHA256.HashData(stream));}
 Doc OpenPath(string path){if(!System.IO.Path.IsPathFullyQualified(path)||!new[]{".md",".markdown",".mdown"}.Contains(System.IO.Path.GetExtension(path).ToLowerInvariant()))throw new IOException("Choose an absolute Markdown file path.");path=System.IO.Path.GetFullPath(path);NoLinks(path);var prior=docs.Values.FirstOrDefault(d=>string.Equals(d.Path,path,StringComparison.OrdinalIgnoreCase));if(prior!=null)return active=prior;Capacity();byte[] b;using(var input=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){b=DocumentEncoding.ReadBounded(input);}var bom=b.AsSpan().StartsWith(new byte[]{239,187,191});var text=new UTF8Encoding(false,true).GetString(b,bom?3:0,b.Length-(bom?3:0));if(docs.Values.Sum(x=>(long)Encoding.UTF8.GetByteCount(x.Text))+Encoding.UTF8.GetByteCount(text)>SessionStore.MaxSessionBytes)throw new IOException("Opening this document exceeds the 24 MB UTF-8 session limit.");var d=new Doc{Path=path,Text=text,Original=text,Bom=bom,Eol=text.Contains("\r\n")?"CRLF":"LF",Hash=Hash(b)};docs.Add(d.Id,d);return active=d;}
 void Capacity(){if(docs.Count>=20)throw new IOException("Maximum 20 tabs.");if(docs.Values.Sum(d=>(long)Encoding.UTF8.GetByteCount(d.Text))>24*1024*1024)throw new IOException("Session size limit reached.");}
 Doc Get(JsonElement a,int i){var id=Str(a,i,100);if(!docs.TryGetValue(id,out var d))throw new IOException("Unknown document.");return d;}
 static string Str(JsonElement a,int i,int max){if(a.GetArrayLength()<=i||a[i].ValueKind!=JsonValueKind.String)throw new IOException("Invalid argument.");var s=a[i].GetString()!;if(s.Length>max)throw new IOException("Argument too large.");return s;}
 static bool Bool(JsonElement a,int i)=>a.GetArrayLength()>i&&a[i].ValueKind==JsonValueKind.True;
  void Message(object? sender,CoreWebView2WebMessageReceivedEventArgs e)
 {
  // Capture COM event data before returning; modal dialogs run on a later UI queue turn.
  if(e.Source!=Origin)return;
  var payload=e.WebMessageAsJson;
  if(payload.Length>40*1024*1024)return;
  var generation=navigationGeneration;
  try{if(CaptureDrop(payload,e,dropGeneration))return;}catch{return;}
  BeginInvoke(new Action(async()=>await HandleMessage(payload,generation)));
 }
 async Task HandleMessage(string payload,long generation){int id=0;await gate.WaitAsync();try{if(generation!=navigationGeneration||web.CoreWebView2?.Source!=Origin)return;using var json=JsonDocument.Parse(payload);var r=json.RootElement;
#if DEBUG || MDDOC_PROFILE
 if(StartupTrace.Enabled && r.ValueKind==JsonValueKind.Object && r.TryGetProperty("startupEvent",out var diagnostic))
 {
  if(r.EnumerateObject().Count()!=3 || diagnostic.ValueKind!=JsonValueKind.String || !r.TryGetProperty("timeOrigin",out var origin) || !origin.TryGetDouble(out var originValue) || !r.TryGetProperty("now",out var now) || !now.TryGetDouble(out var nowValue))return;
  if(diagnostic.GetString()=="ready")StartupTrace.RecordFrontend(originValue,nowValue);else if(diagnostic.GetString()=="dom")StartupTrace.RecordDomContentLoaded(originValue,nowValue);
  return;
 }
#endif
 id=r.GetProperty("id").GetInt32();if(id<=0)throw new IOException("Invalid request ID.");var name=r.GetProperty("name").GetString();var a=r.GetProperty("args");if(a.ValueKind!=JsonValueKind.Array||a.GetArrayLength()>3)throw new IOException("Invalid arguments.");var result=await Dispatch(name,a);if(IsDisposed||generation!=navigationGeneration||web.CoreWebView2?.Source!=Origin)return;web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,result}));}catch(Exception ex){if(!IsDisposed&&generation==navigationGeneration&&web.CoreWebView2?.Source==Origin)web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,error=UserMessages.Error(ex)}));}finally{gate.Release();}}
 async Task<object?> Dispatch(string? name,JsonElement a){switch(name){
 case "bootstrap":var p=new Dictionary<string,object>(prefs){{"recent",RecentItems()}};return new{document=Safe(),preferences=p,version=typeof(Program).Assembly.GetCustomAttributes(typeof(System.Reflection.AssemblyInformationalVersionAttribute),false).Cast<System.Reflection.AssemblyInformationalVersionAttribute>().Single().InformationalVersion,dataDir=data};
 case "newDocument":Capacity();active=new();docs.Add(active.Id,active);return Safe();
 case "activate":active=Get(a,0);return Safe();
 case "change":var d=Get(a,0);var text=Str(a,1,MaxText);if(Encoding.UTF8.GetByteCount(text)>MaxText)throw new IOException("Document exceeds 12 MB UTF-8.");if(docs.Values.Where(x=>x.Id!=d.Id).Sum(x=>(long)Encoding.UTF8.GetByteCount(x.Text))+Encoding.UTF8.GetByteCount(text)>24*1024*1024)throw new IOException("Session size limit reached.");d.Text=text;QueueRecovery();return true;
 case "importImages":return await ImportImages(a);
 case "importDroppedImages":return await ImportDroppedImages(a);
 case "chooseImages":return await ChooseImages(a);
 case "openDropped":if(a.GetArrayLength()!=1)throw new IOException("Invalid drop request.");return OpenDropped(Str(a,0,48));
 case "open":recentWarning=null;if(a.GetArrayLength()>0){var approved=ResolveRecent(a[0]);OpenPath(approved);RecordApprovedRecent(approved);}else{using var pick=new OpenFileDialog{AutoUpgradeEnabled=false,InitialDirectory=data,Title="打开 Markdown 文档",Filter="Markdown 文档|*.md;*.markdown;*.mdown",CheckFileExists=true};if(NativeDialogs.Show(this,pick,data)!=DialogResult.OK)return null;OpenPath(pick.FileName);RecordApprovedRecent(pick.FileName);}return Safe();
 case "save":var save=Get(a,1);if(save!=active)throw new IOException("Inactive document.");return Save(save,Bool(a,0))?Safe(save):null;
 case "closeDocument":var close=Get(a,0);if(!MayLeave(close))return new{canceled=true,tabs=Tabs()};docs.Remove(close.Id);if(active==close){active=docs.Values.LastOrDefault()??new Doc();docs.TryAdd(active.Id,active);}FlushRecovery();return Safe();
 case "closeReady":if(!closeRequested)return false;closeRequested=false;try{foreach(var item in docs.Values)if(!MayLeave(item))return new{canceled=true,tabs=Tabs(),documents=docs.Values.Select(x=>Safe(x)).ToArray()};}catch(Exception error){return new{canceled=true,error=UserMessages.Error(error),tabs=Tabs(),documents=docs.Values.Select(x=>Safe(x)).ToArray()};}FlushRecovery(true);closing=true;BeginInvoke(()=>Close());return true;
 case "preferences":return ApplyPreferences(a[0]);
 case "openLink":return OpenExternalLink(a);
 case "help":return HelpContent(a);
 case "view":if(a.GetArrayLength()!=1)throw new IOException("Invalid view request.");return ViewAction(Str(a,0,20));
 case "exportFile":if(Get(a,2)!=active)throw new IOException("Inactive document.");return await Export(Str(a,0,10),a[1]);
 default:throw new IOException("Prototype: this operation is not supported. This operation is unavailable; only static PNG/JPEG image import is supported and external links remain disabled.");}}
 bool MayLeave(Doc d){if(!d.Dirty)return true;var answer=MessageBox.Show(this,$"是否保存对 {System.IO.Path.GetFileName(d.Path)??"未命名.md"} 的修改？","WebView2 原型",MessageBoxButtons.YesNoCancel);if(answer==DialogResult.No)return true;if(answer!=DialogResult.Yes||!Save(d,false))return false;if(recentWarning!=null)MessageBox.Show(this,recentWarning,"文档已保存：最近文档列表提示",MessageBoxButtons.OK,MessageBoxIcon.Warning);return true;}
 bool Save(Doc d,bool saveAs){recentWarning=null;var path=d.Path;bool nativeApproved=saveAs||path==null;if(nativeApproved){using var pick=new SaveFileDialog{AutoUpgradeEnabled=false,InitialDirectory=data,Title="另存为 Markdown 文档",Filter="Markdown 文档|*.md",DefaultExt="md",FileName=System.IO.Path.GetFileName(path)??"Untitled.md",OverwritePrompt=true};if(NativeDialogs.Show(this,pick,data)!=DialogResult.OK)return false;path=pick.FileName;}if(path==null)throw new IOException("No save path was selected.");NoLinks(path);if(docs.Values.Any(other=>other!=d&&string.Equals(other.Path,System.IO.Path.GetFullPath(path),StringComparison.OrdinalIgnoreCase)))throw new IOException("This save target is already open in another tab. Choose a different file.");if(!ConfirmImageRelocation(d,path))return false;if(string.Equals(path,d.Path,StringComparison.OrdinalIgnoreCase)&&d.Hash!=null&&(!File.Exists(path)||HashFile(path)!=d.Hash))throw new IOException("External modification conflict. Original file was not overwritten. Use Save As.");if(!d.Dirty&&string.Equals(path,d.Path,StringComparison.OrdinalIgnoreCase)){if(nativeApproved)RecordApprovedRecent(path);return true;}var encoded=DocumentEncoding.Prepare(d.Text,d.Eol,d.Bom,docs.Values.Where(other=>other!=d).Sum(other=>(long)Encoding.UTF8.GetByteCount(other.Text)),SessionStore.MaxSessionBytes);var text=encoded.Text;var bytes=encoded.Bytes;var temp=path+".mddoc-"+Guid.NewGuid().ToString("N")+".tmp";try{using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(bytes);stream.Flush(true);}if(File.Exists(path)){var backup=path+".mddoc-backup-"+DateTime.UtcNow.ToString("yyyyMMddHHmmssfff")+"-"+Guid.NewGuid().ToString("N")[..6]+".bak";File.Replace(temp,path,backup);}else File.Move(temp,path);}finally{if(File.Exists(temp))File.Delete(temp);}if(!string.Equals(d.Path,path,StringComparison.OrdinalIgnoreCase))d.PathGeneration++;d.Path=path;d.Text=text;d.Original=text;d.ForceDirty=false;d.Hash=Hash(bytes);if(nativeApproved)RecordApprovedRecent(path);FlushRecovery();return true;}
 async Task<object?> Export(string kind,JsonElement payload)
 {
    if(kind=="docx")
  {
   if(payload.ValueKind!=JsonValueKind.Object || !payload.TryGetProperty("base64",out var encoded) || encoded.ValueKind!=JsonValueKind.String)throw new IOException("Invalid Word export.");
   var exportDoc=active;var exportPathGeneration=active.PathGeneration;var exportPageGeneration=navigationGeneration;
   bool WordContextCurrent()=>!IsDisposed&&!imageLifetime.IsCancellationRequested&&active==exportDoc&&docs.TryGetValue(exportDoc.Id,out var current)&&ReferenceEquals(current,exportDoc)&&exportDoc.PathGeneration==exportPathGeneration&&navigationGeneration==exportPageGeneration;
   byte[] word;await imageDecodeGate.WaitAsync(imageLifetime.Token);try{word=await Task.Run(()=>ExportWord.ValidateBase64(encoded.GetString()!),imageLifetime.Token);}finally{imageDecodeGate.Release();}
   if(!WordContextCurrent())throw new IOException("Document changed while preparing Word export. Retry.");
   if(payload.TryGetProperty("warnings",out var imageWarnings)&&imageWarnings.ValueKind==JsonValueKind.Array&&imageWarnings.GetArrayLength()>0&&!NativeDialogs.ConfirmExport(this,new[]{"部分图片无法嵌入，已用替代文字代替。分享前请检查导出结果。"},data))return null;
   if(!NativeDialogs.ConfirmExport(this,new[]{"Word 导出保留可编辑的段落、列表、表格和提示块，并嵌入支持的本地 PNG/JPEG 图片。缺失或不支持的图片使用替代文字；图表和公式保留源码。无法完整保留编辑器排版。已有超链接在 Word 中仍可点击。"},data))return null;
   using var wordDialog=new SaveFileDialog{AutoUpgradeEnabled=false,InitialDirectory=data,Title="导出 Word 文档",Filter="Word 文档|*.docx",DefaultExt="docx",FileName="Export.docx",OverwritePrompt=true};
   if(NativeDialogs.Show(this,wordDialog,data)!=DialogResult.OK)return null;
   if(!WordContextCurrent())throw new IOException("Document changed before Word export was saved. Retry.");
   WriteExport(wordDialog.FileName,word);
   return wordDialog.FileName;
  }
  if(kind is not ("pdf" or "html" or "png"))throw new IOException("Unsupported export format.");
  if(payload.ValueKind!=JsonValueKind.Object)throw new IOException("Invalid export.");
  var html=payload.GetProperty("html").GetString()??"";
  var css=payload.GetProperty("css").GetString()??"";
  if(Encoding.UTF8.GetByteCount(html)+(long)Encoding.UTF8.GetByteCount(css)>8*1024*1024)throw new IOException("Export exceeds prototype 8 MB limit.");
  var visualDoc=active;var visualGeneration=active.PathGeneration;var visualPage=navigationGeneration;
  bool VisualCurrent()=>!IsDisposed&&!imageLifetime.IsCancellationRequested&&active==visualDoc&&docs.ContainsKey(visualDoc.Id)&&visualDoc.PathGeneration==visualGeneration&&navigationGeneration==visualPage;
  ExportPage? standalone=null;
  if(kind=="html")
  {
   await imageDecodeGate.WaitAsync(imageLifetime.Token);try{standalone=await Task.Run(()=>ExportContent.BuildPage(html,css),imageLifetime.Token);}finally{imageDecodeGate.Release();}
   if(!VisualCurrent())throw new IOException("Document changed during HTML export.");
   if(!NativeDialogs.ConfirmExport(this,standalone.Warnings,data))return null;
  }
  using var pick=new SaveFileDialog{AutoUpgradeEnabled=false,InitialDirectory=data,Title="导出 "+kind.ToUpperInvariant()+" 文件",Filter=kind.ToUpperInvariant()+" 文件|*."+kind,DefaultExt=kind,FileName="Export."+kind,OverwritePrompt=true};
  if(NativeDialogs.Show(this,pick,data)!=DialogResult.OK)return null;
  NoLinks(pick.FileName);
  byte[] bytes;
  if(standalone!=null)bytes=Encoding.UTF8.GetBytes(standalone.Html);
  else
  {
   var page="<!doctype html><html><head><meta charset='utf-8'><meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'\"><style>"+css+"</style></head><body><main class='vditor-reset'>"+html+"</main></body></html>";
   bytes=kind=="pdf"?await ExportPdf.RenderAsync(this,env!,page):await ExportPng.CaptureAsync(this,env!,page);
  }
  if(!VisualCurrent())throw new IOException("Document changed before export was saved.");
  WriteExport(pick.FileName,bytes);
  return pick.FileName;
 }
 static void WriteExport(string path,byte[] bytes)
 {
  NoLinks(path);
  var temporary=path+".mddoc-export-"+Guid.NewGuid().ToString("N")+".tmp";
  try
  {
   using(var stream=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(bytes);stream.Flush(true);}
   NoLinks(path);
   if(File.Exists(path))File.Replace(temporary,path,path+".mddoc-export-backup-"+Guid.NewGuid().ToString("N")+".bak");
   else File.Move(temporary,path);
  }
  finally { if(File.Exists(temporary))File.Delete(temporary); }
 }
}
