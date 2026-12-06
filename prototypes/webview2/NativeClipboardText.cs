using System.Runtime.InteropServices;
using System.Text;
namespace MdDocPrototype;
internal static class NativeClipboardText
{
 static readonly SemaphoreSlim Gate=new(1,1);
 internal static long ReadAttempts,DataRequests;
 const uint UnicodeText=13;
 [DllImport("user32.dll",SetLastError=true)]static extern bool OpenClipboard(IntPtr owner);
 [DllImport("user32.dll")]static extern bool CloseClipboard();
 [DllImport("user32.dll")]static extern bool IsClipboardFormatAvailable(uint format);
 [DllImport("user32.dll",SetLastError=true)]static extern IntPtr GetClipboardData(uint format);
 [DllImport("kernel32.dll",SetLastError=true)]static extern UIntPtr GlobalSize(IntPtr handle);
 [DllImport("kernel32.dll",SetLastError=true)]static extern IntPtr GlobalLock(IntPtr handle);
 [DllImport("kernel32.dll")]static extern bool GlobalUnlock(IntPtr handle);
 internal static async Task<string> ReadAsync(CancellationToken lifetime)
 {
  lifetime.ThrowIfCancellationRequested();Interlocked.Increment(ref ReadAttempts);
  if(!Gate.Wait(0))throw new IOException("A clipboard read is still pending. Nothing was pasted.");
  // At most one delayed-rendering worker can remain blocked. A timeout never commits.
  var task=Task.Run(()=>{try{lifetime.ThrowIfCancellationRequested();return ReadBounded();}finally{Gate.Release();}});
  try{return await task.WaitAsync(TimeSpan.FromSeconds(2),lifetime);}
  catch(TimeoutException){throw new IOException("Clipboard read timed out. Nothing was pasted; do not retry until the pending read finishes.");}
 }
 static string ReadBounded()
 {
  var window=new NativeWindow();var opened=false;
  try{
   window.CreateHandle(new CreateParams{Caption="MdDocBoundedClipboardReader",Parent=new IntPtr(-3)});
   if(!OpenClipboard(window.Handle))throw new IOException("Clipboard is busy. Nothing was pasted.");opened=true;
   if(!IsClipboardFormatAvailable(UnicodeText))throw new IOException("Clipboard has no Unicode text. This menu does not paste images or formatted content.");
   Interlocked.Increment(ref DataRequests);var handle=GetClipboardData(UnicodeText);if(handle==IntPtr.Zero)throw new IOException("Clipboard text is unavailable.");
   var size=GlobalSize(handle).ToUInt64();if(size<2||size>2UL*ClipboardTextPolicy.MaxBytes+2||size%2!=0)throw new IOException("Clipboard text allocation exceeds the bounded text limit.");
   var address=GlobalLock(handle);if(address==IntPtr.Zero)throw new IOException("Clipboard text could not be locked.");
   try{
    var bytes=new byte[(int)size];Marshal.Copy(address,bytes,0,bytes.Length);var end=-1;
    for(var i=0;i<bytes.Length;i+=2)if(bytes[i]==0&&bytes[i+1]==0){end=i;break;}
    if(end<0)throw new IOException("Clipboard Unicode text is not terminated.");
    var text=new UnicodeEncoding(false,false,true).GetString(bytes,0,end);ClipboardTextPolicy.Validate(text);return text;
   }finally{GlobalUnlock(handle);}
  }finally{if(opened)CloseClipboard();window.DestroyHandle();}
 }
}
