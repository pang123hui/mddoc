using System.Text;
namespace MdDocPrototype;
internal sealed record EncodedDocument(string Text, byte[] Bytes);
internal static class DocumentEncoding
{
 internal const int MaxFileBytes = 12 * 1024 * 1024;
 static readonly UTF8Encoding StrictUtf8 = new(false, true);
 internal static byte[] ReadBounded(Stream stream)
 {
  long length=stream.Length;
  if(length < 0 || length > MaxFileBytes) throw new IOException("Document exceeds the 12 MiB file limit.");
  var bytes=new byte[(int)length];
  int offset=0;
  while(offset<bytes.Length)
  {
   int count=stream.Read(bytes,offset,bytes.Length-offset);
   if(count==0) throw new IOException("Document changed while being read. Nothing was opened.");
   offset+=count;
  }
  if(stream.ReadByte()!=-1 || stream.Length!=length) throw new IOException("Document changed while being read. Nothing was opened.");
  return bytes;
 }

 internal static EncodedDocument Prepare(string text, string eol, bool bom, long otherDocumentBytes, long maxSessionBytes)
 {
  if(eol is not ("LF" or "CRLF")) throw new IOException("Unsupported document line ending.");
  if(otherDocumentBytes < 0 || maxSessionBytes < 0) throw new IOException("Invalid session byte budget.");
  var normalized = text.Replace("\r\n", "\n").Replace("\r", "\n");
  long bodyBytes;
  try { bodyBytes = StrictUtf8.GetByteCount(normalized); }
  catch(EncoderFallbackException) { throw new IOException("Document contains invalid UTF-16. Nothing was saved."); }
  if(eol == "CRLF") foreach(var c in normalized) if(c == '\n') bodyBytes++;
  if(bodyBytes + (bom ? 3 : 0) > MaxFileBytes)
   throw new IOException("Encoded document exceeds the 12 MiB file limit including line endings and UTF-8 BOM. Nothing was saved; reduce the document size.");
  if(otherDocumentBytes > maxSessionBytes || bodyBytes > maxSessionBytes - otherDocumentBytes)
   throw new IOException("Saving with the preserved line endings exceeds the 24 MiB UTF-8 session limit. Nothing was saved; reduce the session size.");
  var outputText = eol == "CRLF" ? normalized.Replace("\n", "\r\n") : normalized;
  var bytes = new byte[checked((int)bodyBytes + (bom ? 3 : 0))];
  int offset = bom ? 3 : 0;
  if(bom) { bytes[0]=239; bytes[1]=187; bytes[2]=191; }
  StrictUtf8.GetBytes(outputText.AsSpan(), bytes.AsSpan(offset));
  return new(outputText, bytes);
 }
}
