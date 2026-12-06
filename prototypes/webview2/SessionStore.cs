using System.Text;
using System.Text.Json;
namespace MdDocPrototype;
internal sealed record RecoveryDraft(string Text, string Eol = "LF", bool Bom = false);
internal sealed record RecoverySnapshot(IReadOnlyList<RecoveryDraft> Documents, int Active = 0);
internal sealed record SessionPreferences(string Theme = "light", int FontSize = 18, string PageWidth = "wide");
// Host-only persistence. Never stores original paths or deletes malformed snapshots.
internal sealed partial class SessionStore : IDisposable
{
 internal const int MaxDocumentBytes=12*1024*1024, MaxSessionBytes=24*1024*1024, MaxDocuments=20;
 const int MaxFile=MaxSessionBytes*6+8192;
 readonly string root; readonly FileStream profileLock; bool disposed;
 static readonly UTF8Encoding Utf8=new(false,true);
 static readonly JsonSerializerOptions Options=new(){PropertyNamingPolicy=JsonNamingPolicy.CamelCase};
 public static SessionStore Open(string directory)=>new(directory);
 SessionStore(string directory) {
  root=Path.GetFullPath(directory); CheckPath(root); Directory.CreateDirectory(root); CheckPath(root);
  // Retain lock file after releasing it: unlinking introduces split-lock races.
  profileLock=new FileStream(Child("session.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);
 }
 // Hosts must surface this warning at startup; pending bytes are retained, never auto-promoted.
 public bool HasPendingWrites => File.Exists(Child("recovery.json.pending")) || Directory.Exists(Child("recovery.json.pending")) || File.Exists(Child("preferences.json.pending")) || Directory.Exists(Child("preferences.json.pending"));
 public RecoverySnapshot? ReadRecovery() {
  var bytes=Read("recovery.json",MaxFile); if(bytes==null)return null;
  using var json=JsonDocument.Parse(bytes,new JsonDocumentOptions{MaxDepth=8}); var value=json.RootElement;
  Keys(value,"version","documents","active");
  if(value.GetProperty("version").GetInt32()!=1)throw new IOException("Unsupported recovery version; file preserved.");
  var docs=value.GetProperty("documents");
  if(docs.ValueKind!=JsonValueKind.Array||docs.GetArrayLength()>MaxDocuments)throw new IOException("Invalid recovery count.");
  var drafts=new List<RecoveryDraft>();
  foreach(var d in docs.EnumerateArray()) { Keys(d,"text","eol","bom"); drafts.Add(new(d.GetProperty("text").GetString()!,d.GetProperty("eol").GetString()!,d.GetProperty("bom").GetBoolean())); }
  var result=new RecoverySnapshot(drafts,value.GetProperty("active").GetInt32()); Validate(result); return result;
 }
 public SessionPreferences ReadPreferences() {
  var bytes=Read("preferences.json",4096); if(bytes==null)return new();
  using var json=JsonDocument.Parse(bytes,new JsonDocumentOptions{MaxDepth=4}); var value=json.RootElement;
  Keys(value,"version","theme","fontSize","pageWidth");
  if(value.GetProperty("version").GetInt32()!=1)throw new IOException("Unsupported preferences version; file preserved.");
  var result=new SessionPreferences(value.GetProperty("theme").GetString()!,value.GetProperty("fontSize").GetInt32(),value.GetProperty("pageWidth").GetString()!); Validate(result); return result;
 }
 public void SaveRecovery(RecoverySnapshot snapshot) {
  Validate(snapshot); if(snapshot.Documents.Count==0)throw new IOException("Clear recovery explicitly only after all drafts are saved or discarded.");
  _=ReadRecovery(); // Never overwrite a corrupt/incompatible file, even if caller skipped reading.
  Write("recovery.json",JsonSerializer.SerializeToUtf8Bytes(new{version=1,documents=snapshot.Documents,active=snapshot.Active},Options),MaxFile);
 }
 public void SavePreferences(SessionPreferences preferences) {
  Validate(preferences); _=ReadPreferences();
  Write("preferences.json",JsonSerializer.SerializeToUtf8Bytes(new{version=1,theme=preferences.Theme,fontSize=preferences.FontSize,pageWidth=preferences.PageWidth}),4096);
 }
 // Caller must have confirmed every draft saved/discarded; never invoke on a failed read.
 public void ClearRecoveryAfterResolution() {
  _=ReadRecovery(); Write("recovery.json","{\"version\":1,\"documents\":[],\"active\":0}"u8.ToArray(),MaxFile);
 }
 static void Validate(RecoverySnapshot s) {
  if(s.Documents==null||s.Documents.Count>MaxDocuments||s.Active<0||s.Active>=Math.Max(1,s.Documents.Count))throw new IOException("Invalid recovery snapshot.");
  long bytes=0;
  foreach(var d in s.Documents) {
   if(d==null||d.Text==null||d.Eol is not("LF" or "CRLF"))throw new IOException("Invalid recovery draft.");
   int size=Utf8.GetByteCount(d.Text); bytes+=size;
   if(size>MaxDocumentBytes||bytes>MaxSessionBytes)throw new IOException("Recovery size limit exceeded.");
  }
 }
 static void Validate(SessionPreferences p) {
  if(p.Theme is not("light" or "dark")||p.PageWidth is not("wide" or "reading")||p.FontSize<14||p.FontSize>26)throw new IOException("Invalid preferences.");
 }
 static void Keys(JsonElement value,params string[] allowed) {
  if(value.ValueKind!=JsonValueKind.Object)throw new IOException("Invalid persistence object.");
  var found=new HashSet<string>(StringComparer.Ordinal);
  foreach(var p in value.EnumerateObject())if(!allowed.Contains(p.Name)||!found.Add(p.Name))throw new IOException("Unknown/duplicate persistence field.");
  if(found.Count!=allowed.Length)throw new IOException("Missing persistence field.");
 }
 byte[]? Read(string name,int limit) {
  var path=Child(name); if(!File.Exists(path)&&!Directory.Exists(path))return null;
  using var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read);
  if(stream.Length>limit)throw new IOException("Persistence file too large; preserved.");
  var bytes=new byte[checked((int)stream.Length)]; stream.ReadExactly(bytes); return bytes;
 }
 void Write(string name,byte[] bytes,int limit) {
  if(bytes.Length>limit)throw new IOException("Persistence file too large.");
  var destination=Child(name); var temporary=Child(name+".pending");
  // Fixed temp filename bounds crash leftovers. Retain any old pending file and fail closed.
  using(var stream=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(bytes);stream.Flush(true);}
  Child(name);Child(name+".pending");
  if(File.Exists(destination))File.Replace(temporary,destination,null);else File.Move(temporary,destination);
  // Failures are propagated. Never claim success or silently delete a potentially useful pending file.
 }
 string Child(string name) { ObjectDisposedException.ThrowIf(disposed,this); var path=Path.Combine(root,name);CheckPath(path);return path; }
 internal static void CheckPath(string path) {
  if(path.Length<3||!char.IsAsciiLetter(path[0])||path[1]!=':'||path[2]!='\\'||path[3..].Contains(':')||path.Contains('/')||new DriveInfo(path[..3]).DriveType!=DriveType.Fixed)throw new IOException("Persistence requires a local fixed-drive path.");
  for(string? current=Path.GetFullPath(path);current!=null;current=Path.GetDirectoryName(current)) {
   try { if((File.GetAttributes(current)&FileAttributes.ReparsePoint)!=0)throw new IOException("Persistence reparse points are not supported."); }
   catch(FileNotFoundException){} catch(DirectoryNotFoundException){}
  }
 }
 public void Dispose(){if(disposed)return;disposed=true;profileLock.Dispose();}
}
