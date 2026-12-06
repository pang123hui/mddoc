using System.Diagnostics;
using System.Security.Cryptography;
namespace MdDocPrototype;
// Short-lived, one-use capability. Paths are supplied only by the native File bridge.
internal sealed class DropTickets
{
 readonly Func<long> now;
 readonly long lifetime;
 readonly Dictionary<string,(long Generation,long Created,string[] Paths)> entries=new(StringComparer.Ordinal);
 internal DropTickets(Func<long>? clock=null,long? lifetimeTicks=null){now=clock??Stopwatch.GetTimestamp;lifetime=lifetimeTicks??checked(Stopwatch.Frequency*60);}
 void Prune(){long time=now();foreach(var key in entries.Where(x=>time-x.Value.Created>=lifetime).Select(x=>x.Key).ToArray())entries.Remove(key);}
 internal string Register(long generation,IReadOnlyList<string> paths){Prune();if(paths.Count is <1 or >20)throw new IOException("Drop requires 1 to 20 Markdown files.");if(entries.Count>=20)throw new IOException("Too many pending file drops. Try again later.");foreach(var path in paths)if(string.IsNullOrEmpty(path)||path.Length>4096||path.Contains('\0'))throw new IOException("Drop has no usable native file capability.");var token=Convert.ToHexString(RandomNumberGenerator.GetBytes(24));entries.Add(token,(generation,now(),paths.ToArray()));return token;}
 internal string[] Consume(string token,long generation){Prune();if(!entries.Remove(token,out var item))throw new IOException("File drop expired or was already used. Drop the files again.");if(item.Generation!=generation)throw new IOException("File drop belongs to an old page.");return item.Paths;}
 internal void Clear()=>entries.Clear();
}
