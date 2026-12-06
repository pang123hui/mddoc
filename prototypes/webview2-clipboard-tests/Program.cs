using MdDocPrototype;
static void Reject(string text){try{ClipboardTextPolicy.Validate(text);}catch(IOException){return;}throw new Exception("accepted invalid clipboard text");}
foreach(var text in new[]{"hello", "\U0001F600", "a\r\nb",new string('x',ClipboardTextPolicy.MaxBytes)})ClipboardTextPolicy.Validate(text);
foreach(var text in new[]{"","A\0B","\uD800","\uDC00","a\uD800b",new string('x',ClipboardTextPolicy.MaxBytes+1),new string('\u4E2D',ClipboardTextPolicy.MaxBytes/3+1)})Reject(text);
Console.WriteLine("ClipboardTextPolicy: 11 valid/negative boundary cases passed.");
