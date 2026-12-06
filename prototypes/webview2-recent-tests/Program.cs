using MdDocPrototype;
using System.Text.Json;
int passed=0;var root=Path.GetFullPath(args[0]);Directory.CreateDirectory(root);
void Test(string name,Action action){action();passed++;Console.WriteLine("PASS "+name);}
void Check(bool condition){if(!condition)throw new Exception("Assertion failed");}
void Reject(Action action){try{action();}catch(Exception ex) when(ex is IOException or JsonException or InvalidOperationException or ArgumentException or UnauthorizedAccessException){return;}throw new Exception("Expected rejection");}
string Dir(string name)=>Path.Combine(root,name);
string Doc(string name){var file=Dir(name+".md");File.WriteAllText(file,"# synthetic");return file;}
Test("bounded MRU, case-insensitive dedup, opaque IDs and restart",()=>{
 var dir=Dir("roundtrip");var paths=Enumerable.Range(0,12).Select(i=>Doc("doc"+i)).ToArray();
 string oldId;
 using(var s=SessionStore.Open(dir)){
  var r=new RecentDocuments(s);Check(r.Items.Count==0);foreach(var path in paths)r.RecordApprovedPath(path);
  Check(r.Items.Count==10&&r.Items[0].Name=="doc11.md");r.RecordApprovedPath(paths[5].ToUpperInvariant());
  Check(r.Items.Count==10&&r.Items[0].Name.Equals("doc5.md",StringComparison.OrdinalIgnoreCase));oldId=r.Items[0].Id;
  Check(r.Resolve(oldId).Equals(paths[5],StringComparison.OrdinalIgnoreCase));Reject(()=>r.Resolve(paths[5]));Reject(()=>r.Resolve("0"));
 }
 using(var s=SessionStore.Open(dir)){var r=new RecentDocuments(s);Check(r.Items.Count==10);Check(r.Items[0].Id!=oldId);Reject(()=>r.Resolve(oldId));r.Clear();Check(r.Items.Count==0);}
 using(var s=SessionStore.Open(dir))Check(new RecentDocuments(s).Items.Count==0);
});
Test("profile lock and store lifetime cover recent writes",()=>{
 var dir=Dir("lock");var s=SessionStore.Open(dir);var r=new RecentDocuments(s);Reject(()=>SessionStore.Open(dir));s.Dispose();
 bool disposed=false;try{r.Clear();}catch(ObjectDisposedException){disposed=true;}Check(disposed);
});
Test("missing file resolves safely without list mutation",()=>{
 using var s=SessionStore.Open(Dir("missing"));var r=new RecentDocuments(s);var path=Doc("missing-doc");r.RecordApprovedPath(path);var id=r.Items[0].Id;File.Delete(path);
 Reject(()=>r.Resolve(id));Check(r.Items.Count==1&&r.Items[0].Id==id);
});
Test("load performs no document probes even for inaccessible drives",()=>{
 using var s=SessionStore.Open(Dir("offline"));s.SaveRecentDocuments(new[]{@"Z:\unavailable\document.md"});var r=new RecentDocuments(s);Check(r.Items.Count==1);
});
Test("network, device, ADS, traversal, alias, invalid extension rejected lexically",()=>{
 foreach(var p in new[]{@"\\server\share\a.md",@"\\?\C:\a.md",@"C:\a.md:stream",@"C:relative.md",@"C:/a.md",@"C:\x\..\a.md",@"C:\CON.md",@"C:\com1\a.md",@"C:\a.\b.md",@"C:\a \b.md",@"C:\a.exe",@"C:\a\",@"C:\a?.md"})Reject(()=>RecentDocuments.NormalizePath(p));
});
Test("bad file preserved and never overwritten",()=>{
 var dir=Dir("bad");using var s=SessionStore.Open(dir);var path=Path.Combine(dir,"recent.json");
 foreach(var bad in new[]{"{","[]","{\"version\":2,\"paths\":[]}","{\"version\":1,\"paths\":[],\"paths\":[]}","{\"version\":1,\"paths\":[null]}",JsonSerializer.Serialize(new{version=1,paths=new[]{@"\\server\share\a.md"}}),JsonSerializer.Serialize(new{version=1,paths=new[]{@"C:\a.md",@"C:\A.md"}})}){
  File.WriteAllText(path,bad);Reject(()=>new RecentDocuments(s));Reject(()=>s.SaveRecentDocuments(Array.Empty<string>()));Check(File.ReadAllText(path)==bad);
 }
});
Test("size and count bounded",()=>{
 var dir=Dir("bounds");using var s=SessionStore.Open(dir);Reject(()=>s.SaveRecentDocuments(Enumerable.Range(0,11).Select(i=>@"C:\a"+i+".md").ToArray()));
 Reject(()=>RecentDocuments.NormalizePath(@"C:\"+new string('a',1024)+".md"));var path=Path.Combine(dir,"recent.json");File.WriteAllText(path,new string(' ',RecentDocuments.MaxFileBytes+1));Reject(()=>new RecentDocuments(s));
});
Test("pending failure keeps disk and memory unchanged",()=>{
 var dir=Dir("pending");using var s=SessionStore.Open(dir);var r=new RecentDocuments(s);r.RecordApprovedPath(Doc("before"));var id=r.Items[0].Id;
 var pending=Path.Combine(dir,"recent.json.pending");File.WriteAllText(pending,"interrupted");Check(r.HasPendingWrites);Reject(()=>r.RecordApprovedPath(Doc("after")));Reject(()=>r.Clear());
 Check(r.Items.Count==1&&r.Items[0].Id==id);Check(s.ReadRecentDocuments().Count==1);Check(File.ReadAllText(pending)=="interrupted");
});
Test("locked replacement retains original, pending and in-memory state",()=>{
 var dir=Dir("replace");using var s=SessionStore.Open(dir);var r=new RecentDocuments(s);r.RecordApprovedPath(Doc("original"));var id=r.Items[0].Id;
 using(var locked=new FileStream(Path.Combine(dir,"recent.json"),FileMode.Open,FileAccess.Read,FileShare.Read))Reject(()=>r.RecordApprovedPath(Doc("replacement")));
 Check(r.Items.Count==1&&r.Items[0].Id==id&&r.HasPendingWrites);Check(s.ReadRecentDocuments()[0].EndsWith("original.md"));
});
Test("directory in place of recent snapshot fails closed",()=>{
 var dir=Dir("directory");using var s=SessionStore.Open(dir);Directory.CreateDirectory(Path.Combine(dir,"recent.json"));Reject(()=>new RecentDocuments(s));Reject(()=>s.SaveRecentDocuments(Array.Empty<string>()));
});
Test("junction rejected before descending and after persisted approval",()=>{
 var dir=Dir("junction-profile");using var s=SessionStore.Open(dir);var parent=Dir("parent");Directory.CreateDirectory(parent);var path=Path.Combine(parent,"document.md");File.WriteAllText(path,"synthetic");var r=new RecentDocuments(s);r.RecordApprovedPath(path);
 var target=Dir("target");Directory.Move(parent,target);var info=new System.Diagnostics.ProcessStartInfo("cmd.exe"){UseShellExecute=false,CreateNoWindow=true};foreach(var a in new[]{"/c","mklink","/J",parent,target})info.ArgumentList.Add(a);
 using(var p=System.Diagnostics.Process.Start(info)!){p.WaitForExit();Check(p.ExitCode==0);}Reject(()=>r.Resolve(r.Items[0].Id));Reject(()=>r.RecordApprovedPath(path));Check(File.ReadAllText(Path.Combine(target,"document.md"))=="synthetic");
});
Console.WriteLine($"{passed} recent document tests passed.");
