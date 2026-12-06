using MdDocPrototype;
using System.Text;
using System.Text.Json;
int passed=0;
var root=Path.GetFullPath(args[0]); Directory.CreateDirectory(root);
void Test(string name,Action action){action();passed++;Console.WriteLine("PASS "+name);}
void Check(bool condition){if(!condition)throw new Exception("Assertion failed");}
void Reject(Action action){try{action();}catch(Exception ex) when(ex is IOException or JsonException or InvalidOperationException or ArgumentException or UnauthorizedAccessException){return;}throw new Exception("Expected rejection");}
string Dir(string name)=>Path.Combine(root,name);
RecoverySnapshot Snapshot(string text="hello")=>new(new[]{new RecoveryDraft(text,"CRLF",true)});
Test("roundtrip multiple drafts, unicode, empty, active, BOM/EOL",()=>{
 using var s=SessionStore.Open(Dir("roundtrip")); Check(s.ReadRecovery()==null); Check(s.ReadPreferences()==new SessionPreferences());
 var snapshot=new RecoverySnapshot(new[]{new RecoveryDraft("中文\r\n# text","CRLF",true),new RecoveryDraft("")},1);
 s.SaveRecovery(snapshot);var read=s.ReadRecovery()!;Check(read.Active==1&&read.Documents.SequenceEqual(snapshot.Documents));
 s.SaveRecovery(Snapshot("updated"));Check(s.ReadRecovery()!.Documents[0].Text=="updated");
 s.SavePreferences(new("dark",26,"reading"));Check(s.ReadPreferences()==new SessionPreferences("dark",26,"reading"));
 Reject(()=>s.SaveRecovery(new(Array.Empty<RecoveryDraft>())));s.ClearRecoveryAfterResolution();Check(s.ReadRecovery()!.Documents.Count==0);
});
Test("exclusive same-profile lock and release",()=>{
 var path=Dir("locking");using(var first=SessionStore.Open(path)){Reject(()=>{using var second=SessionStore.Open(path);});}
 using var reopened=SessionStore.Open(path);Check(reopened.ReadRecovery()==null);
});
string[] invalid={"{", "[]", "{\"version\":2,\"documents\":[],\"active\":0}","{\"version\":1,\"version\":1,\"documents\":[],\"active\":0}","{\"version\":1,\"documents\":[],\"active\":-1}","{\"version\":1,\"documents\":[],\"active\":0,\"path\":\"C:\\\\private.md\"}","{\"version\":1,\"documents\":[{\"text\":null,\"eol\":\"LF\",\"bom\":false}],\"active\":0}","{\"version\":1,\"documents\":[{\"text\":42,\"eol\":\"LF\",\"bom\":false}],\"active\":0}","{\"version\":1,\"documents\":[{\"text\":\"a\",\"eol\":\"bad\",\"bom\":false}],\"active\":0}"};
for(int i=0;i<invalid.Length;i++){int n=i;Test("malformed recovery preserved "+n,()=>{
 var dir=Dir("invalid-"+n);using var s=SessionStore.Open(dir);var file=Path.Combine(dir,"recovery.json");File.WriteAllText(file,invalid[n]);var before=File.ReadAllBytes(file);
 Reject(()=>s.ReadRecovery());Reject(()=>s.SaveRecovery(Snapshot()));Reject(()=>s.ClearRecoveryAfterResolution());Check(before.SequenceEqual(File.ReadAllBytes(file)));
});}
Test("malformed preferences preserved and recovery independent",()=>{
 var dir=Dir("bad-prefs");using var s=SessionStore.Open(dir);var file=Path.Combine(dir,"preferences.json");File.WriteAllText(file,"{\"version\":1,\"theme\":\"other\",\"fontSize\":18,\"pageWidth\":\"wide\"}");var before=File.ReadAllText(file);
 Reject(()=>s.ReadPreferences());Reject(()=>s.SavePreferences(new()));Check(File.ReadAllText(file)==before);s.SaveRecovery(Snapshot());
});
Test("bounds reject count, bytes, total, invalid UTF16 and preferences",()=>{
 using var s=SessionStore.Open(Dir("limits"));Reject(()=>s.SaveRecovery(new(Enumerable.Repeat(new RecoveryDraft("x"),21).ToArray())));
 Reject(()=>s.SaveRecovery(Snapshot(new string('中',SessionStore.MaxDocumentBytes/3+1))));
 Reject(()=>s.SaveRecovery(new(Enumerable.Repeat(new RecoveryDraft(new string('x',9*1024*1024)),3).ToArray())));
 Reject(()=>s.SaveRecovery(Snapshot("\ud800")));Reject(()=>s.SavePreferences(new("dark",27)));Check(s.ReadRecovery()==null);
});
Test("on-disk size bounded before JSON allocation",()=>{
 var dir=Dir("file-limit");using var s=SessionStore.Open(dir);var file=Path.Combine(dir,"preferences.json");File.WriteAllText(file,new string(' ',4097));Reject(()=>s.ReadPreferences());Check(new FileInfo(file).Length==4097);
});
Test("pending crash file preserved, write fails and old snapshot intact",()=>{
 var dir=Dir("pending");using var s=SessionStore.Open(dir);s.SaveRecovery(Snapshot("old"));var pending=Path.Combine(dir,"recovery.json.pending");File.WriteAllText(pending,"interrupted write");
 Check(s.HasPendingWrites);Reject(()=>s.SaveRecovery(Snapshot("new")));Check(s.ReadRecovery()!.Documents[0].Text=="old");Check(File.ReadAllText(pending)=="interrupted write");
});
Test("locked destination propagates failure and keeps pending snapshot",()=>{
 var dir=Dir("write-failure");using var s=SessionStore.Open(dir);s.SaveRecovery(Snapshot("old"));
 using(var locked=new FileStream(Path.Combine(dir,"recovery.json"),FileMode.Open,FileAccess.Read,FileShare.Read)){Reject(()=>s.SaveRecovery(Snapshot("new")));}
 Check(s.ReadRecovery()!.Documents[0].Text=="old");Check(File.Exists(Path.Combine(dir,"recovery.json.pending")));
});
Test("directory in place of snapshot never treated as absence",()=>{
 var dir=Dir("directory-file");using var s=SessionStore.Open(dir);Directory.CreateDirectory(Path.Combine(dir,"recovery.json"));Reject(()=>s.ReadRecovery());Reject(()=>s.SaveRecovery(Snapshot()));
});
Test("network, device and alternate streams rejected",()=>{
 Reject(()=>SessionStore.CheckPath(@"\\server\share\profile"));Reject(()=>SessionStore.CheckPath(@"\\?\C:\profile"));Reject(()=>SessionStore.CheckPath(@"C:\profile:ads"));
});
Test("profile junction rejected without modifying target",()=>{
 var target=Dir("junction-target");Directory.CreateDirectory(target);var link=Dir("junction");
 var info=new System.Diagnostics.ProcessStartInfo("cmd.exe"){UseShellExecute=false,CreateNoWindow=true};info.ArgumentList.Add("/c");info.ArgumentList.Add("mklink");info.ArgumentList.Add("/J");info.ArgumentList.Add(link);info.ArgumentList.Add(target);
 using(var p=System.Diagnostics.Process.Start(info)!){p.WaitForExit();Check(p.ExitCode==0);}
 Reject(()=>{using var s=SessionStore.Open(link);});Check(!File.Exists(Path.Combine(target,"session.lock")));
});
Console.WriteLine($"{passed} session persistence tests passed. Synthetic evidence retained: {root}");
