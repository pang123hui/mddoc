using System.Buffers.Binary;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO.Compression;
using System.Runtime.InteropServices;

namespace MdDocPrototype;
internal sealed record DecodedImage(byte[] Png, int Width, int Height);
internal readonly record struct ImageInfo(int Width, int Height, bool IsPng, int Orientation=1);

// Untrusted bytes never choose a filesystem path. This stage supports static PNG and
// baseline/progressive JPEG only. Structural validation is not a JPEG entropy proof:
// GDI+ can tolerate some corrupt compressed data. Never describe this as a forensic validator.
internal static class ImageCodec
{
 internal const int MaxInput=4*1024*1024, MaxOutput=4*1024*1024, MaxDimension=4096;
 internal const long MaxPixels=16000000;
 static readonly byte[] PngSignature={137,80,78,71,13,10,26,10};
 internal static ImageInfo Inspect(byte[] input)
 {
  if(input==null || input.Length<8 || input.Length>MaxInput)throw Bad("Image input must be 1 byte to 4 MiB.");
  if(input.AsSpan(0,8).SequenceEqual(PngSignature))return InspectPng(input);
  if(input[0]==0xff && input[1]==0xd8)return InspectJpeg(input);
  throw Bad("Only static PNG and JPEG images are supported in this stage.");
 }
 internal static DecodedImage Decode(byte[] input)
 {
  var info=Inspect(input);
  try
  {
   using var source=new MemoryStream(StripMetadata(input,info.IsPng),false);
   using var decoded=Image.FromStream(source,false,true);
   if(decoded.Width!=info.Width || decoded.Height!=info.Height)throw Bad("Decoded image dimensions differ from its header.");
   if(decoded.RawFormat.Guid!=(info.IsPng?ImageFormat.Png:ImageFormat.Jpeg).Guid)throw Bad("Decoded image format differs from its signature.");
   foreach(var dimension in decoded.FrameDimensionsList)
    if(decoded.GetFrameCount(new FrameDimension(dimension))!=1)throw Bad("Multi-frame images are not supported.");
   // A new bitmap, not Image.Save on the untrusted source, removes source metadata.
   using var clean=new Bitmap(info.Width,info.Height,PixelFormat.Format32bppArgb);
   using(var graphics=Graphics.FromImage(clean))
   {
    graphics.CompositingMode=System.Drawing.Drawing2D.CompositingMode.SourceCopy;
    graphics.DrawImage(decoded,new Rectangle(0,0,info.Width,info.Height),0,0,info.Width,info.Height,GraphicsUnit.Pixel);
   }
   // Transform only the newly drawn, metadata-free bitmap. EXIF is never passed
   // to the native decoder, so it cannot apply an implicit second rotation.
   clean.RotateFlip(info.Orientation switch {
    1=>RotateFlipType.RotateNoneFlipNone,2=>RotateFlipType.RotateNoneFlipX,
    3=>RotateFlipType.Rotate180FlipNone,4=>RotateFlipType.Rotate180FlipX,
    5=>RotateFlipType.Rotate90FlipX,6=>RotateFlipType.Rotate90FlipNone,
    7=>RotateFlipType.Rotate270FlipX,8=>RotateFlipType.Rotate270FlipNone,
    _=>throw Bad("Invalid EXIF orientation.")});
   Dimensions(clean.Width,clean.Height);
   using var output=new LimitedMemoryStream(MaxOutput);
   clean.Save(output,ImageFormat.Png);
   return new DecodedImage(output.ToArray(),clean.Width,clean.Height);
  }
  catch(Exception error) when(error is ArgumentException or ExternalException or OutOfMemoryException)
  {throw new IOException("Image decoding or bounded PNG encoding failed.",error);}
 }
 static IOException Bad(string message)=>new(message);
 static void Dimensions(int width,int height)
 {
  if(width<1 || height<1 || width>MaxDimension || height>MaxDimension || (long)width*height>MaxPixels)
   throw Bad("Image exceeds the 4096-pixel edge or 16-million-pixel limit.");
 }
 static uint U32(ReadOnlySpan<byte> data)=>BinaryPrimitives.ReadUInt32BigEndian(data);
 static int U16(ReadOnlySpan<byte> data)=>BinaryPrimitives.ReadUInt16BigEndian(data);
 static uint Crc(ReadOnlySpan<byte> data)
 {
  uint crc=0xffffffff;
  foreach(byte value in data){crc^=value;for(int bit=0;bit<8;bit++)crc=(crc>>1)^((crc&1)!=0?0xedb88320u:0);}
  return ~crc;
 }
 static ImageInfo InspectPng(byte[] input)
 {
  int pos=8,width=0,height=0,depth=0,color=0,interlace=0,channels=0,paletteEntries=0;
  bool header=false,palette=false,idat=false,idatEnded=false,ended=false,transparency=false;
  using var compressed=new MemoryStream();
  while(pos<input.Length)
  {
   if(input.Length-pos<12)throw Bad("Truncated PNG chunk.");
   uint length=U32(input.AsSpan(pos,4));
   if(length>(uint)(input.Length-pos-12))throw Bad("Invalid PNG chunk length.");
   int n=(int)length;var type=input.AsSpan(pos+4,4);var data=input.AsSpan(pos+8,n);
   foreach(byte letter in type)if(letter is not (>=65 and <=90) and not (>=97 and <=122))throw Bad("Invalid PNG chunk type.");
   if((type[2]&32)!=0)throw Bad("Invalid PNG reserved chunk bit.");
   if(Crc(input.AsSpan(pos+4,n+4))!=U32(input.AsSpan(pos+8+n,4)))throw Bad("PNG chunk CRC mismatch.");
   string name=System.Text.Encoding.ASCII.GetString(type);
   if(!header && name!="IHDR")throw Bad("PNG must start with IHDR.");
   if(idat && name!="IDAT")idatEnded=true;
   switch(name)
   {
    case "IHDR":
     if(header || n!=13)throw Bad("Invalid/duplicate PNG IHDR.");
     uint w=U32(data),h=U32(data[4..]);
     if(w>int.MaxValue || h>int.MaxValue)throw Bad("Invalid PNG dimensions.");
     width=(int)w;height=(int)h;Dimensions(width,height);depth=data[8];color=data[9];interlace=data[12];
     bool valid=color switch {0=>depth is 1 or 2 or 4 or 8 or 16,2=>depth is 8 or 16,3=>depth is 1 or 2 or 4 or 8,4 or 6=>depth is 8 or 16,_=>false};
     if(!valid || data[10]!=0 || data[11]!=0 || interlace>1)throw Bad("Unsupported PNG header.");
     channels=color switch{0 or 3=>1,2=>3,4=>2,6=>4,_=>0};header=true;break;
    case "PLTE":
     if(palette || idat || transparency || color is 0 or 4 || n==0 || n%3!=0 || n>768)throw Bad("Invalid PNG palette.");
     paletteEntries=n/3;if(color==3 && paletteEntries>(1<<depth))throw Bad("PNG palette exceeds bit depth.");palette=true;break;
    case "tRNS":
     if(transparency || idat || color is 4 or 6 || (color==0 && n!=2) || (color==2 && n!=6) || (color==3 && (!palette || n<1 || n>paletteEntries)))throw Bad("Invalid PNG transparency.");
     transparency=true;break;
    case "IDAT":
     if(idatEnded || (color==3 && !palette))throw Bad("Invalid PNG image-data order.");
     compressed.Write(data);idat=true;break;
    case "IEND":
     if(n!=0 || !idat || pos+12!=input.Length)throw Bad("Invalid PNG ending or trailing bytes.");ended=true;break;
    case "acTL":case "fcTL":case "fdAT":throw Bad("Animated PNG is not supported.");
    case "eXIf":throw Bad("PNG EXIF is not supported yet. Export an orientation-normalized image first.");
    default:
     if((type[0]&32)==0)throw Bad("Unknown critical PNG chunk.");
     // Ancillary metadata is discarded on re-encoding; never decompress text/ICC here.
     break;
   }
   pos+=n+12;if(ended)break;
  }
  if(!ended || compressed.Length<6)throw Bad("PNG is missing image data or IEND.");
  var zipped=compressed.ToArray();
  if((zipped[0]&15)!=8 || (zipped[0]>>4)>7 || ((zipped[0]<<8)|zipped[1])%31!=0 || (zipped[1]&32)!=0)throw Bad("Invalid PNG zlib header.");
  // Bound decompression by exact scanline geometry, including Adam7 passes. Validate
  // filter bytes and Adler32 as well: GDI+ alone tolerates some damaged containers.
  uint a=1,b=0;long count=0;
  using var payload=new MemoryStream(zipped,2,zipped.Length-6,false);
  using var inflate=new DeflateStream(payload,CompressionMode.Decompress);
  byte[] row=new byte[32769];
  void Pass(int x,int y,int dx,int dy)
  {
   int pw=width<=x?0:(width-x+dx-1)/dx,ph=height<=y?0:(height-y+dy-1)/dy;
   if(pw==0 || ph==0)return;
   int bytes=checked((pw*channels*depth+7)/8+1);
   for(int r=0;r<ph;r++)
   {
    int read=0;while(read<bytes){int got=inflate.Read(row,read,bytes-read);if(got==0)throw Bad("Truncated PNG scanlines.");read+=got;}
    if(row[0]>4)throw Bad("Invalid PNG filter byte.");
    for(int i=0;i<bytes;i++){a=(a+row[i])%65521;b=(b+a)%65521;}count+=bytes;
   }
  }
  if(interlace==0)Pass(0,0,1,1);
  else {Pass(0,0,8,8);Pass(4,0,8,8);Pass(0,4,4,8);Pass(2,0,4,4);Pass(0,2,2,4);Pass(1,0,2,2);Pass(0,1,1,2);}
  if(count==0 || inflate.ReadByte()!=-1 || ((b<<16)|a)!=U32(zipped.AsSpan(zipped.Length-4)))throw Bad("PNG decompressed size or checksum mismatch.");
  return new ImageInfo(width,height,true);
 }
 static ImageInfo InspectJpeg(byte[] input)
 {
  int pos=2,width=0,height=0,components=0,scans=0,orientation=1;bool exifSeen=false;byte frameMarker=0;bool frame=false,ended=false;
  var componentIds=new HashSet<byte>();
  while(pos<input.Length)
  {
   if(input[pos++]!=0xff)throw Bad("JPEG marker expected.");
   while(pos<input.Length && input[pos]==0xff)pos++;
   if(pos>=input.Length)throw Bad("Truncated JPEG marker.");
   byte marker=input[pos++];
   if(marker==0xd9){if(!frame || scans==0 || pos!=input.Length)throw Bad("Invalid JPEG ending or trailing bytes.");ended=true;break;}
   if(marker is 0 or 0xd8 or >=0xd0 and <=0xd7 or 0x01)throw Bad("Unexpected JPEG standalone marker.");
   if(input.Length-pos<2)throw Bad("Truncated JPEG segment length.");
   int length=U16(input.AsSpan(pos,2));if(length<2 || length>input.Length-pos)throw Bad("Invalid JPEG segment length.");
   var segment=input.AsSpan(pos+2,length-2);pos+=length;
   if(marker is 0xc0 or 0xc2)
   {
    if(frame || segment.Length<6 || segment[0]!=8)throw Bad("Unsupported JPEG frame.");
    height=U16(segment[1..]);width=U16(segment[3..]);Dimensions(width,height);components=segment[5];
    if(components is not (1 or 3) || segment.Length!=6+components*3)throw Bad("Only grayscale or three-component JPEG is supported.");
    for(int i=0;i<components;i++){int offset=6+i*3;byte sampling=segment[offset+1];if(!componentIds.Add(segment[offset]) || (sampling>>4) is <1 or >4 || (sampling&15) is <1 or >4 || segment[offset+2]>3)throw Bad("Invalid JPEG component.");}
    frame=true;frameMarker=marker;
   }
   else if(marker is >=0xc0 and <=0xcf && marker is not (0xc4 or 0xc8 or 0xcc))throw Bad("Only baseline/progressive JPEG is supported.");
   else if(marker==0xc8 || marker==0xcc || marker==0xdc)throw Bad("Unsupported JPEG coding mode.");
   else if(marker==0xdb)CheckQuantization(segment);
   else if(marker==0xc4)CheckHuffman(segment);
   else if(marker==0xdd && segment.Length!=2)throw Bad("Invalid JPEG restart interval.");
   else if(marker==0xe1 && segment.StartsWith("Exif\0\0"u8)){if(exifSeen)throw Bad("Duplicate EXIF metadata is ambiguous.");exifSeen=true;orientation=CheckExif(segment[6..]);}
   else if(marker==0xe2 && segment.StartsWith("MPF\0"u8))throw Bad("Multi-picture JPEG is not supported.");
   else if(marker==0xe0 && segment.StartsWith("JFIF\0"u8))
   {if(segment.Length<14 || segment.Length!=14+3*segment[12]*segment[13])throw Bad("Invalid JFIF metadata.");}
   else if(marker==0xee && segment.StartsWith("Adobe"u8))
   {if(segment.Length!=12 || segment[11]>1)throw Bad("Unsupported Adobe JPEG color transform.");}
   else if(marker==0xda)
   {
    if(!frame || segment.Length<4)throw Bad("JPEG scan precedes frame.");
    int ns=segment[0];if(ns<1 || ns>components || segment.Length!=4+2*ns)throw Bad("Invalid JPEG scan header.");
    var ids=new HashSet<byte>();for(int i=0;i<ns;i++){byte id=segment[1+2*i],tables=segment[2+2*i];if(!componentIds.Contains(id)||!ids.Add(id)||(tables>>4)>3||(tables&15)>3)throw Bad("Invalid JPEG scan component.");}
    if(segment[^3]>63 || segment[^2]>63 || (segment[^1]>>4)>13 || (segment[^1]&15)>13)throw Bad("Invalid JPEG scan parameters.");
    int ss=segment[^3],se=segment[^2],ah=segment[^1]>>4,al=segment[^1]&15;
    if(frameMarker==0xc0 && (ss!=0 || se!=63 || ah!=0 || al!=0))throw Bad("Invalid baseline JPEG scan parameters.");
    if(frameMarker==0xc2 && (ss>se || (ss==0 && se!=0) || (ss!=0 && ns!=1) || (ah!=0 && ah!=al+1)))throw Bad("Invalid progressive JPEG scan parameters.");
    int entropy=0;
    while(pos<input.Length)
    {
     if(input[pos]!=0xff){entropy++;pos++;continue;}
     int start=pos++;while(pos<input.Length && input[pos]==0xff)pos++;
     if(pos>=input.Length)throw Bad("Truncated JPEG entropy marker.");
     byte code=input[pos];
     if(code==0){if(pos!=start+1)throw Bad("Invalid JPEG byte stuffing.");entropy++;pos++;continue;}
     if(code is >=0xd0 and <=0xd7){pos++;continue;}
     pos=start;break;
    }
    if(entropy==0)throw Bad("Empty JPEG entropy data.");scans++;if(scans>256)throw Bad("Too many JPEG scans.");
   }
   else if(marker is not (0xc4 or 0xdb or 0xdd or 0xfe) && marker is not (>=0xe0 and <=0xef))throw Bad("Unsupported JPEG marker.");
  }
  if(!ended)throw Bad("JPEG is missing EOI.");return new ImageInfo(width,height,false,orientation);
 }
 static void CheckQuantization(ReadOnlySpan<byte> data)
 {
  if(data.Length==0)throw Bad("Empty JPEG quantization table.");
  while(data.Length>0)
  {
   int precision=data[0]>>4,id=data[0]&15;data=data[1..];
   if(precision>1 || id>3 || data.Length<64*(precision+1))throw Bad("Invalid JPEG quantization table.");
   int size=64*(precision+1);
   for(int i=0;i<size;i+=precision+1)if((precision==0?data[i]:U16(data[i..]))==0)throw Bad("Zero JPEG quantization coefficient.");
   data=data[size..];
  }
 }
 static void CheckHuffman(ReadOnlySpan<byte> data)
 {
  if(data.Length==0)throw Bad("Empty JPEG Huffman table.");
  while(data.Length>0)
  {
   if(data.Length<17 || (data[0]>>4)>1 || (data[0]&15)>3)throw Bad("Invalid JPEG Huffman table header.");
   int symbols=0,available=1;
   for(int i=1;i<=16;i++){available=available*2-data[i];symbols+=data[i];if(available<0)throw Bad("Oversubscribed JPEG Huffman tree.");}
   if(symbols==0 || symbols>256 || available==0 || data.Length<17+symbols)throw Bad("Invalid JPEG Huffman symbols.");
   data=data[(17+symbols)..];
  }
 }
 static byte[] StripMetadata(byte[] input,bool png)
 {
  // Do not let the native decoder inflate arbitrary ICC/text/EXIF metadata.
  using var output=new MemoryStream(input.Length);
  if(png)
  {
   output.Write(input,0,8);int pos=8;
   while(pos<input.Length){int size=checked((int)U32(input.AsSpan(pos))+12);string type=System.Text.Encoding.ASCII.GetString(input,pos+4,4);if(type is "IHDR" or "PLTE" or "tRNS" or "IDAT" or "IEND")output.Write(input,pos,size);pos+=size;}
  }
  else
  {
   output.Write(input,0,2);int pos=2;
   while(pos<input.Length)
   {
    int start=pos++;while(input[pos]==255)pos++;byte marker=input[pos++];
    if(marker==0xd9){output.Write(input,start,pos-start);break;}
    int length=U16(input.AsSpan(pos));pos+=length;
    if(marker is not (>=0xe0 and <=0xef) && marker!=0xfe)output.Write(input,start,pos-start);
    else if(marker==0xee && input.AsSpan(pos-length+2,length-2).StartsWith("Adobe"u8))output.Write(input,start,pos-start);
    else if(marker==0xe0 && input.AsSpan(pos-length+2,length-2).StartsWith("JFIF\0"u8))
    {
     // Keep the color-space indicator, discard the embedded thumbnail.
     output.Write(new byte[]{255,224,0,16});var jfif=input.AsSpan(pos-length+2,14).ToArray();jfif[12]=jfif[13]=0;output.Write(jfif);
    }
    if(marker==0xda)
    {
     int entropyStart=pos;
     while(pos<input.Length)
     {
      if(input[pos]!=255){pos++;continue;}
      int prefix=pos++;while(input[pos]==255)pos++;byte code=input[pos];
      if(code==0 || code is >=0xd0 and <=0xd7){pos++;continue;}
      pos=prefix;break;
     }
     output.Write(input,entropyStart,pos-entropyStart);
    }
   }
  }
  return output.ToArray();
 }
 static int CheckExif(ReadOnlySpan<byte> tiff)
 {
  if(tiff.Length<8)throw Bad("Truncated EXIF header.");
  bool little=tiff[0]==(byte)'I'&&tiff[1]==(byte)'I';
  if(!little && !(tiff[0]==(byte)'M'&&tiff[1]==(byte)'M'))throw Bad("Invalid EXIF byte order.");
  static ushort R16(ReadOnlySpan<byte> v,bool le)=>le?BinaryPrimitives.ReadUInt16LittleEndian(v):BinaryPrimitives.ReadUInt16BigEndian(v);
  static uint R32(ReadOnlySpan<byte> v,bool le)=>le?BinaryPrimitives.ReadUInt32LittleEndian(v):BinaryPrimitives.ReadUInt32BigEndian(v);
  if(R16(tiff[2..],little)!=42)throw Bad("Invalid EXIF TIFF header.");
  uint offset=R32(tiff[4..],little);if(offset<8 || offset>(uint)(tiff.Length-2))throw Bad("Invalid EXIF directory offset.");
  int start=(int)offset;int entries=R16(tiff[start..],little);
  if((long)start+2+entries*12+4>tiff.Length)throw Bad("Truncated EXIF directory.");
  bool orientation=false;int value=1;
  for(int i=0;i<entries;i++)
  {
   var entry=tiff.Slice(start+2+i*12,12);
   if(R16(entry,little)!=0x112)continue;
   if(orientation || R16(entry[2..],little)!=3 || R32(entry[4..],little)!=1 || R16(entry[8..],little) is <1 or >8)
    throw Bad("Invalid or duplicate EXIF orientation.");
   orientation=true;value=R16(entry[8..],little);
  }
  return value;
 }
 // GDI+ writes through Stream; enforce the cap while writing, not after allocation.
 internal sealed class LimitedMemoryStream:MemoryStream
 {
  readonly int limit;
  internal LimitedMemoryStream(int limit){if(limit<0)throw new ArgumentOutOfRangeException(nameof(limit));this.limit=limit;}
  void Check(int count){if(count<0 || Position>limit-count)throw Bad("Encoded PNG exceeds the output budget.");}
  public override void Write(byte[] buffer,int offset,int count){Check(count);base.Write(buffer,offset,count);}
  public override void Write(ReadOnlySpan<byte> buffer){Check(buffer.Length);base.Write(buffer);}
  public override void WriteByte(byte value){Check(1);base.WriteByte(value);}
  public override void SetLength(long value){if(value>limit)throw Bad("Encoded PNG exceeds the output budget.");base.SetLength(value);}
 }
}