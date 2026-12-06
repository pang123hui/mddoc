using System.Text.Json;
using Microsoft.Web.WebView2.Core;
namespace MdDocPrototype;
sealed partial class Host
{
 readonly DropTickets dropTickets=new(), imageDropTickets=new();
 readonly Dictionary<string,(Doc Doc,long Path,long Page,DateTime Created)> imageDropContexts=new();
 long navigationGeneration,dropGeneration;
 void InvalidateDrops(){dropGeneration++;dropTickets.Clear();imageDropTickets.Clear();imageDropContexts.Clear();}
 void DropError(string error){if(!IsDisposed&&web.CoreWebView2?.Source==Origin)web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{dropError=error}));}
 bool CaptureDrop(string payload,CoreWebView2WebMessageReceivedEventArgs e,long generation)
 {
  using var json=JsonDocument.Parse(payload);var r=json.RootElement;
  bool marker=r.ValueKind==JsonValueKind.Object&&r.TryGetProperty("kind",out var kind)&&kind.ValueKind==JsonValueKind.String&&kind.GetString()=="markdown-drop";
  if(!marker){return e.AdditionalObjects is {Count:>0};}
  string[] paths;bool imageBatch=false;var imageDoc=active;var imagePathGeneration=active.PathGeneration;var imagePageGeneration=navigationGeneration;
  try{
   if(r.EnumerateObject().Count()!=1||e.AdditionalObjects==null||e.AdditionalObjects.Count is <1 or >20)throw new IOException("Drop requires 1 to 20 native Markdown files.");
   paths=e.AdditionalObjects.Select(item=>item is CoreWebView2File file?file.Path:throw new IOException("Drop has no native file capability.")).ToArray();
   if(paths.Any(path=>string.IsNullOrEmpty(path)||path.Length>4096||path.Contains('\0')))throw new IOException("Drop has no usable native file capability.");
   imageBatch=paths.All(path=>new[]{".png",".jpg",".jpeg"}.Contains(Path.GetExtension(path).ToLowerInvariant()));
   if(!imageBatch&&paths.Any(path=>!new[]{".md",".markdown",".mdown"}.Contains(Path.GetExtension(path).ToLowerInvariant())))throw new IOException("Drop only Markdown files or only PNG/JPEG images. Mixed Markdown/image drops are rejected.");
   if(imageBatch&&imageDoc.Path==null)throw new IOException("Save the document before dropping images.");
  }catch(Exception error){var message=UserMessages.Error(error);BeginInvoke(new Action(()=>{if(generation==dropGeneration)DropError(message);}));return true;}
  // Never retain COM event objects across a queued UI turn.
  BeginInvoke(new Action(()=>{
   if(IsDisposed||generation!=dropGeneration||web.CoreWebView2?.Source!=Origin)return;
   try{
    if(imageBatch){
     if(active!=imageDoc||imageDoc.PathGeneration!=imagePathGeneration||navigationGeneration!=imagePageGeneration)throw new IOException("Document changed before image drop registration.");
     foreach(var expired in imageDropContexts.Where(x=>DateTime.UtcNow-x.Value.Created>TimeSpan.FromSeconds(60)).Select(x=>x.Key).ToArray())imageDropContexts.Remove(expired);
     if(imageDropContexts.Count>=20)throw new IOException("Too many pending image drops.");var token=imageDropTickets.Register(generation,paths);imageDropContexts.Add(token,(imageDoc,imagePathGeneration,imagePageGeneration,DateTime.UtcNow));web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{imageDrop=token}));
    }else{var token=dropTickets.Register(generation,paths);web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{documentDrop=token}));}
   }
   catch(Exception error){DropError(UserMessages.Error(error));}
  }));return true;
 }
 async Task<object> ImportDroppedImages(JsonElement args)
 {
  if(args.GetArrayLength()!=2)throw new IOException("Invalid image drop request.");var token=Str(args,0,48);var paths=imageDropTickets.Consume(token,dropGeneration);if(!imageDropContexts.Remove(token,out var context))throw new IOException("Image drop expired.");var doc=Get(args,1);
  if(doc!=context.Doc||doc!=active||doc.Path==null||doc.PathGeneration!=context.Path||navigationGeneration!=context.Page)throw new IOException("Image drop document changed.");
  return await ImportImageBatch(doc,context.Path,context.Page,paths.Select(path=>(Path.GetFileName(path),(Func<byte[]>)(()=>ImageFiles.Read(path)))).ToArray());
 }
 object OpenDropped(string token)
 {
  recentWarning=null;var paths=dropTickets.Consume(token,dropGeneration);var errors=new List<string>();Doc? opened=null;
  foreach(var nativePath in paths){
   try{var path=RecentDocuments.ValidateForAccess(nativePath);opened=OpenPath(path);RecordApprovedRecent(path);if(recentWarning!=null)errors.Add(recentWarning);}
   catch(Exception error){errors.Add(Path.GetFileName(nativePath)+": "+UserMessages.Error(error));}
  }
  return new{document=opened==null?null:Safe(opened),errors};
 }
}
