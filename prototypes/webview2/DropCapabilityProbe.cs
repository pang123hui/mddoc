#if DEBUG
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Text;
using System.Text.Json;
namespace MdDocPrototype;
sealed class DropCapabilityProbe:Form
{
 const string Origin="https://drop-probe.invalid/";
 readonly WebView2 web=new(){Dock=DockStyle.Fill};
 readonly string data;
 readonly SessionStore profile;
 readonly List<object> results=new();
 public DropCapabilityProbe(){Text="MdDoc 文件能力诊断：仅限合成测试文件";Width=1000;Height=720;Controls.Add(web);data=Environment.GetEnvironmentVariable("MDDOC_TEST_DATA")??throw new IOException("Probe needs isolated MDDOC_TEST_DATA.");profile=SessionStore.Open(data);FormClosed+=(_,_)=>profile.Dispose();Shown+=async(_,_)=>{try{await Init();}catch(Exception e){MessageBox.Show(this,UserMessages.Error(e),"诊断失败");Close();}};}
 async Task Init(){
  var options=new CoreWebView2EnvironmentOptions();
  if(int.TryParse(Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_CDP_PORT"),out var port)&&port>=1024&&port<=65535)options.AdditionalBrowserArguments=$"--remote-debugging-port={port} --remote-debugging-address=127.0.0.1";
  var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"webview"),options);await web.EnsureCoreWebView2Async(env);var c=web.CoreWebView2;
  c.Settings.AreDevToolsEnabled=false;c.Settings.AreDefaultContextMenusEnabled=false;c.Settings.IsPasswordAutosaveEnabled=false;c.Settings.IsGeneralAutofillEnabled=false;
  c.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);c.WebResourceRequested+=(_,e)=>{bool allowed=e.Request.Uri==Origin&&e.Request.Method=="GET";e.Response=env.CreateWebResourceResponse(new MemoryStream(Encoding.UTF8.GetBytes(allowed?Page:"Blocked")),allowed?200:403,allowed?"OK":"Blocked","Content-Type: text/html; charset=utf-8");};
  c.NavigationStarting+=(_,e)=>{if(e.Uri!=Origin)e.Cancel=true;};c.FrameNavigationStarting+=(_,e)=>e.Cancel=true;c.NewWindowRequested+=(_,e)=>e.Handled=true;c.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;c.DownloadStarting+=(_,e)=>e.Cancel=true;
  c.WebMessageReceived+=(_,e)=>{
   if(e.Source!=Origin)return;
   try{
    using var j=JsonDocument.Parse(e.WebMessageAsJson);string label=j.RootElement.GetProperty("label").GetString()??"";if(label.Length>80)return;
    var objects=new List<object>();foreach(var item in e.AdditionalObjects??Array.Empty<object>()){if(item is CoreWebView2File f)objects.Add(new{type="CoreWebView2File",path=f.Path});else objects.Add(new{type=item?.GetType().FullName,path=""});}
    results.Add(new{label,objects});File.WriteAllText(Path.Combine(data,"drop-probe-results.json"),JsonSerializer.Serialize(results,new JsonSerializerOptions{WriteIndented=true}));c.PostWebMessageAsJson(JsonSerializer.Serialize(new{label,objects}));
   }catch(Exception error){results.Add(new{error=error.GetType().Name,message=error.Message});File.WriteAllText(Path.Combine(data,"drop-probe-results.json"),JsonSerializer.Serialize(results));}
  };c.Navigate(Origin);
 }
 const string Page="""
<!doctype html><meta charset="utf-8"><title>MdDoc File capability probe</title><h1>DEBUG native File capability probe</h1><p>Use only synthetic test documents. No document contents are read.</p><input id="file" type="file" multiple><div id="drop" style="height:250px;border:3px dashed;padding:20px">Drop synthetic files here</div><pre id="result"></pre><script>
window.probe=(label,objects)=>{try{chrome.webview.postMessageWithAdditionalObjects({label},objects);return 'sent';}catch(e){return e.name+': '+e.message;}};
file.onchange=()=>probe('native-input',Array.from(file.files));
document.addEventListener('dragover',e=>e.preventDefault());document.addEventListener('drop',e=>{e.preventDefault();probe('drop',Array.from(e.dataTransfer.files));});
chrome.webview.addEventListener('message',e=>result.textContent+=JSON.stringify(e.data)+'\n');window.appReady=true;
</script>
""";
}
#endif
