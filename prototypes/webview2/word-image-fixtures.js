'use strict';
const zlib=require('node:zlib'),JSZip=require('jszip');
function png(width=1,height=1,metadata='private-metadata'){
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}const head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([head,body,tail]);};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('tEXt',Buffer.from('Comment\0'+metadata)),chunk('IDAT',zlib.deflateSync(Buffer.alloc((width*4+1)*height))),chunk('IEND',Buffer.alloc(0))]);
}
module.exports=async function(){
 const bytes=await require('../../src/export-docx').markdownToDocx('![picture](a.png)',{resolveImage:()=>({data:png(),width:1,height:1})});const cases={};
 async function bad(name,edit){const z=await JSZip.loadAsync(bytes);await edit(z);cases[name]=await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'});}
 const media=Object.keys((await JSZip.loadAsync(bytes)).files).find(n=>n.endsWith('.png'));
 await bad('image-svg',z=>z.file('word/media/evil.svg','<svg/>'));
 await bad('image-case',async z=>z.file(media.toUpperCase(),await z.file(media).async('nodebuffer')));
 await bad('image-external',async z=>z.file('word/_rels/document.xml.rels',(await z.file('word/_rels/document.xml.rels').async('string')).replace(/Target="media\/[^"]+"/,'Target="https://example.com/image.png" TargetMode="External"')));
 await bad('image-missing-embed',async z=>z.file('word/document.xml',(await z.file('word/document.xml').async('string')).replace(/r:embed="[^"]+"/,'r:embed="missing"')));
 await bad('image-dimension',async z=>z.file('word/document.xml',(await z.file('word/document.xml').async('string')).replace(/cx="9525"/g,'cx="99999999"')));
 await bad('image-byte-limit',z=>z.file(media,Buffer.alloc(4*1024*1024+1)));
 await bad('image-pixel-total',z=>{z.file(media,png(4000,4000));for(let i=0;i<2;i++)z.file('word/media/'+String(i).repeat(40)+'.png',png(4000,4000));});
 await bad('image-count',z=>{for(let i=0;i<33;i++)z.file('word/media/'+i.toString(16).padStart(40,'0')+'.png',png());});
 await bad('image-corrupt',z=>z.file(media,Buffer.from('not a PNG')));
 await bad('image-byte-total',z=>{z.file(media,png(1,1,'x'.repeat(3*1024*1024)));for(let i=0;i<2;i++)z.file('word/media/'+String(i).repeat(40)+'.png',png(1,1,'x'.repeat(3*1024*1024)));});
 await bad('image-vml',async z=>z.file('word/document.xml',(await z.file('word/document.xml').async('string')).replace('<w:drawing>','<w:drawing><v:shape xmlns:v="urn:schemas-microsoft-com:vml"/>')));
 await bad('image-content-type',async z=>z.file('[Content_Types].xml',(await z.file('[Content_Types].xml').async('string')).replace('ContentType="image/png"','ContentType="image/svg+xml"')));
 return {valid:bytes,cases};
};
module.exports.png=png;
