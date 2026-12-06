"""Synthetic EXIF fixture/oracle. Independent explicit corner permutations, no host codec calls."""
import sys,os,json,io,base64,re,zipfile
from PIL import Image,ImageDraw
COLORS=[(230,20,20),(20,190,20),(20,20,230),(230,190,20)]
ORDERS={1:[0,1,2,3],2:[1,0,3,2],3:[3,2,1,0],4:[2,3,0,1],5:[0,2,1,3],6:[2,0,3,1],7:[3,1,2,0],8:[1,3,0,2]}
def signature(im):
 im=im.convert('RGB');w,h=im.size
 pts=[(w//4,h//4),(3*w//4,h//4),(w//4,3*h//4),(3*w//4,3*h//4)]
 return [min(range(4),key=lambda j:sum((im.getpixel(p)[k]-COLORS[j][k])**2 for k in range(3))) for p in pts]
def check(im,n):
 assert im.size==((96,64) if n<=4 else (64,96)),(n,im.size)
 got=signature(im);assert got==ORDERS[n],(n,got,ORDERS[n]);return {'orientation':n,'width':im.width,'height':im.height,'corners':got}
def fixtures(p):
 os.makedirs(p,exist_ok=True);im=Image.new('RGB',(96,64));d=ImageDraw.Draw(im)
 for box,color in zip([(0,0,47,31),(48,0,95,31),(0,32,47,63),(48,32,95,63)],COLORS):d.rectangle(box,fill=color)
 for n in range(1,9):
  ex=Image.Exif();ex[274]=n;im.save(os.path.join(p,f'orientation-{n}.jpg'),quality=98,subsampling=0,exif=ex)
 # Cross-check the independent fixed permutation with Pillow's separate EXIF implementation.
 from PIL import ImageOps
 return [check(ImageOps.exif_transpose(Image.open(os.path.join(p,f'orientation-{n}.jpg'))),n) for n in range(1,9)]
def exports(p):
 import fitz
 result={};html=open(os.path.join(p,'orientation.html'),encoding='utf-8').read();hs=[Image.open(io.BytesIO(base64.b64decode(x))) for x in re.findall(r'data:image/png;base64,([A-Za-z0-9+/=]+)',html)]
 result['html']=[check(im,n) for im,n in zip(hs,[6,8])];assert len(hs)==2
 z=zipfile.ZipFile(os.path.join(p,'orientation.docx'));ims=[Image.open(io.BytesIO(z.read(x))) for x in z.namelist() if x.startswith('word/media/')];assert len(ims)==2
 assert sorted(tuple(signature(im)) for im in ims)==sorted(tuple(ORDERS[n]) for n in [6,8]);result['docx']=[check(im,6 if signature(im)==ORDERS[6] else 8) for im in ims]
 pdf=fitz.open(os.path.join(p,'orientation.pdf'));pdfims=[]
 for page in pdf:
  for item in page.get_images():
   data=pdf.extract_image(item[0]);im=Image.open(io.BytesIO(data['image']))
   if im.size==(64,96):pdfims.append(im)
 assert {tuple(signature(im)) for im in pdfims}>={tuple(ORDERS[6]),tuple(ORDERS[8])};result['pdfEmbedded']=[check(im,6 if signature(im)==ORDERS[6] else 8) for im in pdfims]
 # Raster export: color-containing row bands locate the two images; assess four quadrants.
 def raster(im):
  im=im.convert('RGB');pix=im.load();rows=[]
  for y in range(im.height):
   xs=[x for x in range(im.width) if max(pix[x,y])-min(pix[x,y])>100 and min(pix[x,y])<70]
   if xs:rows.append((y,min(xs),max(xs)))
  bands=[]
  for row in rows:
   if not bands or row[0]>bands[-1][-1][0]+1:bands.append([])
   bands[-1].append(row)
  found=[]
  for band in bands:
   if len(band)<40:continue
   box=(min(x[1] for x in band),band[0][0],max(x[2] for x in band)+1,band[-1][0]+1);crop=im.crop(box);found.append({'box':box,'corners':signature(crop)})
  assert [x['corners'] for x in found]==[ORDERS[6],ORDERS[8]],found
  return found
 result['pngRaster']=raster(Image.open(os.path.join(p,'orientation.png')))
 pix=pdf[0].get_pixmap(matrix=fitz.Matrix(2,2));pix.save(os.path.join(p,'orientation-pdf-review.png'));result['pdfRaster']=raster(Image.frombytes('RGB',(pix.width,pix.height),pix.samples));return result
if __name__=='__main__':
 mode,p=sys.argv[1:3]
 if mode=='fixtures':r=fixtures(p)
 elif mode=='check':r=check(Image.open(p),int(sys.argv[3]))
 elif mode=='exports':r=exports(p)
 print(json.dumps(r))
