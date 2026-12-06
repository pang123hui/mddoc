using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
namespace MdDocPrototype;
internal static class ImageFiles
{
 internal const int MaxInput=4*1024*1024;
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandle(SafeFileHandle handle,StringBuilder path,uint length,uint flags);
 internal static string LocalPath(string path,bool mayBeMissing=false)
 {
  if(path.Length==3&&char.IsAsciiLetter(path[0])&&path[1]==':'&&path[2]=='\\'){if(new DriveInfo(path).DriveType!=DriveType.Fixed||(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("Image root is not a local fixed drive.");return Path.GetFullPath(path);}
  if(string.IsNullOrEmpty(path)||path.Length>4096||path.Length<4||!char.IsAsciiLetter(path[0])||path[1]!=':'||path[2]!='\\'||path[3..].Contains(':')||path.Contains('/')||path.Any(c=>c<32)||path.IndexOfAny(new[]{'"','<','>','|','?','*'})>=0)throw new IOException("Only local fixed-drive image paths are supported.");
  var parts=path[3..].Split('\\');foreach(var part in parts){var stem=part.Split('.')[0].ToUpperInvariant();if(part.Length==0||part is "." or ".."||part.EndsWith('.')||part.EndsWith(' ')||stem is "CON" or "PRN" or "AUX" or "NUL" or "CONIN$" or "CONOUT$"||System.Text.RegularExpressions.Regex.IsMatch(stem,@"^(COM|LPT)[0-9¹²³]$"))throw new IOException("Invalid image path component.");}
  if(new DriveInfo(path[..3]).DriveType!=DriveType.Fixed)throw new IOException("Images require a local fixed drive.");
  var current=path[..3];foreach(var part in new[]{""}.Concat(parts)){if(part.Length>0)current=Path.Combine(current,part);try{var attr=File.GetAttributes(current);if((attr&FileAttributes.ReparsePoint)!=0)throw new IOException("Image links and junctions are blocked.");}catch(FileNotFoundException){if(!mayBeMissing)throw;}catch(DirectoryNotFoundException){if(!mayBeMissing)throw;}}
  return Path.GetFullPath(path);
 }
 internal static byte[] Read(string path)
 {
  path=LocalPath(path);if(!new[]{".png",".jpg",".jpeg"}.Contains(Path.GetExtension(path).ToLowerInvariant()))throw new IOException("Only PNG and JPEG images are supported.");
  using var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read);var final=new StringBuilder(32768);var length=GetFinalPathNameByHandle(stream.SafeFileHandle,final,(uint)final.Capacity,0);if(length==0||length>=final.Capacity)throw new IOException("Cannot verify image file handle.");var actual=final.ToString();if(actual.StartsWith(@"\\?\"))actual=actual[4..];if(!string.Equals(actual,path,StringComparison.OrdinalIgnoreCase))throw new IOException("Image target changed while opening.");LocalPath(path);
  if(stream.Length<1||stream.Length>MaxInput)throw new IOException("Image exceeds 4 MiB input limit.");var bytes=new byte[(int)stream.Length];stream.ReadExactly(bytes);if(stream.ReadByte()!=-1)throw new IOException("Image changed while reading.");return bytes;
 }
 internal static string Relative(string root,string raw)
 {
  if(raw.Length==0||raw.Length>8192||raw.Contains('?')||raw.Contains('#'))throw new IOException("Invalid image URL.");
  var parts=raw.Split('/').Select(part=>{if(System.Text.RegularExpressions.Regex.IsMatch(part,@"%(?![0-9a-fA-F]{2})"))throw new IOException("Malformed image URL encoding.");var decoded=Uri.UnescapeDataString(part);if(decoded.Length==0||decoded is "." or ".."||decoded.IndexOfAny(new[]{'/','\\',':','\0'})>=0||decoded.Any(c=>c<32))throw new IOException("Unsafe image URL segment.");return decoded;}).ToArray();
  root=LocalPath(root);var target=LocalPath(Path.Combine(new[]{root}.Concat(parts).ToArray()));if(!target.StartsWith(root.TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase))throw new IOException("Image outside document directory.");return target;
 }
}
