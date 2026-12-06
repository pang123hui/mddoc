using System.Text.Json;
namespace MdDocPrototype;

// Shares SessionStore's lifetime and exclusive profile lock; no independent writer.
internal sealed partial class SessionStore
{
 internal bool HasPendingRecentDocuments => File.Exists(Child("recent.json.pending")) || Directory.Exists(Child("recent.json.pending"));
 internal IReadOnlyList<string> ReadRecentDocuments()
 {
  var bytes=Read("recent.json",RecentDocuments.MaxFileBytes);
  if(bytes==null)return Array.Empty<string>();
  using var json=JsonDocument.Parse(bytes,new JsonDocumentOptions{MaxDepth=4});
  var value=json.RootElement; Keys(value,"version","paths");
  if(value.GetProperty("version").GetInt32()!=1)throw new IOException("Unsupported recent documents version; file preserved.");
  var paths=value.GetProperty("paths");
  if(paths.ValueKind!=JsonValueKind.Array||paths.GetArrayLength()>RecentDocuments.Capacity)throw new IOException("Invalid recent document count.");
  var result=new List<string>();var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
  foreach(var item in paths.EnumerateArray())
  {
   if(item.ValueKind!=JsonValueKind.String)throw new IOException("Invalid recent document entry.");
   // Lexical only: loading the menu must never touch stored document locations.
   var path=RecentDocuments.NormalizePath(item.GetString()!);
   if(!seen.Add(path))throw new IOException("Duplicate recent document entry.");
   result.Add(path);
  }
  return result;
 }
 internal void SaveRecentDocuments(IReadOnlyList<string> paths)
 {
  if(paths.Count>RecentDocuments.Capacity)throw new IOException("Too many recent documents.");
  var normalized=paths.Select(RecentDocuments.NormalizePath).ToArray();
  if(normalized.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=normalized.Length)throw new IOException("Duplicate recent document entry.");
  _=ReadRecentDocuments(); // Preserve malformed, incompatible and oversized files.
  Write("recent.json",JsonSerializer.SerializeToUtf8Bytes(new{version=1,paths=normalized}),RecentDocuments.MaxFileBytes);
 }
}

internal sealed record RecentDocumentItem(string Id,string Name);
internal sealed class RecentDocuments
{
 internal const int Capacity=10, MaxPathChars=1024, MaxFileBytes=64*1024;
 readonly SessionStore store;
 List<(string Id,string Path)> entries;
 internal RecentDocuments(SessionStore store)
 {
  this.store=store;
  entries=store.ReadRecentDocuments().Select(path=>(Guid.NewGuid().ToString("N"),path)).ToList();
 }
 internal IReadOnlyList<RecentDocumentItem> Items => entries.Select(e=>new RecentDocumentItem(e.Id,Path.GetFileName(e.Path))).ToArray();
 internal bool HasPendingWrites => store.HasPendingRecentDocuments;
 // Host only: call after a successful native Open/SaveAs, never with renderer-provided paths.
 internal void RecordApprovedPath(string path)
 {
  path=ValidateForAccess(path);
  var prior=entries.FirstOrDefault(e=>string.Equals(e.Path,path,StringComparison.OrdinalIgnoreCase));
  var next=entries.Where(e=>!string.Equals(e.Path,path,StringComparison.OrdinalIgnoreCase)).ToList();
  next.Insert(0,(prior.Id??Guid.NewGuid().ToString("N"),path));
  if(next.Count>Capacity)next.RemoveRange(Capacity,next.Count-Capacity);
  store.SaveRecentDocuments(next.Select(e=>e.Path).ToArray());entries=next;
 }
 internal string Resolve(string id)
 {
  var entry=entries.FirstOrDefault(e=>string.Equals(e.Id,id,StringComparison.Ordinal));
  if(entry.Id==null)throw new IOException("Unknown recent document. Refresh the recent documents menu.");
  return ValidateForAccess(entry.Path);
 }
 internal void Clear(){store.SaveRecentDocuments(Array.Empty<string>());entries.Clear();}
 internal static string NormalizePath(string path)
 {
  if(string.IsNullOrEmpty(path)||path.Length>MaxPathChars||path.Length<4||!char.IsAsciiLetter(path[0])||path[1]!=':'||path[2]!='\\'||path[3..].Contains(':')||path.Contains('/')||path.Any(c=>c<32)||path.IndexOfAny(new[]{'"','<','>','|','?','*'})>=0)
   throw new IOException("Recent documents require an absolute local Markdown path.");
  foreach(var part in path[3..].Split('\\'))
  {
   var stem=part.Split('.')[0].ToUpperInvariant();
   if(part.Length==0||part is "." or ".."||part.EndsWith('.')||part.EndsWith(' ')||stem is "CON" or "PRN" or "AUX" or "NUL" or "CONIN$" or "CONOUT$"||System.Text.RegularExpressions.Regex.IsMatch(stem,@"^(COM|LPT)[0-9¹²³]$"))
    throw new IOException("Unsupported recent document path.");
  }
  if(!new[]{".md",".markdown",".mdown"}.Contains(Path.GetExtension(path).ToLowerInvariant()))throw new IOException("Recent documents must be Markdown files.");
  return Path.GetFullPath(path);
 }
 internal static string ValidateForAccess(string path)
 {
  path=NormalizePath(path);var root=path[..3];
  if(new DriveInfo(root).DriveType!=DriveType.Fixed)throw new IOException("Recent documents require a local fixed drive.");
  // Check ancestors first: never probe below a junction that could point at a network share.
  var current=root;
  foreach(var part in new[]{""}.Concat(path[3..].Split('\\')))
  {
   if(part.Length>0)current=Path.Combine(current,part);
   FileAttributes attributes;
   try{attributes=File.GetAttributes(current);}
   catch(FileNotFoundException){throw new IOException("Recent document is missing. Use Open to choose its new location.");}
   catch(DirectoryNotFoundException){throw new IOException("Recent document is missing. Use Open to choose its new location.");}
   if((attributes&FileAttributes.ReparsePoint)!=0)throw new IOException("Recent document links and junctions are not supported. Use Open to choose a local file.");
   if(current==path&&(attributes&FileAttributes.Directory)!=0)throw new IOException("Recent document is not a file.");
  }
  return path;
 }
}
