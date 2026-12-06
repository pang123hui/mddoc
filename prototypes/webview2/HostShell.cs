using System.Text.Json;
using System.IO.Compression;
namespace MdDocPrototype;
sealed partial class Host
{
 readonly MenuStrip nativeMenu=new(){Dock=DockStyle.Top};
 Rectangle normalBounds;FormWindowState previousWindowState;bool fullScreen;
 static readonly HashSet<string> MenuCommands=new(StringComparer.Ordinal){"new","open","close-tab","save","save-as","export-pdf","export-docx","export-html","export-png","undo","redo","find","replace","palette","switch-document","next-tab","previous-tab","source","focus","theme","help-about","help-changelog","help-licenses"};
 void SendMenu(string command){if(!MenuCommands.Contains(command)||web.CoreWebView2==null)return;web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{command}));}
 void InitializeNativeMenu()
 {
  ToolStripMenuItem Section(string label){var item=new ToolStripMenuItem(label);nativeMenu.Items.Add(item);return item;}
  void Add(ToolStripMenuItem parent,string text,string command,string shortcut=""){var item=new ToolStripMenuItem(text){ShortcutKeyDisplayString=shortcut};item.Click+=(_,_)=>SendMenu(command);parent.DropDownItems.Add(item);}
  var file=Section("文件(&F)");Add(file,"新建","new","Ctrl+N");Add(file,"打开…","open","Ctrl+O");Add(file,"关闭标签","close-tab","Ctrl+W");file.DropDownItems.Add(new ToolStripSeparator());Add(file,"保存","save","Ctrl+S");Add(file,"另存为…","save-as","Ctrl+Shift+S");var export=new ToolStripMenuItem("导出");file.DropDownItems.Add(export);foreach(var format in new[]{"pdf","docx","html","png"})Add(export,format.ToUpperInvariant()+"…","export-"+format,format=="pdf"?"Ctrl+P":"");file.DropDownItems.Add(new ToolStripSeparator());var quit=new ToolStripMenuItem("退出");quit.Click+=(_,_)=>Close();file.DropDownItems.Add(quit);
  var edit=Section("编辑(&E)");Add(edit,"撤销","undo","Ctrl+Z");Add(edit,"重做","redo","Ctrl+Shift+Z / Ctrl+Y");edit.DropDownItems.Add(new ToolStripSeparator());Add(edit,"查找…","find","Ctrl+F");Add(edit,"替换…","replace","Ctrl+Alt+F");
  AddSelectAllMenu(edit);
  var view=Section("视图(&V)");Add(view,"命令面板…","palette","Ctrl+Shift+P");Add(view,"切换文档…","switch-document","Ctrl+Alt+O");Add(view,"下一标签","next-tab","Ctrl+Tab");Add(view,"上一标签","previous-tab","Ctrl+Shift+Tab");Add(view,"源码 / 即时渲染","source","Ctrl+/");Add(view,"专注模式","focus","F8");Add(view,"切换主题","theme");view.DropDownItems.Add(new ToolStripSeparator());
  foreach(var item in new[]{("实际大小","reset","Ctrl+0"),("放大","in","Ctrl++"),("缩小","out","Ctrl+-"),("全屏 / 还原","fullscreen","F11")}){var entry=new ToolStripMenuItem(item.Item1){ShortcutKeyDisplayString=item.Item3};entry.Click+=(_,_)=>ViewAction(item.Item2);view.DropDownItems.Add(entry);}
  var help=Section("帮助(&H)");Add(help,"原型升级记录","help-changelog");Add(help,"许可证与组件通知","help-licenses");Add(help,"关于 WebView2 原型","help-about");
  nativeMenu.Enabled=false;MainMenuStrip=nativeMenu;Controls.Add(nativeMenu);web.BringToFront();ClientSize=new Size(ClientSize.Width,ClientSize.Height+nativeMenu.PreferredSize.Height);
 }
 object ViewAction(string action)
 {
  if(action=="fullscreen"){
   if(!fullScreen){previousWindowState=WindowState;normalBounds=WindowState==FormWindowState.Normal?Bounds:RestoreBounds;WindowState=FormWindowState.Normal;FormBorderStyle=FormBorderStyle.None;Bounds=Screen.FromControl(this).Bounds;fullScreen=true;}
   else{FormBorderStyle=FormBorderStyle.Sizable;Bounds=normalBounds;WindowState=previousWindowState;fullScreen=false;}
  }else if(action is "in" or "out" or "reset")web.ZoomFactor=action=="reset"?1:Math.Clamp(Math.Round(web.ZoomFactor+(action=="in"?.1:-.1),2),.5,2);
  else throw new IOException("Unknown view action.");
  return new{zoom=web.ZoomFactor,fullScreen};
 }
 object HelpContent(JsonElement args)
 {
  if(args.GetArrayLength()!=1)throw new IOException("Invalid help request.");var topic=Str(args,0,30);if(topic is not ("about" or "licenses" or "changelog"))throw new IOException("Unknown help topic.");
  var version=typeof(Program).Assembly.GetCustomAttributes(typeof(System.Reflection.AssemblyInformationalVersionAttribute),false).Cast<System.Reflection.AssemblyInformationalVersionAttribute>().Single().InformationalVersion;
  if(topic=="about")return new{title="MdDoc WebView2 原型 "+version,text="独立实验原型，不覆盖稳定版。只使用本地资源，不自动打开网络页面。\n静态PNG/JPEG图片为受限实验支持，其他格式、方向与色彩管理尚未完全对等。\n.NET 8支持截至2026-11-10，正式迁移前应选择受支持LTS。\n原生复制/剪切先验证选区并确认写入成功；纯文本粘贴菜单仅支持源码与搜索框，不支持富文本或图片。原有Ctrl+V与完整剪贴板格式对等另行验证。"};
  if(topic=="changelog")return new{title="WebView2 原型升级记录 "+version,text=File.ReadAllText(Path.Combine(AppContext.BaseDirectory,"PROTOTYPE-CHANGELOG.md"),System.Text.Encoding.UTF8)};
  using var zipped=new GZipStream(File.OpenRead(resources["mddoc://app/vendor/help-data.json.gz"]),CompressionMode.Decompress);using var json=JsonDocument.Parse(zipped);var sections=json.RootElement.GetProperty("licenses").EnumerateArray().Select(x=>new{name=x.GetProperty("name").GetString(),text=x.GetProperty("text").GetString()}).ToList();
  foreach(var item in new[]{("原型宿主组件通知","HOST-COMPONENT-NOTICES.txt"),("Microsoft WebView2 SDK","WEBVIEW2-SDK-LICENSE.txt"),("AngleSharp","ANGLESHARP-LICENSE.txt")})sections.Add(new{name=(string?)item.Item1,text=(string?)File.ReadAllText(Path.Combine(AppContext.BaseDirectory,item.Item2),System.Text.Encoding.UTF8)});
  return new{title="原型许可证与组件通知",sections};
 }
}
