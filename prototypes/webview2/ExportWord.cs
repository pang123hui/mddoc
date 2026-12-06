using System.IO.Compression;
using System.Xml;
using System.Xml.Linq;

namespace MdDocPrototype;

// Renderer bytes are untrusted. Accept only the passive package shape emitted by
// our passive docx exporter, never a generic Office file or arbitrary ZIP.
internal static class ExportWord {
 internal const int MaxBytes=8*1024*1024;
 const long MaxExpanded=32*1024*1024;
 const string W="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
 const string Rel="http://schemas.openxmlformats.org/package/2006/relationships";
 const string OfficeRel="http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
 const string A="http://schemas.openxmlformats.org/drawingml/2006/main", WP="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing", PIC="http://schemas.openxmlformats.org/drawingml/2006/picture";
 static bool Media(string name)=>System.Text.RegularExpressions.Regex.IsMatch(name,@"\Aword/media/[a-f0-9]{40}\.png\z");
 static readonly HashSet<string> Parts=new("word/_rels/document.xml.rels word/document.xml word/styles.xml docProps/core.xml word/numbering.xml _rels/.rels [Content_Types].xml docProps/custom.xml docProps/app.xml word/footnotes.xml word/_rels/footnotes.xml.rels word/settings.xml word/comments.xml word/_rels/comments.xml.rels word/fontTable.xml word/_rels/fontTable.xml.rels".Split(' '),StringComparer.Ordinal);
 static readonly HashSet<string> Directories=new("word/ word/_rels/ docProps/ _rels/".Split(' '),StringComparer.Ordinal);
 static readonly HashSet<string> WordElements=new("abstractNum abstractNumId b bCs basedOn body bottom br color comments compat compatSetting continuationSeparator displayBackgroundShape docDefaults docGrid document evenAndOddHeaders fonts footnote footnoteRef footnotes gridCol hyperlink i iCs ilvl ind insideH insideV jc left link lvl lvlJc lvlOverride lvlText multiLevelType name next num numFmt numId numPr numbering p pBdr pPr pPrDefault pStyle pgMar pgNumType pgSz qFormat r rFonts rPr rPrDefault rStyle right sectPr semiHidden separator settings shd spacing start startOverride strike style styles sz szCs t tab tbl tblBorders tblGrid tblHeader tblLayout tblPr tblW tc tcPr tcW top tr trPr u uiPriority unhideWhenUsed vertAlign".Split(' '),StringComparer.Ordinal);
 static readonly Dictionary<string,string> InternalTypes=new(StringComparer.Ordinal) {
  ["officeDocument"]="word/document.xml",["styles"]="word/styles.xml",["numbering"]="word/numbering.xml",["footnotes"]="word/footnotes.xml",["settings"]="word/settings.xml",["comments"]="word/comments.xml",["fontTable"]="word/fontTable.xml",["extended-properties"]="docProps/app.xml",["custom-properties"]="docProps/custom.xml"
 };
 internal static byte[] ValidateBase64(string value) {
  if(string.IsNullOrEmpty(value)||value.Length>((MaxBytes+2)/3)*4||value.Any(char.IsWhiteSpace))throw new IOException("Word export exceeds 8 MB or has invalid encoding.");
  byte[] bytes;try{bytes=Convert.FromBase64String(value);}catch(FormatException){throw new IOException("Invalid Word export encoding.");}
  if(bytes.Length<4||bytes.Length>MaxBytes||bytes[0]!=0x50||bytes[1]!=0x4b||bytes[2]!=3||bytes[3]!=4)throw new IOException("Invalid Word ZIP.");
  using var stream=new MemoryStream(bytes,false);using var zip=new ZipArchive(stream,ZipArchiveMode.Read);
  if(zip.Entries.Count>64)throw new IOException("Too many Word package entries.");
  var found=new HashSet<string>(StringComparer.OrdinalIgnoreCase);long total=0,imageBytes=0,imagePixels=0,cleanImageBytes=0,retained=0;
  var cleanParts=new Dictionary<string,byte[]>(StringComparer.Ordinal);var images=new Dictionary<string,DecodedImage>(StringComparer.Ordinal);var xmlParts=new Dictionary<string,XDocument>(StringComparer.Ordinal);
  foreach(var entry in zip.Entries){
   var name=entry.FullName;if(!found.Add(name))throw new IOException("Duplicate Word package entry.");
   if(Directories.Contains(name)||name=="word/media/"){if(entry.Length!=0)throw new IOException("Invalid Word directory.");continue;}
   if((!Parts.Contains(name)&&!Media(name))||entry.Length>MaxExpanded||(total+=entry.Length)>MaxExpanded)throw new IOException("Unsupported or oversized Word package part.");
   if(Media(name)&&(entry.Length>ImageCodec.MaxInput||images.Count>=32||(imageBytes+=entry.Length)>8*1024*1024))throw new IOException("Word image byte/count budget exceeded.");
   using var input=entry.Open();using var content=new MemoryStream();var buffer=new byte[8192];int read;
   while((read=input.Read(buffer,0,buffer.Length))>0){if(content.Length+read>entry.Length||content.Length+read>MaxExpanded)throw new IOException("Word expansion exceeds declared bounds.");content.Write(buffer,0,read);}
   if(content.Length!=entry.Length)throw new IOException("Word part length mismatch.");
   if(Media(name)){
    var raw=content.ToArray();var info=ImageCodec.Inspect(raw);if(!info.IsPng||(imagePixels+=(long)info.Width*info.Height)>32000000)throw new IOException("Word image format/pixel budget exceeded.");
    var clean=ImageCodec.Decode(raw);if((cleanImageBytes+=clean.Png.Length)>8*1024*1024||(retained+=clean.Png.Length)>MaxExpanded)throw new IOException("Clean image budget exceeded.");images.Add(name,clean);cleanParts.Add(name,clean.Png);continue;
   }
   if((retained+=content.Length)>MaxExpanded)throw new IOException("Clean package budget exceeded.");cleanParts.Add(name,content.ToArray());
   var settings=new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=MaxExpanded,MaxCharactersFromEntities=0};
   content.Position=0;using(var bounded=XmlReader.Create(content,settings)){int nodes=0;while(bounded.Read()){if(bounded.Depth>128||++nodes>200000)throw new IOException("Word XML is too complex.");}}
   content.Position=0;using var reader=XmlReader.Create(content,settings);var xml=XDocument.Load(reader,LoadOptions.None);
   if(xml.Root==null)throw new IOException("Empty Word XML.");
   xmlParts.Add(name,xml);
   if(name.EndsWith(".rels",StringComparison.Ordinal)){ValidateRelationships(xml,name);continue;}
   if(name=="[Content_Types].xml"){ValidateContentTypes(xml);continue;}
   if(name.StartsWith("word/",StringComparison.Ordinal)){
    var expected=System.IO.Path.GetFileNameWithoutExtension(name);if(expected=="fontTable")expected="fonts";
    if(xml.Root.Name!=XName.Get(expected,W))throw new IOException("Unexpected Word root.");
    foreach(var e in xml.Root.DescendantsAndSelf()){
     if(e.Name==XName.Get("drawing",W)||e.Ancestors(XName.Get("drawing",W)).Any())continue;
     if(e.Name.NamespaceName!=W||!WordElements.Contains(e.Name.LocalName))throw new IOException("Active or unsupported Word content.");
     foreach(var a in e.Attributes())if(!a.IsNamespaceDeclaration&&a.Name.NamespaceName!=W&&a.Name.NamespaceName!=OfficeRel.TrimEnd('/')&&a.Name.NamespaceName!="http://www.w3.org/XML/1998/namespace"&&a.Name!=XName.Get("Ignorable","http://schemas.openxmlformats.org/markup-compatibility/2006")&&!(a.Name.NamespaceName=="http://schemas.microsoft.com/office/word/2012/wordml"&&new[]{"restartNumberingAfterBreak","tentative"}.Contains(a.Name.LocalName)))throw new IOException("Unsupported Word attribute.");
    }
   }else{
    // Properties are text-only metadata; reject nested markup from other namespaces.
    var allowed=new HashSet<string>{"http://schemas.openxmlformats.org/package/2006/metadata/core-properties","http://purl.org/dc/elements/1.1/","http://purl.org/dc/terms/","http://schemas.openxmlformats.org/officeDocument/2006/custom-properties","http://schemas.openxmlformats.org/officeDocument/2006/extended-properties","http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"};
    foreach(var e in xml.Root.DescendantsAndSelf())if(!allowed.Contains(e.Name.NamespaceName))throw new IOException("Unsupported Word metadata.");
   }
  }
  if(!Parts.IsSubsetOf(found))throw new IOException("Incomplete Word package.");
  ValidateImages(xmlParts,images);
  if(images.Count==0)return bytes;
  if(cleanParts.Values.Sum(x=>(long)x.Length)>MaxExpanded||images.Values.Sum(x=>(long)x.Png.Length)>8*1024*1024)throw new IOException("Clean Word image budget exceeded.");
  using var output=new BoundedOutput();using(var rebuilt=new ZipArchive(output,ZipArchiveMode.Create,true)){foreach(var part in cleanParts){using var dest=rebuilt.CreateEntry(part.Key,CompressionLevel.Optimal).Open();dest.Write(part.Value);}}
  if(output.Length>MaxBytes)throw new IOException("Clean Word export exceeds 8 MB.");return output.ToArray();
 }
 sealed class BoundedOutput:MemoryStream {
  void Check(int count){if(Position+count>MaxBytes)throw new IOException("Word ZIP exceeds 8 MB.");}
  public override void Write(byte[] buffer,int offset,int count){Check(count);base.Write(buffer,offset,count);}
  public override void Write(ReadOnlySpan<byte> buffer){Check(buffer.Length);base.Write(buffer);}
  public override void WriteByte(byte value){Check(1);base.WriteByte(value);}
 }
 static void ValidateRelationships(XDocument xml,string part){
  if(xml.Root!.Name!=XName.Get("Relationships",Rel))throw new IOException("Invalid relationship root.");
  var ids=new HashSet<string>(StringComparer.Ordinal);
  foreach(var e in xml.Root.Elements()){
   if(e.Name!=XName.Get("Relationship",Rel)||e.HasElements||e.Attributes().Any(a=>a.Name.NamespaceName!=""||!new[]{"Id","Type","Target","TargetMode"}.Contains(a.Name.LocalName)))throw new IOException("Invalid Word relationship.");
   string id=(string?)e.Attribute("Id")??"",type=(string?)e.Attribute("Type")??"",target=(string?)e.Attribute("Target")??"",mode=(string?)e.Attribute("TargetMode")??"";
   if(id.Length==0||!ids.Add(id))throw new IOException("Invalid relationship ID.");
   if(mode=="External"){
    if(type!=OfficeRel+"hyperlink"||part!="word/_rels/document.xml.rels"||target.Any(c=>char.IsControl(c)||char.IsWhiteSpace(c))||!Uri.TryCreate(target,UriKind.Absolute,out var uri)||!(uri.Scheme=="https"||uri.Scheme=="http"||uri.Scheme=="mailto"))throw new IOException("Unsafe external Word relationship.");
   }else{
    if(mode!=""&&mode!="Internal")throw new IOException("Unsupported relationship mode.");
    if(type==OfficeRel+"image"){if(part!="word/_rels/document.xml.rels"||!Media("word/"+target))throw new IOException("Unsafe image relationship.");continue;}
    string? expected=type=="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties"?"docProps/core.xml":type.StartsWith(OfficeRel,StringComparison.Ordinal)&&InternalTypes.TryGetValue(type[OfficeRel.Length..],out var p)?p:null;
    string resolved=part=="_rels/.rels"?target:"word/"+target;
    if(expected==null||resolved!=expected)throw new IOException("Unsafe internal Word relationship.");
   }
  }
 }
 static void ValidateImages(Dictionary<string,XDocument> docs,Dictionary<string,DecodedImage> images){
  var links=docs["word/_rels/document.xml.rels"].Root!.Elements().Where(e=>(string?)e.Attribute("Type")==OfficeRel+"image").ToDictionary(e=>(string)e.Attribute("Id")!,e=>"word/"+(string)e.Attribute("Target")!,StringComparer.Ordinal);
  var used=new HashSet<string>(StringComparer.Ordinal);int drawings=0;
  foreach(var part in docs)foreach(var drawing in part.Value.Descendants(XName.Get("drawing",W))){
   if(part.Key!="word/document.xml"||++drawings>32||drawing.Parent?.Name!=XName.Get("r",W))throw new IOException("Unsupported drawing placement/count.");
   var copy=new XElement(drawing);foreach(var attr in copy.DescendantsAndSelf().Attributes().Where(a=>a.IsNamespaceDeclaration).ToArray())attr.Remove();
   var blips=copy.Descendants(XName.Get("blip",A)).ToArray();if(blips.Length!=1)throw new IOException("Expected one image reference.");var embed=blips[0].Attribute(XName.Get("embed",OfficeRel.TrimEnd('/')))?.Value;
   if(embed==null||!links.TryGetValue(embed,out var target)||!images.TryGetValue(target,out var image))throw new IOException("Missing image relationship or media.");used.Add(embed);
   var scale=Math.Min(1,Math.Min(600.0/image.Width,800.0/image.Height));long cx=(long)Math.Max(1,Math.Floor(image.Width*scale+0.5))*9525,cy=(long)Math.Max(1,Math.Floor(image.Height*scale+0.5))*9525;
   var properties=copy.Descendants(XName.Get("docPr",WP)).ToArray();if(properties.Length!=1)throw new IOException("Expected one drawing property block.");var pr=properties[0];if(!uint.TryParse((string?)pr.Attribute("id"),out var id)||id==0)throw new IOException("Invalid drawing ID.");
   foreach(var key in new[]{"name","descr","title"}){var attr=pr.Attribute(key);if(attr==null||attr.Value.Length>4096)throw new IOException("Invalid drawing description.");attr.Value="";}pr.SetAttributeValue("id","1");
   var expected=XElement.Parse($"<w:drawing xmlns:w='{W}' xmlns:wp='{WP}' xmlns:a='{A}' xmlns:pic='{PIC}' xmlns:r='{OfficeRel.TrimEnd('/')}'><wp:inline distT='0' distB='0' distL='0' distR='0'><wp:extent cx='{cx}' cy='{cy}'/><wp:effectExtent t='0' r='0' b='0' l='0'/><wp:docPr id='1' name='' descr='' title=''/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect='1'/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri='{PIC}'><pic:pic><pic:nvPicPr><pic:cNvPr id='0' name='' descr=''/><pic:cNvPicPr><a:picLocks noChangeAspect='1' noChangeArrowheads='1'/></pic:cNvPicPr></pic:nvPicPr><pic:blipFill><a:blip r:embed='PLACEHOLDER' cstate='none'/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr bwMode='auto'><a:xfrm><a:off x='0' y='0'/><a:ext cx='{cx}' cy='{cy}'/></a:xfrm><a:prstGeom prst='rect'><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>");
   expected.Descendants(XName.Get("blip",A)).Single().SetAttributeValue(XName.Get("embed",OfficeRel.TrimEnd('/')),embed);foreach(var attr in expected.DescendantsAndSelf().Attributes().Where(a=>a.IsNamespaceDeclaration).ToArray())attr.Remove();
   if(!XNode.DeepEquals(copy,expected))throw new IOException("Unsupported drawing content, attributes or dimensions.");
  }
  if(used.Count!=links.Count||links.Values.Distinct(StringComparer.Ordinal).Count()!=images.Count||links.Values.Any(n=>!images.ContainsKey(n)))throw new IOException("Unreferenced image media/relationship.");
  var defaults=docs["[Content_Types].xml"].Root!.Elements().Where(e=>e.Name.LocalName=="Default").ToArray();
  if(defaults.GroupBy(e=>(string?)e.Attribute("Extension"),StringComparer.OrdinalIgnoreCase).Any(g=>g.Count()!=1))throw new IOException("Duplicate content type.");
  if(images.Count>0&&defaults.Count(e=>(string?)e.Attribute("Extension")=="png"&&(string?)e.Attribute("ContentType")=="image/png")!=1)throw new IOException("Missing PNG content type.");
 }
 static void ValidateContentTypes(XDocument xml){
  const string ns="http://schemas.openxmlformats.org/package/2006/content-types";
  if(xml.Root!.Name!=XName.Get("Types",ns))throw new IOException("Invalid Word content types.");
  var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
  foreach(var e in xml.Root.Elements()){
   string type=(string?)e.Attribute("ContentType")??"";
   if(e.Name.NamespaceName!=ns||e.HasElements||!new[]{"Default","Override"}.Contains(e.Name.LocalName)||!(type.StartsWith("application/vnd.openxmlformats-",StringComparison.Ordinal)||type=="application/xml"||new[]{"image/png","image/jpeg","image/bmp","image/gif","image/svg+xml"}.Contains(type))||type.Contains("macro",StringComparison.OrdinalIgnoreCase))throw new IOException("Unsupported Word content type.");
   if(e.Name.LocalName=="Override"&&!Parts.Contains(((string?)e.Attribute("PartName")??"").TrimStart('/')))throw new IOException("Unsupported Word override.");
   if(e.Name.LocalName=="Default"){
    var extension=(string?)e.Attribute("Extension")??"";
    string? expected=extension switch{"png"=>"image/png","jpeg" or "jpg"=>"image/jpeg","bmp"=>"image/bmp","gif"=>"image/gif","svg"=>"image/svg+xml","rels"=>"application/vnd.openxmlformats-package.relationships+xml","xml"=>"application/xml","odttf"=>"application/vnd.openxmlformats-officedocument.obfuscatedFont",_=>null};
    if(type!=expected||!seen.Add("extension:"+extension)||e.Attributes().Any(a=>a.Name.NamespaceName!=""||!new[]{"Extension","ContentType"}.Contains(a.Name.LocalName)))throw new IOException("Invalid default content type.");
   }else{
    var part=(string?)e.Attribute("PartName")??"";string? suffix=part switch{"/word/document.xml"=>"officedocument.wordprocessingml.document.main+xml","/word/styles.xml"=>"officedocument.wordprocessingml.styles+xml","/word/numbering.xml"=>"officedocument.wordprocessingml.numbering+xml","/word/footnotes.xml"=>"officedocument.wordprocessingml.footnotes+xml","/word/settings.xml"=>"officedocument.wordprocessingml.settings+xml","/word/comments.xml"=>"officedocument.wordprocessingml.comments+xml","/word/fontTable.xml"=>"officedocument.wordprocessingml.fontTable+xml","/docProps/core.xml"=>"package.core-properties+xml","/docProps/app.xml"=>"officedocument.extended-properties+xml","/docProps/custom.xml"=>"officedocument.custom-properties+xml",_=>null};
    if(suffix==null||type!="application/vnd.openxmlformats-"+suffix||!seen.Add("part:"+part)||e.Attributes().Any(a=>a.Name.NamespaceName!=""||!new[]{"PartName","ContentType"}.Contains(a.Name.LocalName)))throw new IOException("Invalid override content type.");
   }
  }
  if(seen.Count(x=>x.StartsWith("part:",StringComparison.Ordinal))!=10)throw new IOException("Incomplete content types.");
 }
}
