using System.Net;
using System.Text;
using AngleSharp.Dom;
using AngleSharp.Html.Parser;

namespace MdDocPrototype;
internal sealed record ExportPage(string Html, IReadOnlyList<string> Warnings);

// HTML5 parse + allowlist reserialization. Renderer CSS and URLs are never trusted.
internal static class ExportContent {
 const int MaxInput=8*1024*1024;
 static readonly HashSet<string> Allowed=new("p div span section article h1 h2 h3 h4 h5 h6 blockquote pre code strong b em i s del u sub sup ul ol li dl dt dd table thead tbody tfoot tr th td caption br hr".Split(' '));
 static readonly HashSet<string> Drop=new("script style iframe frame frameset object embed applet form input button select textarea meta link base template noscript audio video source canvas".Split(' '));
 const string Css="*{box-sizing:border-box}html,body{margin:0;background:white;color:#202124;font:16px/1.65 'Segoe UI','Microsoft YaHei',sans-serif}main{padding:40px;overflow-wrap:anywhere}h1,h2,h3{line-height:1.3}pre{white-space:pre-wrap;background:#f5f6f8;padding:14px}code{font-family:Consolas,monospace}table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{border:1px solid #bbb;padding:7px;vertical-align:top;overflow-wrap:anywhere}blockquote{border-left:4px solid #aaa;margin-left:0;padding-left:16px}img{max-width:100%;height:auto}";
 internal static ExportPage BuildPage(string html,string css) {
  if(html.Length+(long)css.Length>MaxInput||Encoding.UTF8.GetByteCount(html)+(long)Encoding.UTF8.GetByteCount(css)>MaxInput)throw new IOException("Export exceeds 8 MB.");
  var document=new HtmlParser().ParseDocument(html);var warnings=new HashSet<string>(StringComparer.Ordinal);var body=new StringBuilder();int nodes=0;long imagePixelBudget=32000000;
  void Write(INode node,int depth){
   if(body.Length>12*1024*1024)throw new IOException("Sanitized export exceeds 12 MB.");
   if(++nodes>100000||depth>128)throw new IOException("Export HTML is too complex.");
   if(node is IText text){body.Append(WebUtility.HtmlEncode(text.Data));return;}
   if(node is not IElement e)return;
   string tag=e.LocalName;
   if(Drop.Contains(tag)){warnings.Add("Active/embedded content was removed.");return;}
   if(e.ClassList.Contains("katex")){
    var source=e.QuerySelector("annotation[encoding='application/x-tex']")?.TextContent;
    if(!string.IsNullOrWhiteSpace(source)){body.Append("<code>").Append(WebUtility.HtmlEncode(source)).Append("</code>");warnings.Add("Math is exported as readable source, not typeset formulas.");}
    else{body.Append("<span>[Formula omitted: original TeX unavailable]</span>");warnings.Add("A formula was omitted because its original TeX was unavailable; flattened visual text is not a reliable formula.");}return;
   }
   if(tag=="img"){
    var src=e.GetAttribute("src")??"";
    if(TryPng(src,ref imagePixelBudget,out var clean)){body.Append("<img alt=\"").Append(WebUtility.HtmlEncode(e.GetAttribute("alt")??"")).Append("\" src=\"").Append(clean).Append("\">");return;}
    body.Append("<span>[Image omitted: ").Append(WebUtility.HtmlEncode(e.GetAttribute("alt")??"image")).Append("]</span>");
    warnings.Add("Only bounded embedded PNG images are supported. SVG/Mermaid, other images and local images are omitted with a label.");return;
   }
   if(e.NamespaceUri!="http://www.w3.org/1999/xhtml"){body.Append(WebUtility.HtmlEncode(e.TextContent));warnings.Add("SVG/MathML is reduced to text.");return;}
   bool allowed=Allowed.Contains(tag);
   if(allowed){body.Append('<').Append(tag);
    foreach(var attr in new[]{"colspan","rowspan","start"}){
     if(((tag is "td" or "th")&&(attr is "colspan" or "rowspan")||tag=="ol"&&attr=="start")&&int.TryParse(e.GetAttribute(attr),out var value)&&value>=1&&value<=1000)body.Append(' ').Append(attr).Append("=\"").Append(value).Append('"');
    }body.Append('>');
   }
   foreach(var child in e.ChildNodes)Write(child,depth+1);
   if(allowed&&tag is not "br" and not "hr")body.Append("</").Append(tag).Append('>');
  }
  foreach(var node in document.Body!.ChildNodes)Write(node,0);
  if(body.Length>12*1024*1024)throw new IOException("Sanitized export exceeds 12 MB.");
  warnings.Add("Prototype export uses fixed styles; interactive links, custom styling and exact editor layout are not preserved.");
  return new ExportPage("<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'\"><title>MdDoc export</title><style>"+Css+"</style></head><body><main id=\"mddoc-export\">"+body+"</main></body></html>",warnings.ToArray());
 }
 static bool TryPng(string src,ref long pixelBudget,out string clean){
  clean="";if(!src.StartsWith("data:image/png;base64,",StringComparison.OrdinalIgnoreCase))return false;
  try{
   if(src.Length-22>4*((ImageCodec.MaxInput+2)/3))return false;
     var bytes=Convert.FromBase64String(src[22..]);var info=ImageCodec.Inspect(bytes);if(!info.IsPng)return false;
     var pixels=(long)info.Width*info.Height;if(pixels>pixelBudget)return false;pixelBudget-=pixels;
     var image=ImageCodec.Decode(bytes);clean="data:image/png;base64,"+Convert.ToBase64String(image.Png);return true;
  }catch(Exception ex)when(ex is FormatException or ArgumentException or IOException or System.Runtime.InteropServices.ExternalException){return false;}
 }
}
