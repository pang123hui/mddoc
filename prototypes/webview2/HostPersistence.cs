using System.Text;
using System.Text.Json;
namespace MdDocPrototype;
sealed partial class Host
{
 SessionStore? store;
 bool recoveryWritesAllowed, persistenceWarningShown;
 readonly List<string> startupWarnings=new();
 readonly System.Windows.Forms.Timer recoveryTimer=new(){Interval=750};
 void OpenPersistence()
 {
  store=SessionStore.Open(data);OpenRecentDocuments();
  try { var p=store.ReadPreferences(); prefs=new(){{"theme",p.Theme},{"fontSize",p.FontSize},{"pageWidth",p.PageWidth}}; }
  catch(Exception e){startupWarnings.Add("未能加载偏好设置，已有文件已保留。"+UserMessages.Error(e));}
  recoveryTimer.Tick+=(_,_)=>{recoveryTimer.Stop();FlushRecovery();};
  FormClosed+=(_,_)=>{recoveryTimer.Dispose();store.Dispose();};
 }
 void InitializePersistence()
 {
  foreach(var warning in startupWarnings)MessageBox.Show(this,warning,"原型数据保存提示",MessageBoxButtons.OK,MessageBoxIcon.Warning);
  try
  {
   if(store!.HasPendingWrites){MessageBox.Show(this,"检测到上次中断的数据文件，已保留原文件。在检查前暂停写入恢复草稿，请手动保存文档。","原型草稿恢复提示");return;}
   var snapshot=store.ReadRecovery();
   if(snapshot is {Documents.Count:>0})
   {
    var choice=MessageBox.Show(this,$"是否将 {snapshot.Documents.Count} 份未保存草稿恢复为新的未命名文档？不会打开或覆盖原文件。\n\n是：恢复草稿。否：丢弃这些已存储草稿。取消：保留草稿，并在本次使用期间暂停写入恢复草稿。","恢复原型草稿",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question);
    if(choice==DialogResult.Cancel)return;
    if(choice==DialogResult.No)store.ClearRecoveryAfterResolution();
    else
    {
     bool blank=docs.Count==1&&active.Path==null&&!active.Dirty&&active.Text.Length==0;
     if(docs.Count-(blank?1:0)+snapshot.Documents.Count>20 || docs.Values.Sum(d=>(long)Encoding.UTF8.GetByteCount(d.Text))+snapshot.Documents.Sum(d=>(long)Encoding.UTF8.GetByteCount(d.Text))>SessionStore.MaxSessionBytes)throw new IOException("Recovery plus startup documents exceeds the session limit. Stored drafts were preserved.");
     if(blank)docs.Clear();
     var restored=new List<Doc>();
     foreach(var draft in snapshot.Documents){var doc=new Doc{Text=draft.Text,Original="",Eol=draft.Eol,Bom=draft.Bom,ForceDirty=true};docs.Add(doc.Id,doc);restored.Add(doc);}
     active=restored[snapshot.Active];
    }
   }
   recoveryWritesAllowed=true;
  }
  catch(Exception e){MessageBox.Show(this,"已保留原有恢复草稿。本次使用期间暂停写入恢复草稿，请手动保存文档。\n\n"+UserMessages.Error(e),"原型草稿恢复提示",MessageBoxButtons.OK,MessageBoxIcon.Warning);}
 }
 void QueueRecovery(){if(!recoveryWritesAllowed)return;recoveryTimer.Stop();recoveryTimer.Start();}
 void FlushRecovery(bool resolved=false)
 {
  recoveryTimer.Stop();
  if(!recoveryWritesAllowed)return;
  try
  {
   var dirty=resolved?new List<Doc>():docs.Values.Where(d=>d.Dirty).ToList();
   if(dirty.Count==0)store!.ClearRecoveryAfterResolution();
   else store!.SaveRecovery(new RecoverySnapshot(dirty.Select(d=>new RecoveryDraft(d.Text,d.Eol,d.Bom)).ToArray(),Math.Max(0,dirty.IndexOf(active))));
  }
  catch(Exception e)
  {
   recoveryWritesAllowed=false;
   if(!persistenceWarningShown){persistenceWarningShown=true;MessageBox.Show(this,"无法保存恢复草稿，已有文件已保留。请手动保存文档，本次使用期间已停用草稿恢复写入。\n\n"+UserMessages.Error(e),"原型草稿恢复提示",MessageBoxButtons.OK,MessageBoxIcon.Warning);}
  }
 }
 object ApplyPreferences(JsonElement changes)
 {
  if(changes.ValueKind!=JsonValueKind.Object)throw new IOException("Invalid preferences.");
  var next=new Dictionary<string,object>(prefs);
  foreach(var prop in changes.EnumerateObject())switch(prop.Name)
  {
   case "theme": if(prop.Value.GetString() is not ("light" or "dark"))throw new IOException("Invalid theme.");next[prop.Name]=prop.Value.GetString()!;break;
   case "pageWidth":if(prop.Value.GetString() is not ("wide" or "reading"))throw new IOException("Invalid width.");next[prop.Name]=prop.Value.GetString()!;break;
   case "fontSize":int size=prop.Value.GetInt32();if(size<14||size>26)throw new IOException("Invalid font size.");next[prop.Name]=size;break;
   default:throw new IOException("Unsupported preference.");
  }
  store!.SavePreferences(new SessionPreferences((string)next["theme"],(int)next["fontSize"],(string)next["pageWidth"]));
  prefs=next;return prefs;
 }
}