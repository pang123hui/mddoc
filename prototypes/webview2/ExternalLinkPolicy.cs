using System.Globalization;
using System.Net;
using System.Text;

namespace MdDocPrototype;
internal sealed record ApprovedExternalLink(string Url,string Host);

// A URL validation/canonicalization policy only. Calling this is NOT permission to
// launch anything. The host must show a native confirmation using exactly Url and
// pass that same Url to its fixed default-browser launcher only after approval.
internal static class ExternalLinkPolicy
{
 internal const int MaxLength=4096;
 static readonly UTF8Encoding StrictUtf8=new(false,true);
 internal static ApprovedExternalLink Validate(string input)
 {
  if(string.IsNullOrEmpty(input) || input.Length>MaxLength)throw Bad();
  ValidateCharacters(input,false);
  if(input.IndexOfAny(new[]{'\\','"','<','>','`'})>=0)throw Bad();
  int schemeEnd=input.IndexOf("://",StringComparison.Ordinal);
  if(schemeEnd<0)throw Bad();
  string scheme=input[..schemeEnd].ToLowerInvariant();
  if(scheme is not ("http" or "https"))throw Bad();
  int authorityStart=schemeEnd+3,authorityEnd=input.IndexOfAny(new[]{'/','?','#'},authorityStart);
  if(authorityEnd<0)authorityEnd=input.Length;
  string authority=input[authorityStart..authorityEnd];
  if(authority.Length==0 || authority.IndexOfAny(new[]{'@','%'})>=0)throw Bad();
  ValidateEscapes(input[authorityEnd..]);
  if(!Uri.TryCreate(input,UriKind.Absolute,out var uri) || uri.Scheme!=scheme || string.IsNullOrEmpty(uri.Host) || !string.IsNullOrEmpty(uri.UserInfo))throw Bad();
  string host,rawHost,rawPort="";
  if(authority[0]=='[')
  {
   int close=authority.IndexOf(']');if(close<0)throw Bad();
   rawHost=authority[..(close+1)];
   if(close+1<authority.Length){if(authority[close+1]!=':')throw Bad();rawPort=authority[(close+2)..];if(rawPort.Length==0)throw Bad();}
   if(uri.HostNameType!=UriHostNameType.IPv6 || !IPAddress.TryParse(rawHost[1..^1],out var address) || address.AddressFamily!=System.Net.Sockets.AddressFamily.InterNetworkV6)throw Bad();
   host="["+address.ToString().ToLowerInvariant()+"]";
  }
  else
  {
   int colon=authority.IndexOf(':');
   rawHost=colon<0?authority:authority[..colon];
   if(colon>=0){rawPort=authority[(colon+1)..];if(rawPort.Length==0)throw Bad();}
   if(rawHost.Length==0 || rawHost.IndexOfAny(new[]{'[',']',':'})>=0)throw Bad();
   if(uri.HostNameType==UriHostNameType.IPv4)
   {
    if(!IPAddress.TryParse(rawHost,out var address) || address.AddressFamily!=System.Net.Sockets.AddressFamily.InterNetwork || address.ToString()!=rawHost)throw Bad();
    host=address.ToString(); // reject octal, hex, integer and shortened IPv4 forms
   }
   else
   {
    if(uri.HostNameType!=UriHostNameType.Dns)throw Bad();
    try{host=new IdnMapping{UseStd3AsciiRules=true}.GetAscii(rawHost).ToLowerInvariant();}
    catch(ArgumentException){throw Bad();}
    string labelsHost=host.EndsWith('.')?host[..^1]:host;
    if(labelsHost.Length==0 || labelsHost.Length>253)throw Bad();
    foreach(var label in labelsHost.Split('.'))
     if(label.Length is <1 or >63 || label[0]=='-' || label[^1]=='-' || label.Any(c=>!char.IsAsciiLetterOrDigit(c)&&c!='-'))throw Bad();
    // Prevent a Unicode/IDN numeric alias being interpreted as an IP after launch.
    if(Uri.CheckHostName(host)!=UriHostNameType.Dns)throw Bad();
   }
  }
  if(rawPort.Length>0 && (rawPort.Length>5 || rawPort.Any(c=>!char.IsAsciiDigit(c)) || !int.TryParse(rawPort,out var port) || port is <1 or >65535))throw Bad();
  string portPart=uri.IsDefaultPort?"":":"+uri.Port.ToString(CultureInfo.InvariantCulture);
  // Uri provides escaped path/query/fragment, preserving escaped spaces. The host
  // is deliberately ASCII/punycode, so the confirmation cannot hide an IDN behind
  // a Unicode lookalike. Canonical URL, never original input, is shown AND launched.
  string tail=uri.GetComponents(UriComponents.PathAndQuery,UriFormat.UriEscaped);
  if(!tail.StartsWith('/'))tail="/"+tail;
  if(input.Contains('#'))tail+="#"+uri.GetComponents(UriComponents.Fragment,UriFormat.UriEscaped);
  string url=scheme+"://"+host+portPart+tail;
  if(url.Length>MaxLength || !Uri.TryCreate(url,UriKind.Absolute,out var canonical) || canonical.Scheme!=scheme || !string.IsNullOrEmpty(canonical.UserInfo))throw Bad();
  ValidateCharacters(url,false);ValidateEscapes(tail);
  return new ApprovedExternalLink(url,host);
 }
 static void ValidateEscapes(string value)
 {
  for(int i=0;i<value.Length;i++)
  {
   if(value[i]!='%')continue;
   var bytes=new List<byte>();
   while(i<value.Length && value[i]=='%')
   {
    if(i+2>=value.Length || !Uri.IsHexDigit(value[i+1]) || !Uri.IsHexDigit(value[i+2]))throw Bad();
    bytes.Add((byte)((Hex(value[i+1])<<4)|Hex(value[i+2])));i+=3;
   }
   i--;
   string decoded;try{decoded=StrictUtf8.GetString(bytes.ToArray());}catch(DecoderFallbackException){throw Bad();}
   ValidateCharacters(decoded,true);
   if(decoded.Contains('\\'))throw Bad();
  }
 }
 static int Hex(char c)=>c<='9'?c-'0':char.ToLowerInvariant(c)-'a'+10;
 static void ValidateCharacters(string value,bool escaped)
 {
  for(int i=0;i<value.Length;i++)
  {
   char c=value[i];
   if(char.IsSurrogate(c))
   {
    if(!char.IsHighSurrogate(c) || i+1>=value.Length || !char.IsLowSurrogate(value[i+1]))throw Bad();
    var category=CharUnicodeInfo.GetUnicodeCategory(value,i);
    if(category is UnicodeCategory.Control or UnicodeCategory.Format or UnicodeCategory.LineSeparator or UnicodeCategory.ParagraphSeparator)throw Bad();
    i++;continue;
   }
   var cat=char.GetUnicodeCategory(c);
   if(char.IsControl(c) || cat==UnicodeCategory.Format || (char.IsWhiteSpace(c)&&!(escaped&&c==' ')))throw Bad();
  }
 }
 static IOException Bad()=>new("Only unambiguous absolute HTTP/HTTPS links up to 4096 characters are allowed. Credentials, controls, unsafe escapes and other protocols are blocked.");
}