using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

// Test-only executable. Never linked into the application. No clipboard read before seed.
internal static class Program {
 const string Sentinel="MDDOC SYNTHETIC CLIPBOARD PROBE";
 const int MaxBytes=4*1024*1024;
 const int OversizeBytes=24*1024*1024+4;
 const string UnicodeFixture="MdDoc \u4e2d\u6587 \U0001f600 caf\u00e9\r\n\u7b2c\u4e8c\u884c \U0001f9ea";
 const string WhitespaceFixture=" \t\r\n  \t";
 static readonly string Repo=Path.GetFullPath(Path.Combine(AppContext.BaseDirectory,"../../../../../"));
 static readonly string OutputRoot=Path.Combine(Repo,"test-output");
 static readonly string State=Path.Combine(OutputRoot,"webview2-clipboard-test-helper","state");
 static string FileAt(string name)=>Path.Combine(State,name);
 [DllImport("user32.dll",SetLastError=true)] static extern bool OpenClipboard(IntPtr owner);
 [DllImport("user32.dll",SetLastError=true)] static extern bool CloseClipboard();
 [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
 [DllImport("user32.dll")] static extern IntPtr GetOpenClipboardWindow();
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
 [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
 [STAThread] static int Main(string[] args){
 try {
 if(args.Length==1&&args[0]=="--self-test"){if(Sentinel.Length<10||MaxBytes!=4194304||OversizeBytes<=24*1024*1024+2||OversizeBytes%2!=0||FixtureBytes("seed-empty")!=2||FixtureBytes("seed-nontext")!=8)throw new Exception("Constants");if(UnicodeFixture.Length!=24||Encoding.UTF8.GetByteCount(UnicodeFixture)!=39||WhitespaceFixture.Length!=7||!WhitespaceFixture.All(char.IsWhiteSpace)||FixtureBytes("seed-unicode")!=50||FixtureBytes("seed-whitespace")!=16)throw new Exception("Text fixture constants");Console.WriteLine("{\"selfTest\":true,\"clipboardTouched\":false}");return 0;}
 if(!args.Contains("--clipboard-approved"))return Fail(2,"Explicit --clipboard-approved required after user approval");
 var a=args.Where(x=>x!="--clipboard-approved").ToArray();if(a.Length==0)return Fail(2,"Command required");
 Directory.CreateDirectory(State);
 string? Option(string key){int i=Array.IndexOf(a,key);return i>=0&&i+1<a.Length?a[i+1]:null;}
 void Seeded(){if(!File.Exists(FileAt("seed.json"))||DateTime.UtcNow-File.GetLastWriteTimeUtc(FileAt("seed.json"))>TimeSpan.FromMinutes(15))throw new InvalidOperationException("Fresh successful seed required");}
 switch(a[0]) {
 case "seed": if(File.Exists(FileAt("seed.json")))File.Delete(FileAt("seed.json"));Set(Sentinel);File.WriteAllText(FileAt("seed.json"),JsonSerializer.Serialize(new{session=Guid.NewGuid().ToString("N"),at=DateTime.UtcNow,sequence=GetClipboardSequenceNumber()}));Print(new{seeded=true,sentinel=Sentinel});return 0;
  case "seed-unicode": case "seed-whitespace": case "seed-empty": case "seed-nontext": case "seed-oversize": {
 if(File.Exists(FileAt("seed.json")))File.Delete(FileAt("seed.json"));var size=FixtureBytes(a[0]);SeedFixed(a[0]);var sequence=GetClipboardSequenceNumber();File.WriteAllText(FileAt("seed.json"),JsonSerializer.Serialize(new{session=Guid.NewGuid().ToString("N"),at=DateTime.UtcNow,sequence,mode=a[0],allocatedBytes=size}));Print(new{seeded=true,mode=a[0],allocatedBytes=size,sequence,contentRead=false});return 0;
 }
 case "verify-seed": {
 Seeded();using var marker=JsonDocument.Parse(File.ReadAllText(FileAt("seed.json")));var expectedSequence=marker.RootElement.GetProperty("sequence").GetUInt32();var currentSequence=GetClipboardSequenceNumber();if(currentSequence!=expectedSequence)return Fail(4,"Clipboard sequence changed; no content read");Print(new{sequenceUnchanged=true,sequence=currentSequence,mode=marker.RootElement.TryGetProperty("mode",out var mode)?mode.GetString():"seed",contentRead=false,contentVerified=false});return 0;
 }
 case "finish":Set(Sentinel+" COMPLETE");if(File.Exists(FileAt("seed.json")))File.Delete(FileAt("seed.json"));Print(new{finished=true,synthetic=true});return 0;
 case "read": {
 Seeded();using(var marker=JsonDocument.Parse(File.ReadAllText(FileAt("seed.json")))){if(marker.RootElement.TryGetProperty("mode",out var fixtureMode)&&fixtureMode.GetString() is not ("seed-unicode" or "seed-whitespace"))return Fail(5,"Special fixture: use verify-seed, never read content");}string expected;
 if(a.Contains("--expect-sentinel"))expected=Sentinel;
 else {var expectedPath=SafePath(Option("--expect-file")??throw new ArgumentException("--expect-file required"));if(new FileInfo(expectedPath).Length>MaxBytes)return Fail(2,"Expected fixture exceeds budget");expected=File.ReadAllText(expectedPath,new UTF8Encoding(false,true));}
 var output=SafePath(Option("--output")??throw new ArgumentException("--output required"));
 if(File.Exists(output))return Fail(2,"Output already exists; choose a fresh evidence file");
 // Only synthetic test sessions are permitted. Mismatch contents are never emitted or persisted.
 var actual=Clipboard.GetText(TextDataFormat.UnicodeText);
 if(actual.Length>MaxBytes||!string.Equals(actual,expected,StringComparison.Ordinal))return Fail(4,"Clipboard mismatch; content not exported");
 var bytes=new UTF8Encoding(false,true).GetBytes(actual);if(bytes.Length>MaxBytes)return Fail(4,"Clipboard budget exceeded; content not exported");
 Directory.CreateDirectory(Path.GetDirectoryName(output)!);using(var stream=new FileStream(output,FileMode.CreateNew,FileAccess.Write,FileShare.None))stream.Write(bytes);
 Print(new{matched=true,bytes=bytes.Length,sha256=Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant(),output});return 0;
 }
 case "hold": {
 Seeded();int seconds=int.Parse(Option("--seconds")??"3");if(seconds<1||seconds>60)return Fail(2,"Hold must be 1..60 seconds");
 using var mutex=new Mutex(false,"Local\\MdDocSyntheticClipboardTestHold");if(!mutex.WaitOne(0))return Fail(3,"Another test hold is active");
 bool locked=false;var token=Guid.NewGuid().ToString("N");var window=new NativeWindow();try {
 window.CreateHandle(new CreateParams{Caption="MdDocSyntheticClipboardHold",Parent=new IntPtr(-3)});
 if(File.Exists(FileAt("release")))File.Delete(FileAt("release"));if(File.Exists(FileAt("ready.json")))File.Delete(FileAt("ready.json"));
 for(int i=0;i<10&&!locked;i++){locked=OpenClipboard(window.Handle);if(!locked)Thread.Sleep(50);}if(!locked)return Fail(3,"Clipboard busy; hold not acquired");
 var hwnd=window.Handle;uint tid=GetCurrentThreadId();bool Owns(){var open=GetOpenClipboardWindow();var openTid=GetWindowThreadProcessId(open,out var openPid);return open==hwnd&&openTid==tid&&openPid==(uint)Environment.ProcessId;}
 if(!Owns())return Fail(6,"Hold invalid: open-window identity mismatch");
 var expiry=DateTime.UtcNow.AddSeconds(seconds);var ready=new{held=true,pid=Environment.ProcessId,tid,hwnd=hwnd.ToInt64(),openClipboardWindow=GetOpenClipboardWindow().ToInt64(),identityMatches=true,token,expiresUtc=expiry,release=FileAt("release")};File.WriteAllText(FileAt("ready.json"),JsonSerializer.Serialize(ready));Print(ready);
 bool released=false;while(DateTime.UtcNow<expiry){if(!Owns()){Print(new{invalid=true,reason="open-window identity lost",observedWindow=GetOpenClipboardWindow().ToInt64(),token});return 6;}if(File.Exists(FileAt("release"))&&File.ReadAllText(FileAt("release")).Trim()==token){released=true;break;}Thread.Sleep(50);}
 if(!Owns())return Fail(6,"Hold invalid at release: identity mismatch");if(!CloseClipboard())return Fail(6,"CloseClipboard failed");locked=false;Print(new{released=true,reason=released?"release":"timeout",token});return 0;
 }finally{if(locked)CloseClipboard();if(File.Exists(FileAt("ready.json")))File.Delete(FileAt("ready.json"));window.DestroyHandle();mutex.ReleaseMutex();}
 }
 case "probe-open": case "probe-busy": {
 Seeded();var before=GetOpenClipboardWindow();uint tid=GetWindowThreadProcessId(before,out var pid);bool opened=OpenClipboard(IntPtr.Zero);int error=opened?0:Marshal.GetLastWin32Error();bool closed=true;
 if(opened)closed=CloseClipboard();var after=GetOpenClipboardWindow();Print(new{busy=!opened,opened,error,closed,windowBefore=before.ToInt64(),pidBefore=pid,tidBefore=tid,windowAfter=after.ToInt64(),contentRead=false});return opened||!closed?6:0;
 } case "release": {
 if(!File.Exists(FileAt("ready.json")))return Fail(5,"No active ready file");using var ready=JsonDocument.Parse(File.ReadAllText(FileAt("ready.json")));var token=ready.RootElement.GetProperty("token").GetString()!;File.WriteAllText(FileAt("release"),token);Print(new{releaseRequested=true});return 0;
 }
 default:return Fail(2,"Unknown command");
 }
 }catch(SeedFailure ex){Print(ex.Details);return 3;}catch(ExternalException){return Fail(3,"Clipboard busy or unavailable; no content emitted");}catch(InvalidOperationException ex){return Fail(5,ex.Message);}catch(Exception ex){return Fail(2,ex.GetType().Name+": invalid fixture/path or test setup");}
 }
  [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
 [DllImport("user32.dll",SetLastError=true)] static extern bool EmptyClipboard();
 [DllImport("user32.dll",SetLastError=true)] static extern IntPtr SetClipboardData(uint format,IntPtr memory);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint RegisterClipboardFormat(string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr GlobalAlloc(uint flags,nuint bytes);
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr GlobalLock(IntPtr memory);
 [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr memory);
 [DllImport("kernel32.dll")] static extern IntPtr GlobalFree(IntPtr memory);
 static int FixtureBytes(string mode)=>mode switch{"seed-empty"=>2,"seed-nontext"=>8,"seed-oversize"=>OversizeBytes,"seed-unicode"=>(UnicodeFixture.Length+1)*2,"seed-whitespace"=>(WhitespaceFixture.Length+1)*2,_=>throw new ArgumentException("mode")};
 sealed class SeedFailure(object details):Exception {internal object Details {get;}=details;}
 static void SeedFixed(string mode){
 var window=new NativeWindow();IntPtr memory=IntPtr.Zero;bool opened=false,emptied=false,transferred=false;
 SeedFailure Failure(string stage,int error){var open=GetOpenClipboardWindow();var owner=GetClipboardOwner();var tid=GetWindowThreadProcessId(open,out var pid);return new SeedFailure(new{ok=false,code=3,stage,win32Error=error,mode,window=window.Handle.ToInt64(),openWindow=open.ToInt64(),openPid=pid,openTid=tid,ownerWindow=owner.ToInt64(),opened,emptied,transferred,contentRead=false,sideEffect=transferred?"synthetic data transferred":emptied?"clipboard was emptied; seed not confirmed":"no EmptyClipboard success in this attempt"});}
 try{
 // Message-only owner, never a visible window. No delayed rendering callbacks.
 try{window.CreateHandle(new CreateParams{Caption="MdDocSyntheticClipboardOwner",Parent=new IntPtr(-3)});}catch(System.ComponentModel.Win32Exception ex){throw Failure("CreateHandle",ex.NativeErrorCode);}if(window.Handle==IntPtr.Zero)throw Failure("CreateHandleZero",0);
 int size=FixtureBytes(mode);memory=GlobalAlloc(0x42,(nuint)size);if(memory==IntPtr.Zero)throw Failure("GlobalAlloc",Marshal.GetLastWin32Error());var pointer=GlobalLock(memory);if(pointer==IntPtr.Zero)throw Failure("GlobalLock",Marshal.GetLastWin32Error());
 try{if(mode is "seed-unicode" or "seed-whitespace"){var bytes=Encoding.Unicode.GetBytes(mode=="seed-unicode"?UnicodeFixture:WhitespaceFixture);Marshal.Copy(bytes,0,pointer,bytes.Length);}else if(mode=="seed-nontext")Marshal.Copy(new byte[]{77,68,68,79,67,84,83,84},0,pointer,8);else if(mode=="seed-oversize"){var chunk=new byte[65536];for(int i=0;i<chunk.Length;i+=2)chunk[i]=65;for(int offset=0;offset<size-2;offset+=chunk.Length)Marshal.Copy(chunk,0,IntPtr.Add(pointer,offset),Math.Min(chunk.Length,size-2-offset));}}finally{GlobalUnlock(memory);}
 uint format=mode=="seed-nontext"?RegisterClipboardFormat("MdDoc.Synthetic.NonText.TestOnly.v1"):13u;if(format==0)throw Failure("RegisterClipboardFormat",Marshal.GetLastWin32Error());
 opened=OpenClipboard(window.Handle);if(!opened)throw Failure("OpenClipboard",Marshal.GetLastWin32Error());
 if(!EmptyClipboard())throw Failure("EmptyClipboard",Marshal.GetLastWin32Error());emptied=true;if(SetClipboardData(format,memory)==IntPtr.Zero)throw Failure("SetClipboardData",Marshal.GetLastWin32Error());transferred=true;memory=IntPtr.Zero; // OS owns the HGLOBAL after successful SetClipboardData.
 }finally{if(opened&&!CloseClipboard()){int error=Marshal.GetLastWin32Error();Print(new{cleanupFailure=true,stage="CloseClipboard",win32Error=error,emptied,transferred,contentRead=false});}if(memory!=IntPtr.Zero)GlobalFree(memory);window.DestroyHandle();}
 }
 static string SafePath(string path){var p=Path.GetFullPath(path);if(!p.StartsWith(OutputRoot+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new ArgumentException("Paths must stay in test-output");for(var parent=Path.GetDirectoryName(p);parent!=null&&parent.Length>=OutputRoot.Length;parent=Path.GetDirectoryName(parent)){if(Directory.Exists(parent)&&(File.GetAttributes(parent)&FileAttributes.ReparsePoint)!=0)throw new ArgumentException("Reparse path rejected");}if(File.Exists(p)&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new ArgumentException("Reparse file rejected");return p;}
 static void Set(string value){for(int i=0;;i++){try{Clipboard.SetText(value,TextDataFormat.UnicodeText);return;}catch(ExternalException)when(i<9){Thread.Sleep(50);}}}
 static void Print(object value){Console.WriteLine(JsonSerializer.Serialize(value));Console.Out.Flush();}
 static int Fail(int code,string error){Print(new{ok=false,code,error});return code;}
}
