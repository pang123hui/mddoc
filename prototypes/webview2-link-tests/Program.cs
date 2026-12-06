using MdDocPrototype;
static class Tests
{
 static int passed;
 static void Check(bool ok,string reason){if(!ok)throw new Exception(reason);}
 static void Test(string name,Action run){run();passed++;Console.WriteLine("PASS "+name);}
 static ApprovedExternalLink Accept(string value)=>ExternalLinkPolicy.Validate(value);
 static void Reject(string value){try{Accept(value);}catch(IOException){return;}throw new Exception("Unexpectedly allowed: "+value);}
 static void Main()
 {
  Test("canonical HTTP and HTTPS",()=>{Check(Accept("HTTP://Example.COM").Url=="http://example.com/","http normalization");Check(Accept("https://example.com/a?b=c#d").Url=="https://example.com/a?b=c#d","url");});
  Test("same canonical URL for display and launch",()=>{var r=Accept("HTTPS://EXAMPLE.com:443/a/../b");Check(r.Url=="https://example.com/b"&&r.Host=="example.com","canonical");Check(Accept(r.Url)==r,"idempotence");});
  Test("nondefault and default ports",()=>{Check(Accept("https://example.com:8443/").Url=="https://example.com:8443/","nondefault");Check(Accept("http://example.com:80/").Url=="http://example.com/","default");Check(Accept("https://example.com:00443/").Url=="https://example.com/","leading zeros");});
  Test("port boundaries",()=>{Accept("https://example.com:1/");Accept("https://example.com:65535/");foreach(var p in new[]{"0","65536","-1","+80","80x","","000443"})Reject("https://example.com:"+p+"/");});
  Test("Unicode host visibly punycoded",()=>{var r=Accept("https://例子.测试/文档");Check(r.Host=="xn--fsqu00a.xn--0zwm56d","IDN");Check(r.Url.StartsWith("https://"+r.Host+"/%"),"escaped Unicode path");Check(Accept(r.Url)==r,"IDN idempotence");});
  Test("IDN lookalike visibly punycoded",()=>Check(Accept("https://раypal.com/").Host.StartsWith("xn--"),"lookalike must not display as Unicode"));
  Test("canonical IPv4",()=>{Check(Accept("http://127.0.0.1:8080/").Host=="127.0.0.1","ipv4");foreach(var h in new[]{"127.1","2130706433","0x7f000001","0177.0.0.1","127.000.0.1"})Reject("http://"+h+"/");});
  Test("canonical IPv6",()=>{Check(Accept("https://[2001:0DB8:0:0:0:0:0:1]:8443/").Url=="https://[2001:db8::1]:8443/","IPv6");Accept("http://[::1]/");Accept("http://[::ffff:192.0.2.1]/");});
  Test("IPv6 zone and malformed authority",()=>{foreach(var s in new[]{"http://[fe80::1%25eth0]/","http://[::1","http://::1/","http://[::1]evil/","http://[::1]:/","http://[]/"})Reject(s);});
  Test("userinfo always refused",()=>{foreach(var s in new[]{"https://user@example.com/","https://user:pass@example.com/","https://@example.com/","https://good.example@evil.example/"})Reject(s);});
  Test("encoded authority refused",()=>{foreach(var h in new[]{"%65xample.com","example%2ecom","example.com%40evil.com","%31%32%37.0.0.1"})Reject("https://"+h+"/");});
  Test("bad DNS labels",()=>{foreach(var h in new[]{"-bad.com","bad-.com","bad..com",".com","bad_name.com",new string('a',64)+".com"})Reject("https://"+h+"/");});
  Test("localhost trailing dot and private hosts explicitly allowed",()=>{Accept("http://localhost/");Accept("http://192.168.1.2/");Check(Accept("https://EXAMPLE.com./").Host=="example.com.","trailing DNS dot");});
  Test("only absolute http https",()=>{foreach(var s in new[]{"file:///C:/a","javascript:alert(1)","data:text/html,x","blob:https://example.com/x","mddoc://app/index.html","mailto:a@example.com","ftp://example.com","custom://example.com","//example.com","/a","example.com","http:example.com","https:/example.com","https:///example.com"})Reject(s);});
  Test("empty and missing hosts",()=>{foreach(var s in new[]{"","http://","https://?a","https://#a","https:///"})Reject(s);Reject(null!);});
  Test("raw whitespace and controls refused",()=>{foreach(char c in new[]{' ','\t','\r','\n','\0','\u007f','\u0085','\u00a0','\u2028','\u2029'}){Reject("https://example.com/a"+c+"b");Reject(c+"https://example.com/");}});
  Test("raw format direction controls refused",()=>{foreach(char c in new[]{'\u202e','\u202d','\u2066','\u2069','\u200b','\ufeff'})Reject("https://example.com/a"+c+"b");});
  Test("raw shell and separator ambiguity refused",()=>{foreach(char c in new[]{'\\','"','<','>','`'})Reject("https://example.com/a"+c+"b");Reject("https:\\example.com");});
  Test("malformed percent and UTF8 refused",()=>{foreach(var suffix in new[]{"%","%0","%GG","%80","%C0%AF","%ED%A0%80","%F4%90%80%80","%E4x%B8%AD"})Reject("https://example.com/"+suffix);});
  Test("all escaped ASCII controls refused",()=>{for(int i=0;i<32;i++)Reject("https://example.com/%"+i.ToString("X2"));Reject("https://example.com/%7f");Reject("https://example.com/?q=%0D%0aX");});
  Test("escaped Unicode direction controls refused",()=>{foreach(var s in new[]{"%E2%80%AE","%E2%81%A6","%EF%BB%BF","%C2%85","%C2%A0","%E2%80%A8"})Reject("https://example.com/"+s);});
  Test("escaped backslash refused",()=>Reject("https://example.com/%5csecret"));
  Test("escaped ordinary space and Unicode permitted",()=>{Check(Accept("https://example.com/a%20b?q=x%20y#z%20w").Url.Contains("%20"),"spaces remain escaped");Accept("https://example.com/%E4%B8%AD");Accept("https://example.com/😀");});
  Test("escaped reserved chars stay in URL not executable args",()=>{Accept("https://example.com/a%22b?q=%26%7C%3B");Accept("https://example.com/?q='hello'");});
  Test("double encoded controls are not decoded twice",()=>{var r=Accept("https://example.com/%250A");Check(r.Url.EndsWith("/%250A"),"literal nested escape");});
  Test("unpaired surrogate refused",()=>{Reject("https://example.com/\ud800");Reject("https://example.com/\udc00");});
  Test("length boundary and encoded expansion",()=>{string prefix="https://example.com/";Accept(prefix+new string('a',4096-prefix.Length));Reject(prefix+new string('a',4097-prefix.Length));Reject(prefix+new string('中',1000));});
  Test("empty query and fragment preserved",()=>{Check(Accept("https://example.com/?#").Url=="https://example.com/?#","empty query/fragment");});
  Test("dot paths canonical display reflects launch",()=>{var r=Accept("https://example.com/a/../b/./c");Check(r.Url=="https://example.com/b/c","dot normalization");});
  Test("accepted canonical samples are idempotent",()=>{foreach(var s in new[]{"http://localhost:8000/a","https://[::1]/a?b#c","https://例子.测试/文档","https://example.com/%2F?q=%25","https://example.com./"}){var r=Accept(s);Check(Accept(r.Url)==r,"idempotence "+s);}});
  Test("random invalid input never escapes policy exception",()=>{var random=new Random(709);for(int i=0;i<10000;i++){string suffix=new(Enumerable.Range(0,random.Next(1,70)).Select(_=>(char)random.Next(0,256)).ToArray());try{var r=Accept((i%2==0?"https://":"https://example.com/")+suffix);Check(r.Url.Length<=4096,"length");Check(Accept(r.Url)==r,"canonical stability");}catch(IOException){}}});
  Console.WriteLine($"{passed} external link policy tests passed. No browser/network/GUI was used.");
 }
}