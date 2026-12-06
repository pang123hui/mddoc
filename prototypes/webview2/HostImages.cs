using System.Text.Json;
using Microsoft.Web.WebView2.Core;
namespace MdDocPrototype;
sealed partial class Host
{
 readonly SemaphoreSlim imageDecodeGate=new(1,1);
 readonly CancellationTokenSource imageLifetime=new();
 int imageRequests;
 bool ImageResource(CoreWebView2WebResourceRequestedEventArgs e)
 {
  var raw=e.Request.Uri;if(!raw.StartsWith("mddoc://doc/",StringComparison.Ordinal))return false;
  try{
   if(e.Request.Method!="GET"||imageRequests>=64)throw new IOException("Image request queue is full or method blocked.");var parts=raw[12..].Split('/',3);if(parts.Length!=3||!docs.TryGetValue(parts[0],out var doc)||doc.Path==null||!long.TryParse(parts[1],out var generation)||generation!=doc.PathGeneration)throw new IOException("Image document permission expired.");
   var root=Path.GetDirectoryName(doc.Path)!;var relative=parts[2];var deferral=e.GetDeferral();imageRequests++;_ = CompleteImage(e,deferral,doc,generation,root,relative);
  }catch{BlockImage(e);}return true;
 }
 void BlockImage(CoreWebView2WebResourceRequestedEventArgs e){e.Response=env!.CreateWebResourceResponse(new MemoryStream(),403,"Image blocked","Content-Type: text/plain\r\nAccess-Control-Allow-Origin: mddoc://app\r\nCache-Control: no-store");}
 async Task CompleteImage(CoreWebView2WebResourceRequestedEventArgs e,CoreWebView2Deferral deferral,Doc doc,long generation,string root,string relative)
 {
  bool acquired=false;
  bool Current()=>!IsDisposed&&!imageLifetime.IsCancellationRequested&&docs.TryGetValue(doc.Id,out var current)&&ReferenceEquals(current,doc)&&doc.PathGeneration==generation;
  try{
   acquired=await imageDecodeGate.WaitAsync(TimeSpan.FromSeconds(30),imageLifetime.Token);if(!acquired||!Current())throw new IOException("Image request expired.");
   var png=await Task.Run(()=>{imageLifetime.Token.ThrowIfCancellationRequested();var bytes=ImageFiles.Read(ImageFiles.Relative(root,relative));imageLifetime.Token.ThrowIfCancellationRequested();return ImageCodec.Decode(bytes).Png;},imageLifetime.Token);
   if(!Current())throw new IOException("Image document permission expired.");
   e.Response=env!.CreateWebResourceResponse(new MemoryStream(png,false),200,"OK","Content-Type: image/png\r\nAccess-Control-Allow-Origin: mddoc://app\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store");
  }catch{if(!IsDisposed)try{BlockImage(e);}catch{}}
  finally{if(acquired)imageDecodeGate.Release();imageRequests--;try{deferral.Complete();}catch{}try{deferral.Dispose();}catch{}}
 }
 bool ConfirmImageRelocation(Doc doc,string path)
 {
  if(doc.Path==null||string.Equals(Path.GetDirectoryName(doc.Path),Path.GetDirectoryName(path),StringComparison.OrdinalIgnoreCase))return true;
  return MessageBox.Show(this,"另存为将把文档保存到其他目录，相对路径图片和附件可能无法显示。本原型不会复制附件。仍要将 Markdown 保存到该目录吗？","另存为：不会复制附件",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
 }
 async Task<object> ChooseImages(JsonElement args)
 {
  if(args.GetArrayLength()!=1)throw new IOException("Invalid image selection request.");var doc=Get(args,0);if(doc!=active||doc.Path==null)throw new IOException("Save the active document before inserting images.");var generation=doc.PathGeneration;var pageGeneration=navigationGeneration;
  using var picker=new OpenFileDialog{AutoUpgradeEnabled=false,Title="插入静态 PNG / JPEG 图片（最大 4 MiB、4096 像素）",Filter="静态 PNG / JPEG 图片|*.png;*.jpg;*.jpeg",Multiselect=true,CheckFileExists=true};if(picker.ShowDialog(this)!=DialogResult.OK)return new{images=Array.Empty<object>(),errors=Array.Empty<string>()};
  if(IsDisposed||imageLifetime.IsCancellationRequested||pageGeneration!=navigationGeneration||doc!=active||!docs.ContainsKey(doc.Id)||doc.PathGeneration!=generation)throw new IOException("Document changed while choosing images. Retry.");
  if(picker.FileNames.Length>20)throw new IOException("Choose at most 20 images.");
  return await ImportImageBatch(doc,generation,pageGeneration,picker.FileNames.Select(path=>(Path.GetFileName(path),(Func<byte[]>)(()=>ImageFiles.Read(path)))).ToArray());
 }
 async Task<object> ImportImages(JsonElement args)
 {
  if(args.GetArrayLength()!=2||args[0].ValueKind!=JsonValueKind.Array||args[0].GetArrayLength() is <1 or >20)throw new IOException("Import 1 to 20 PNG/JPEG images.");var doc=Get(args,1);if(doc!=active||doc.Path==null)throw new IOException("Save the active document before inserting images.");
  var list=new List<(string,Func<byte[]>)>();long total=0;
  foreach(var item in args[0].EnumerateArray()){
   if(item.ValueKind!=JsonValueKind.Object||item.EnumerateObject().Count()!=2||!item.TryGetProperty("name",out var name)||name.ValueKind!=JsonValueKind.String||name.GetString()!.Length>100||!item.TryGetProperty("base64",out var encoded)||encoded.ValueKind!=JsonValueKind.String)throw new IOException("Invalid image payload.");
   var value=encoded.GetString()!;if(value.Length==0||value.Length>4*((ImageCodec.MaxInput+2)/3)||value.Length%4!=0||!System.Text.RegularExpressions.Regex.IsMatch(value,@"^[A-Za-z0-9+/]*={0,2}$"))throw new IOException("Invalid or oversized image base64.");
   total+=value.Length/4*3-(value.EndsWith("==")?2:value.EndsWith('=')?1:0);if(total>16*1024*1024)throw new IOException("Image batch exceeds 16 MiB.");
   // Decode on the bounded worker, never interpret payload names as paths.
   list.Add((name.GetString()!,()=>Convert.FromBase64String(value)));
  }
  return await ImportImageBatch(doc,doc.PathGeneration,navigationGeneration,list);
 }
 async Task<object> ImportImageBatch(Doc doc,long generation,long pageGeneration,IEnumerable<(string Name,Func<byte[]> Read)> items)
 {
  var results=new List<object>();var errors=new List<string>();long input=0,pixels=0,output=0;
  foreach(var item in items){
   if(IsDisposed||imageLifetime.IsCancellationRequested||pageGeneration!=navigationGeneration||doc!=active||!docs.ContainsKey(doc.Id)||doc.PathGeneration!=generation){errors.Add("已取消图片导入：文档或页面已改变。");break;}
   if(input>=16*1024*1024||pixels>=32_000_000||output>=16*1024*1024){errors.Add("已跳过剩余图片：本批次已达到容量上限。");break;}
   try{
    await imageDecodeGate.WaitAsync(imageLifetime.Token);DecodedImage decoded;
    try{decoded=await Task.Run(()=>{var bytes=item.Read();input+=bytes.Length;if(input>16*1024*1024)throw new IOException("Image batch input exceeds 16 MiB.");var info=ImageCodec.Inspect(bytes);pixels+=(long)info.Width*info.Height;if(pixels>32_000_000)throw new IOException("Image batch exceeds 32 MP decode budget.");return ImageCodec.Decode(bytes);},imageLifetime.Token);}finally{imageDecodeGate.Release();}
    output+=decoded.Png.Length;if(output>16*1024*1024)throw new IOException("Image batch exceeds output budget.");results.Add(ArchiveImage(doc,generation,pageGeneration,decoded.Png,item.Name));
   }catch(Exception error){errors.Add(item.Name+": "+UserMessages.Error(error));}
  }return new{images=results,errors};
 }
 object ArchiveImage(Doc doc,long generation,long pageGeneration,byte[] png,string name)
 {
  if(IsDisposed||imageLifetime.IsCancellationRequested||pageGeneration!=navigationGeneration||doc!=active||!docs.ContainsKey(doc.Id)||doc.Path==null||doc.PathGeneration!=generation)throw new IOException("Image document permission expired.");
  var root=ImageFiles.LocalPath(Path.GetDirectoryName(doc.Path)!);var folder=ImageFiles.LocalPath(Path.Combine(root,Path.GetFileNameWithoutExtension(doc.Path)+".assets"),true);Directory.CreateDirectory(folder);ImageFiles.LocalPath(folder);
  var filename=Guid.NewGuid().ToString("N")+".png";var target=Path.Combine(folder,filename);var temp=target+".pending";
  try{using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){file.Write(png);file.Flush(true);}ImageFiles.LocalPath(folder);if(IsDisposed||imageLifetime.IsCancellationRequested||pageGeneration!=navigationGeneration||doc!=active||doc.PathGeneration!=generation||!docs.ContainsKey(doc.Id))throw new IOException("Document changed during image archive.");File.Move(temp,target,false);}
  finally{if(File.Exists(temp))File.Delete(temp);}
  var relative=Path.GetRelativePath(root,target).Split(Path.DirectorySeparatorChar).Select(Uri.EscapeDataString);var alt=new string(name.Where(c=>c!='['&&c!=']'&&c!='\\'&&c>=32).Take(100).ToArray());return new{markdown="!["+alt+"]("+string.Join('/',relative)+")"};
 }
}
