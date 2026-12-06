using System.Buffers.Binary;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO.Compression;
using System.Runtime.InteropServices;
using MdDocPrototype;

static class Tests
{
 static int passed;
 static void Check(bool ok,string message){if(!ok)throw new Exception(message);}
 static void Test(string name,Action action){action();Console.WriteLine("PASS "+name);passed++;}
 static void Reject(byte[] bytes){try{ImageCodec.Decode(bytes);}catch(IOException){return;}throw new Exception("Expected rejection");}
 static uint Crc(ReadOnlySpan<byte> bytes){uint c=0xffffffff;foreach(byte v in bytes){c^=v;for(int i=0;i<8;i++)c=(c>>1)^((c&1)!=0?0xedb88320u:0);}return ~c;}
 static byte[] Chunk(string name,byte[] data){var b=new byte[data.Length+12];BinaryPrimitives.WriteInt32BigEndian(b,data.Length);System.Text.Encoding.ASCII.GetBytes(name).CopyTo(b,4);data.CopyTo(b,8);BinaryPrimitives.WriteUInt32BigEndian(b.AsSpan(b.Length-4),Crc(b.AsSpan(4,b.Length-8)));return b;}
 static byte[] Png(int width=2,int height=2,byte filter=0,bool trailingRow=false,byte interlace=0)
 {
  var header=new byte[13];BinaryPrimitives.WriteInt32BigEndian(header,width);BinaryPrimitives.WriteInt32BigEndian(header.AsSpan(4),height);header[8]=8;header[9]=6;header[12]=interlace;
  byte[] pixels=width is >0 and <=16 && height is >0 and <=16?new byte[height*(width*4+1)+(trailingRow?1:0)]:new byte[1];
  if(width is >0 and <=16 && height is >0 and <=16)for(int r=0;r<height;r++)pixels[r*(width*4+1)]=filter;
    if(interlace==1 && width is >0 and <=16 && height is >0 and <=16){int total=0;foreach(var pass in new[]{(0,0,8,8),(4,0,8,8),(0,4,4,8),(2,0,4,4),(0,2,2,4),(1,0,2,2),(0,1,1,2)}){int pw=width<=pass.Item1?0:(width-pass.Item1+pass.Item3-1)/pass.Item3,ph=height<=pass.Item2?0:(height-pass.Item2+pass.Item4-1)/pass.Item4;if(pw>0&&ph>0)total+=(pw*4+1)*ph;}pixels=new byte[total];}
  using var compressed=new MemoryStream();using(var z=new ZLibStream(compressed,CompressionLevel.SmallestSize,true))z.Write(pixels);
  return new byte[]{137,80,78,71,13,10,26,10}.Concat(Chunk("IHDR",header)).Concat(Chunk("IDAT",compressed.ToArray())).Concat(Chunk("IEND",Array.Empty<byte>())).ToArray();
 }
 static byte[] MakeJpeg(){using var b=new Bitmap(16,12);using(var g=Graphics.FromImage(b))g.Clear(Color.DarkRed);using var m=new MemoryStream();b.Save(m,ImageFormat.Jpeg);return m.ToArray();}
 static byte[] InsertPng(byte[] png,string name,byte[] data)=>png[..33].Concat(Chunk(name,data)).Concat(png[33..]).ToArray();
 static byte[] JpegSegment(byte marker,byte[] payload){var b=new byte[payload.Length+4];b[0]=255;b[1]=marker;BinaryPrimitives.WriteUInt16BigEndian(b.AsSpan(2),(ushort)(payload.Length+2));payload.CopyTo(b,4);return b;}
 static byte[] Exif(ushort orientation){var b=new byte[32];"Exif\0\0"u8.CopyTo(b);b[6]=b[7]=(byte)'I';b[8]=42;b[10]=8;b[14]=1;b[16]=0x12;b[17]=1;b[18]=3;b[20]=1;BinaryPrimitives.WriteUInt16LittleEndian(b.AsSpan(24),orientation);return b;}
 [DllImport("user32.dll")]static extern uint GetGuiResources(IntPtr process,uint flags);
 static void Main()
 {
  var png=Png();var jpg=MakeJpeg();
  Test("valid PNG roundtrip",()=>{var r=ImageCodec.Decode(png);Check(r.Width==2&&r.Height==2&&r.Png.Length<=ImageCodec.MaxOutput,"dimensions");ImageCodec.Decode(r.Png);});
  Test("valid JPEG converted to PNG",()=>{var r=ImageCodec.Decode(jpg);Check(r.Width==16&&r.Height==12,"dimensions");Check(ImageCodec.Inspect(r.Png).IsPng,"format");});
  Test("Inspect dimensions without bitmap",()=>{var i=ImageCodec.Inspect(jpg);Check(i.Width==16&&!i.IsPng,"inspect");});
  Test("unknown format SVG GIF rejected",()=>{Reject("<svg xmlns='http://www.w3.org/2000/svg'/>"u8.ToArray());Reject("GIF89a\0\0"u8.ToArray());});
  Test("null short oversized rejected",()=>{Reject(null!);Reject(new byte[7]);Reject(new byte[ImageCodec.MaxInput+1]);});
  Test("PNG CRC corruption",()=>{var b=(byte[])png.Clone();b[29]^=1;Reject(b);});
  Test("PNG chunk oversized/truncated",()=>{var b=(byte[])png.Clone();b[8]=0x7f;Reject(b);Reject(png[..^1]);});
  Test("PNG trailing data and missing IEND",()=>{Reject(png.Concat(new byte[]{0}).ToArray());Reject(png[..^12]);});
  Test("PNG zero edge pixel bombs",()=>{Reject(Png(0,2));Reject(Png(4097,1));Reject(Png(4096,4096));Reject(Png(int.MaxValue,2));});
  Test("PNG invalid filter/decompressed size",()=>{Reject(Png(filter:5));Reject(Png(trailingRow:true));});
  Test("PNG duplicate IHDR/unknown critical",()=>{Reject(png[..33].Concat(png[8..]).ToArray());Reject(InsertPng(png,"ABCD",new byte[]{1}));});
  Test("PNG APNG markers and EXIF rejected",()=>{foreach(var type in new[]{"acTL","fcTL","fdAT","eXIf"})Reject(InsertPng(png,type,new byte[8]));});
  Test("PNG malformed palette and transparency",()=>{Reject(InsertPng(png,"PLTE",new byte[2]));Reject(InsertPng(png,"tRNS",new byte[1]));});
  Test("PNG ancillary metadata removed",()=>{var r=ImageCodec.Decode(InsertPng(png,"tEXt","secret\0metadata"u8.ToArray()));Check(!System.Text.Encoding.ASCII.GetString(r.Png).Contains("secret"),"metadata retained");});
  Test("PNG compressed checksum corruption with valid chunk CRC",()=>{int n=BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(33));var data=png.AsSpan(41,n).ToArray();data[^1]^=1;Reject(png[..33].Concat(Chunk("IDAT",data)).Concat(png[(45+n)..]).ToArray());});
  Test("JPEG missing/trailing EOI",()=>{Reject(jpg[..^2]);Reject(jpg.Concat(new byte[]{0}).ToArray());});
  Test("JPEG segment overflow/zero length",()=>{var b=(byte[])jpg.Clone();b[4]=255;b[5]=255;Reject(b);b=(byte[])jpg.Clone();b[4]=0;b[5]=1;Reject(b);});
  Test("JPEG missing entropy",()=>{Reject(new byte[]{255,216,255,217});});
  Test("JPEG dimensions bomb",()=>{var b=(byte[])jpg.Clone();for(int i=2;i<b.Length-10;i++)if(b[i]==255&&b[i+1]==192){b[i+7]=0x20;b[i+8]=0;break;}Reject(b);});
  Test("JPEG EXIF orientation1 stripped",()=>{var b=jpg[..2].Concat(JpegSegment(0xe1,Exif(1))).Concat(jpg[2..]).ToArray();var r=ImageCodec.Decode(b);Check(!System.Text.Encoding.ASCII.GetString(r.Png).Contains("Exif"),"EXIF retained");});
  Test("JPEG EXIF invalid rejected",()=>{foreach(ushort o in new ushort[]{0,9,65535})Reject(jpg[..2].Concat(JpegSegment(0xe1,Exif(o))).Concat(jpg[2..]).ToArray());Reject(jpg[..2].Concat(JpegSegment(0xe1,"Exif\0\0"u8.ToArray())).Concat(jpg[2..]).ToArray());});
  Test("JPEG EXIF all eight orientations normalize non-square corners",()=>{
   using var fixture=new Bitmap(80,48);using(var g=Graphics.FromImage(fixture)){g.FillRectangle(Brushes.Red,0,0,40,24);g.FillRectangle(Brushes.Lime,40,0,40,24);g.FillRectangle(Brushes.Blue,0,24,40,24);g.FillRectangle(Brushes.Yellow,40,24,40,24);}
   using var encoded=new MemoryStream();fixture.Save(encoded,ImageFormat.Jpeg);var raw=encoded.ToArray();
   // Expected output TL,TR,BL,BR, independently specified from TIFF orientation.
   int[][] corners={new[]{0,1,2,3},new[]{1,0,3,2},new[]{3,2,1,0},new[]{2,3,0,1},new[]{0,2,1,3},new[]{2,0,3,1},new[]{3,1,2,0},new[]{1,3,0,2}};
   Color[] colors={Color.Red,Color.Lime,Color.Blue,Color.Yellow};
   for(ushort o=1;o<=8;o++){
    var bytes=raw[..2].Concat(JpegSegment(0xe1,Exif(o))).Concat(raw[2..]).ToArray();var r=ImageCodec.Decode(bytes);
    Check(r.Width==(o>=5?48:80)&&r.Height==(o>=5?80:48),$"orientation {o} dimensions");
    using var stream=new MemoryStream(r.Png);using var actual=new Bitmap(stream);
    var points=new[]{new Point(8,8),new Point(r.Width-9,8),new Point(8,r.Height-9),new Point(r.Width-9,r.Height-9)};
    for(int n=0;n<4;n++){var got=actual.GetPixel(points[n].X,points[n].Y);var want=colors[corners[o-1][n]];Check(Math.Abs(got.R-want.R)<25&&Math.Abs(got.G-want.G)<25&&Math.Abs(got.B-want.B)<25,$"orientation {o} corner {n}");}
    Check(!actual.PropertyIdList.Contains(0x112),"output orientation metadata retained");
    var again=ImageCodec.Decode(r.Png);Check(again.Width==r.Width&&again.Height==r.Height,"second rotation");
   }
  });
  Test("JPEG duplicate EXIF segments same or conflicting rejected",()=>{foreach(ushort o in new ushort[]{1,6})Reject(jpg[..2].Concat(JpegSegment(0xe1,Exif(1))).Concat(JpegSegment(0xe1,Exif(o))).Concat(jpg[2..]).ToArray());});
  Test("JPEG EXIF big endian and absent orientation",()=>{
   var e=Exif(6);e[6]=e[7]=(byte)'M';e[8]=0;e[9]=42;e[10]=e[11]=e[12]=0;e[13]=8;e[14]=0;e[15]=1;
   e[16]=1;e[17]=0x12;e[18]=0;e[19]=3;e[20]=e[21]=e[22]=0;e[23]=1;e[24]=0;e[25]=6;
   var r=ImageCodec.Decode(jpg[..2].Concat(JpegSegment(0xe1,e)).Concat(jpg[2..]).ToArray());Check(r.Width==12&&r.Height==16,"big endian rotation");
   e=Exif(1);e[16]=0;e[17]=1;Check(ImageCodec.Inspect(jpg[..2].Concat(JpegSegment(0xe1,e)).Concat(jpg[2..]).ToArray()).Orientation==1,"absent orientation");
  });
  Test("JPEG EXIF malformed fields and duplicate tags rejected",()=>{
   foreach(int offset in new[]{18,20,10}){var e=Exif(1);e[offset]=0;Reject(jpg[..2].Concat(JpegSegment(0xe1,e)).Concat(jpg[2..]).ToArray());}
   foreach(ushort o in new ushort[]{1,8}){var e=Exif(1);var duplicate=new byte[44];e[..28].CopyTo(duplicate,0);e.AsSpan(16,12).CopyTo(duplicate.AsSpan(28));duplicate[14]=2;BinaryPrimitives.WriteUInt16LittleEndian(duplicate.AsSpan(36),o);Reject(jpg[..2].Concat(JpegSegment(0xe1,duplicate)).Concat(jpg[2..]).ToArray());}
  });
  Test("JPEG multi-picture rejected",()=>Reject(jpg[..2].Concat(JpegSegment(0xe2,"MPF\0data"u8.ToArray())).Concat(jpg[2..]).ToArray()));
  Test("output stream cap applies before allocation",()=>{using var stream=new ImageCodec.LimitedMemoryStream(16);stream.Write(new byte[16]);bool rejected=false;try{stream.WriteByte(1);}catch(IOException){rejected=true;}Check(rejected&&stream.Length==16,"output bound");rejected=false;try{stream.SetLength(17);}catch(IOException){rejected=true;}Check(rejected,"setlength bound");});
  Test("output and input budgets agree",()=>Check(ImageCodec.MaxOutput==ImageCodec.MaxInput,"reopen limit"));
  Test("repeated decode releases GDI handles",()=>{for(int i=0;i<4;i++)ImageCodec.Decode(jpg);uint before=GetGuiResources(System.Diagnostics.Process.GetCurrentProcess().Handle,0);for(int i=0;i<100;i++){ImageCodec.Decode(jpg);ImageCodec.Decode(png);}uint after=GetGuiResources(System.Diagnostics.Process.GetCurrentProcess().Handle,0);Check(after<=before+2,$"GDI handles {before}->{after}");});
  Test("valid Adam7 PNG",()=>{var r=ImageCodec.Decode(Png(9,7,interlace:1));Check(r.Width==9&&r.Height==7,"Adam7 dimensions");});
  Test("JPEG invalid DHT DQT and DRI",()=>{foreach(var item in new[]{(0xc4,new byte[17]),(0xdb,new byte[65]),(0xdd,new byte[1])})Reject(jpg[..2].Concat(JpegSegment((byte)item.Item1,item.Item2)).Concat(jpg[2..]).ToArray());});
  Test("native encoder output budget",()=>{
   using var bitmap=new Bitmap(1200,1200,PixelFormat.Format24bppRgb);var locked=bitmap.LockBits(new Rectangle(0,0,1200,1200),ImageLockMode.WriteOnly,PixelFormat.Format24bppRgb);
   try{byte[] pixels=new byte[locked.Stride*locked.Height];new Random(12345).NextBytes(pixels);Marshal.Copy(pixels,0,locked.Scan0,pixels.Length);}finally{bitmap.UnlockBits(locked);}
   using var encoded=new MemoryStream();bitmap.Save(encoded,ImageFormat.Jpeg);Check(encoded.Length<ImageCodec.MaxInput,"fixture input too large");
   // Random JPEG pixels produce a much larger lossless PNG. Native Stream writes
   // must trip the 4-MiB cap, not return a file that the protocol cannot reopen.
   Reject(encoded.ToArray());
  });
  Console.WriteLine($"{passed} image codec tests passed.");
 }
}