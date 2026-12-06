using System.Text;
using MdDocPrototype;
int passed=0; const int M=12*1024*1024; const long S=24*1024*1024;
void Check(bool ok,string name){if(!ok)throw new Exception(name);Console.WriteLine("PASS "+name);passed++;}
void Reject(string text,string eol,bool bom,long other,string contains){try{DocumentEncoding.Prepare(text,eol,bom,other,S);throw new Exception("Accepted invalid budget");}catch(IOException e){Check(e.Message.Contains(contains),contains);}}
var lf=DocumentEncoding.Prepare("a\r\nb\rc\n", "LF", false,0,S);Check(lf.Text=="a\nb\nc\n"&&Encoding.UTF8.GetString(lf.Bytes)==lf.Text,"LF normalization");
var cr=DocumentEncoding.Prepare("a\nb\r\nc\r", "CRLF",true,0,S);Check(cr.Text=="a\r\nb\r\nc\r\n"&&cr.Bytes.Take(3).SequenceEqual(new byte[]{239,187,191}),"CRLF BOM preserved");
var exact=DocumentEncoding.Prepare(new string('a',M),"LF",false,0,S);Check(exact.Bytes.Length==M,"LF exact file limit");
Reject(new string('a',M),"LF",true,0,"12 MiB");
Check(DocumentEncoding.Prepare(new string('a',M-3),"LF",true,0,S).Bytes.Length==M,"BOM exact file limit");
Reject(new string('a',M-2),"LF",true,0,"12 MiB");
Check(DocumentEncoding.Prepare(new string('\n',M/2),"CRLF",false,0,S).Bytes.Length==M,"CRLF exact file limit");
Reject(new string('\n',M/2+1),"CRLF",false,0,"12 MiB");
Check(DocumentEncoding.Prepare(new string('\n',(M-4)/2)+"x","CRLF",true,0,S).Bytes.Length==M,"CRLF BOM exact file limit");
Check(DocumentEncoding.Prepare(new string('中',M/3),"LF",false,0,S).Bytes.Length==M,"multibyte exact file limit");
Reject(new string('中',M/3)+"x","LF",false,0,"12 MiB");
Check(DocumentEncoding.Prepare("x\n","CRLF",true,S-3,S).Bytes.Length==6,"session excludes BOM includes CRLF");
Reject("x\n","CRLF",true,S-2,"24 MiB");
Reject("A\ud800B","LF",false,0,"invalid UTF-16");
Reject("A\udc00B","LF",false,0,"invalid UTF-16");
Check(DocumentEncoding.Prepare("A😀B","LF",false,0,S).Bytes.Length==6,"valid surrogate pair");
Check(DocumentEncoding.Prepare("","CRLF",true,S,S).Bytes.Length==3,"empty BOM draft");
var again=DocumentEncoding.Prepare(cr.Text,"CRLF",true,0,S);Check(again.Bytes.SequenceEqual(cr.Bytes),"repeat encoding idempotent");

Check(DocumentEncoding.ReadBounded(new MemoryStream(new byte[M])).Length==M,"read exact limit");
Check(DocumentEncoding.ReadBounded(new MemoryStream()).Length==0,"read empty");
void ReadReject(Stream stream,string label){try{DocumentEncoding.ReadBounded(stream);throw new Exception("Unexpected read success");}catch(IOException){Check(true,label);}}
ReadReject(new MemoryStream(new byte[M+1]),"read over limit before allocation");
ReadReject(new ChangingStream(new byte[8],4),"growth during read rejected");
ReadReject(new ChangingStream(new byte[4],8),"shrink during read rejected");
var scratch=Path.Combine(AppContext.BaseDirectory,"read-sharing-fixture.tmp");
File.WriteAllText(scratch,"synthetic");
try{using var input=new FileStream(scratch,FileMode.Open,FileAccess.Read,FileShare.Read);bool denied=false;try{using var writer=new FileStream(scratch,FileMode.Open,FileAccess.Write,FileShare.ReadWrite);}catch(IOException){denied=true;}Check(denied,"Windows concurrent writer denied while reading");Check(Encoding.UTF8.GetString(DocumentEncoding.ReadBounded(input))=="synthetic","shared read unchanged");}finally{File.Delete(scratch);}
Console.WriteLine($"{passed} document encoding tests passed.");

sealed class ChangingStream:MemoryStream
{
 readonly long declared;bool started;
 internal ChangingStream(byte[] bytes,long declared):base(bytes){this.declared=declared;}
 public override long Length=>started?base.Length:declared;
 public override int Read(byte[] buffer,int offset,int count){started=true;return base.Read(buffer,offset,count);}
}
