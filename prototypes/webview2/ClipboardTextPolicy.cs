using System.Text;
namespace MdDocPrototype;
internal static class ClipboardTextPolicy
{
 internal const int MaxBytes=12*1024*1024;
 internal static void Validate(string text)
 {
  if(string.IsNullOrEmpty(text)||text.Length>MaxBytes)throw new IOException("Clipboard selection must contain 1 byte to 12 MiB of text.");
  if(text.Contains('\0'))throw new IOException("Clipboard selection contains NUL and cannot be copied safely. Nothing was cut.");
  try{if(new UTF8Encoding(false,true).GetByteCount(text)>MaxBytes)throw new IOException("Clipboard selection exceeds 12 MiB.");}
  catch(EncoderFallbackException error){throw new IOException("Clipboard selection splits an invalid UTF-16 character. Select the whole character. Nothing was cut.",error);}
 }
}
