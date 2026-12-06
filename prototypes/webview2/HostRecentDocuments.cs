using System.Text.Json;
namespace MdDocPrototype;
sealed partial class Host
{
 RecentDocuments? recentDocuments;
 string? recentWarning;
 object[] RecentItems()=>recentDocuments?.Items.Select(x=>(object)new{id=x.Id,name=x.Name}).ToArray()??Array.Empty<object>();
 void OpenRecentDocuments()
 {
  try{recentDocuments=new RecentDocuments(store!);if(recentDocuments.HasPendingWrites)startupWarnings.Add("已保留上次中断的最近文档数据。在检查前，最近文档列表可能无法更新。");}
  catch(Exception e){recentDocuments=null;startupWarnings.Add("已停用最近文档列表，已有数据已保留。"+UserMessages.Error(e));}
 }
 void RecordApprovedRecent(string path)
 {
  recentWarning=null;
  if(recentDocuments==null)return;
  try{recentDocuments.RecordApprovedPath(path);}
  catch(Exception e){recentWarning="文档操作已成功，但最近文档列表未能更新。"+UserMessages.Error(e);}
 }
 string ResolveRecent(JsonElement value)
 {
  if(value.ValueKind!=JsonValueKind.String||value.GetString() is not string id||id.Length!=32||recentDocuments==null)throw new IOException("Invalid recent document ID.");
  return recentDocuments.Resolve(id);
 }
}
