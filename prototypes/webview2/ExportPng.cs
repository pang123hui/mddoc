using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MdDocPrototype;

// The caller supplies a CSP-wrapped isolated page (same as PDF). This module never accepts a path.
// Invoke on the UI STA; the host owns the save dialog and atomic destination write.
internal static class ExportPng {
 internal const int Width=1100, MaxHeight=12000, MaxPixels=16000000;
 internal static async Task<byte[]> CaptureAsync(Form owner,CoreWebView2Environment env,string isolatedPage){
  if(isolatedPage.Length>1_900_000||System.Text.Encoding.UTF8.GetByteCount(isolatedPage)>1_900_000)throw new IOException("PNG export exceeds the prototype 1,900,000-byte UTF-8 page limit. Reduce document size or use HTML.");
  var expectedUri="data:text/html;charset=utf-8;base64,"+Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(isolatedPage));
  using var form=new Form{ClientSize=new Size(Width,800),ShowInTaskbar=false,StartPosition=FormStartPosition.Manual,Location=new Point(-30000,-30000),FormBorderStyle=FormBorderStyle.None};
  using var view=new WebView2{Dock=DockStyle.Fill};form.Controls.Add(view);form.Show(owner);
  await view.EnsureCoreWebView2Async(env);var c=view.CoreWebView2;
  c.Settings.IsScriptEnabled=false;c.Settings.IsWebMessageEnabled=false;c.Settings.AreDevToolsEnabled=false;c.Settings.AreDefaultContextMenusEnabled=false;c.Settings.AreBrowserAcceleratorKeysEnabled=false;c.Settings.IsPasswordAutosaveEnabled=false;c.Settings.IsGeneralAutofillEnabled=false;
  c.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
  c.WebResourceRequested+=(_,e)=>e.Response=env.CreateWebResourceResponse(new MemoryStream(),403,"Blocked","");
  c.NewWindowRequested+=(_,e)=>e.Handled=true;
  c.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
  c.DownloadStarting+=(_,e)=>e.Cancel=true;
  c.FrameNavigationStarting+=(_,e)=>e.Cancel=true;
  bool initial=true;ulong? navigationId=null;
  c.NavigationStarting+=(_,e)=>{if(!initial||e.Uri!=expectedUri)e.Cancel=true;else{initial=false;navigationId=e.NavigationId;}};
  var ready=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
  c.NavigationCompleted+=(_,e)=>{if(navigationId!=e.NavigationId)return;if(e.IsSuccess)ready.TrySetResult(true);else ready.TrySetException(new IOException("PNG export navigation failed: "+e.WebErrorStatus));};
  c.Navigate(expectedUri);
  if(!await ready.Task.WaitAsync(TimeSpan.FromSeconds(15)))throw new IOException("PNG export navigation failed.");
  // Host-only DOM/layout inspection does not enable JavaScript or a renderer bridge.
  await c.CallDevToolsProtocolMethodAsync("Emulation.setDeviceMetricsOverride",JsonSerializer.Serialize(new{width=Width,height=800,deviceScaleFactor=1,mobile=false}));
  await Task.Delay(300);
  async Task<int> Measure(){
   using var metrics=JsonDocument.Parse(await c.CallDevToolsProtocolMethodAsync("Page.getLayoutMetrics","{}").WaitAsync(TimeSpan.FromSeconds(10)));
   var size=metrics.RootElement.GetProperty("cssContentSize");
   double measuredHeight=size.GetProperty("height").GetDouble(), measuredWidth=size.GetProperty("width").GetDouble();
   if(!double.IsFinite(measuredHeight)||measuredHeight>MaxHeight||measuredWidth>Width)throw new IOException("PNG content exceeds the bounded capture area. Use PDF instead.");
   int height=checked((int)Math.Ceiling(measuredHeight));
   if(height<1||height>MaxHeight||(long)height*Width>MaxPixels)throw new IOException("PNG exceeds 1100 x 12000 / 16 million pixel limit. Use PDF instead.");
   return height;
  }
  int height=Math.Max(1,await Measure());
  form.ClientSize=new Size(Width,height);
  await c.CallDevToolsProtocolMethodAsync("Emulation.setDeviceMetricsOverride",JsonSerializer.Serialize(new{width=Width,height,deviceScaleFactor=1,mobile=false}));
  await Task.Delay(300);
  if(await Measure()>height)throw new IOException("PNG layout changed during capture. Retry export.");
  using var output=new MemoryStream();
  await c.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,output).WaitAsync(TimeSpan.FromSeconds(20));
  var bytes=output.ToArray();
  if(bytes.Length<24||bytes.Length>64*1024*1024)throw new IOException("Invalid PNG capture.");
  int actualWidth=System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(bytes.AsSpan(16,4));
  int actualHeight=System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(bytes.AsSpan(20,4));
  if(actualWidth!=Width||actualHeight!=height)throw new IOException("PNG dimensions differ from the bounded layout.");
  return bytes;
 }
}
