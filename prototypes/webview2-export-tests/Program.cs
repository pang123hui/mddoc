using AngleSharp.Html.Parser;
using MdDocPrototype;
using System.Text;
int checks=0;
void Check(bool value,string name){if(!value)throw new Exception(name);checks++;}
ExportPage Clean(string html,string css=""){return ExportContent.BuildPage(html,css);}
void Safe(string input){
 var result=Clean(input,"</style><script>alert(1)</script>@import url(https://example.invalid/css);");
 var doc=new HtmlParser().ParseDocument(result.Html);var main=doc.QuerySelector("#mddoc-export")!;
 Check(main.QuerySelector("script,iframe,object,embed,meta,base,link,style,form,svg,math,template")==null,"active tags removed");
 Check(!main.QuerySelectorAll("*").Any(e=>e.Attributes.Any(a=>a.Name.StartsWith("on")||new[]{"href","srcset","style","id","name","formaction"}.Contains(a.Name))),"unsafe attributes removed");
 Check(!result.Html.Contains("example.invalid"),"attacker URLs absent");
}
foreach(var payload in new[]{
 "<math><annotation-xml encoding=\"text/html\"><img src=\"https://example.invalid\" onerror=\"alert(1)\"></annotation-xml></math>",
 "<p onclick='alert(1)'>中文 &amp; text</p><script>alert(1)</script>",
 "<meta http-equiv=refresh content='0;url=https://example.invalid'><base href='https://example.invalid'><p>safe</p>",
 "<a href='javascript:alert(1)' target='_blank'>link</a><iframe srcdoc='<script>x</script>'></iframe>",
 "<img src='https://example.invalid/image' onerror='alert(1)'>",
 "<img src='data:image/svg+xml,%3Csvg%20onload=alert(1)%3E'>",
 "<svg><foreignObject><iframe src='https://example.invalid'></iframe></foreignObject></svg>",
 "<math><mtext><table><mglyph><style><!--</style><img title='--><img src=https://example.invalid onerror=alert(1)>'>",
 "<form action='https://example.invalid'><input name='x'></form><template><script>alert(1)</script></template>",
 "<div style='background:url(https://example.invalid)'><p id='mddoc-export' name='x'>safe</p></div>",
 "<noscript><img src=https://example.invalid></noscript><p>&lt;script&gt; &quot;</p>",
 "<table><tr><td colspan=999999 style='position:fixed'>cell</td></tr></table>"
})Safe(payload);
var content=Clean("<h1>中文 标题 #</h1><p>A &amp; B</p><table><tr><td colspan='2'>单元格</td></tr></table><pre><code>const x = 1;</code></pre>");
var body=new HtmlParser().ParseDocument(content.Html);
Check(body.QuerySelector("h1")!.TextContent=="中文 标题 #","Chinese preserved");
Check(body.QuerySelector("td")!.GetAttribute("colspan")=="2","table span preserved");
Check(body.QuerySelector("code")!.TextContent=="const x = 1;","code preserved");
Check(body.QuerySelector("p")!.TextContent=="A & B","entities preserved");
var math=Clean("<span class='katex'><span>duplicate visual</span><math><annotation encoding='application/x-tex'>x^2 + y^2</annotation></math></span>");
Check(new HtmlParser().ParseDocument(math.Html).QuerySelector("code")!.TextContent=="x^2 + y^2","math source preserved");
Check(math.Warnings.Any(x=>x.Contains("Math")),"math loss explicitly warned");
var svg=Clean("<img alt='Mermaid chart' src='data:image/svg+xml,%3Csvg/%3E'>");
Check(svg.Html.Contains("Image omitted: Mermaid chart")&&svg.Warnings.Any(x=>x.Contains("Mermaid")),"diagram loss explicitly warned");
using(var bitmap=new System.Drawing.Bitmap(2,3)){
 using var stream=new MemoryStream();bitmap.Save(stream,System.Drawing.Imaging.ImageFormat.Png);
 var png=Clean("<img alt='&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;' src='data:image/png;base64,"+Convert.ToBase64String(stream.ToArray())+"'>");
 Check(new HtmlParser().ParseDocument(png.Html).QuerySelector("script")==null,"PNG alt cannot inject markup");
 Check(new HtmlParser().ParseDocument(png.Html).QuerySelector("img")?.GetAttribute("src")?.StartsWith("data:image/png;base64,")==true,"embedded PNG retained");
}
Check(Clean("<img src='data:image/png;base64,broken'>").Html.Contains("Image omitted"),"invalid PNG rejected");
void Reject(Action action,string name){try{action();}catch(IOException){checks++;return;}throw new Exception(name);}
Reject(()=>Clean(new string('x',8*1024*1024+1)),"input size");
Reject(()=>Clean(new string('中',3*1024*1024)),"UTF8 size");
Reject(()=>Clean(string.Concat(Enumerable.Repeat("<div>",150))+"x"+string.Concat(Enumerable.Repeat("</div>",150))),"depth");
Reject(()=>Clean(string.Concat(Enumerable.Repeat("<br>",100002))),"node count");
Reject(()=>Clean(new string('&',3*1024*1024)),"output amplification");
var missingMath=Clean("<span class='katex'><span class='katex-html'>x<span>2</span>+y<span>2</span>=z<span>2</span></span></span>");
Check(missingMath.Html.Contains("[Formula omitted: original TeX unavailable]"),"missing TeX has an honest placeholder");
Check(!missingMath.Html.Contains("x2+y2=z2"),"flattened formula is not misrepresented as source");
Check(missingMath.Warnings.Any(x=>x.Contains("original TeX was unavailable")),"missing TeX loss is explicitly warned");
var emptyMath=Clean("<span class='katex'><annotation encoding='application/x-tex'> </annotation><span>x2</span></span>");
Check(emptyMath.Html.Contains("[Formula omitted: original TeX unavailable]"),"empty TeX also gets placeholder");
Console.WriteLine($"Export content safety: {checks} checks passed.");
