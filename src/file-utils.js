'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const MAX_DOCUMENT = 12 * 1024 * 1024;
function hash(data) { return crypto.createHash('sha256').update(data).digest('hex'); }
function inside(root, target) { const rel = path.relative(root, target); return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel)); }
function decodeDocument(buffer) {
  if (buffer.length > MAX_DOCUMENT) throw new Error('文档超过 12 MB，请使用适合超大文件的编辑器。');
  if (buffer.includes(0)) throw new Error('仅支持 UTF-8 文本文件，请先将文件转为 UTF-8。');
  const text = new TextDecoder('utf-8', {fatal:true}).decode(buffer);
  return {text, bom: buffer[0] === 239 && buffer[1] === 187 && buffer[2] === 191, eol: text.includes('\r\n') ? '\r\n' : '\n'};
}
function encodeDocument(text, {bom=false,eol='\n'}={}) { return Buffer.from((bom?'\ufeff':'') + text.replace(/\r?\n/g,eol),'utf8'); }
function imagePath(root, relative) {
  if (!root || typeof relative !== 'string' || relative.length > 4096) throw new Error('图片路径无效。');
  let decoded = decodeURIComponent(relative);
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(decoded) || /^[/\\]/.test(decoded) || decoded.includes('\0') || decoded.includes(':')) throw new Error('仅允许文档目录内的相对图片路径。');
  const target = path.resolve(root, decoded);
  if (!inside(root,target) || !/\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(target)) throw new Error('图片不在允许的目录内或格式不受支持。');
  const realRoot = fs.realpathSync(root), realTarget = fs.realpathSync(target);
  if (!inside(realRoot,realTarget)) throw new Error('不允许通过链接访问目录之外的文件。');
  if (fs.statSync(realTarget).size > 24*1024*1024) throw new Error('图片超过 24 MB。');
  return realTarget;
}
function atomicWrite(file, bytes, backup=false) {
  const temp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const bakTemp = backup ? `${file}.bak.${crypto.randomBytes(6).toString('hex')}.tmp` : null;
  let renamed = false, bakRenamed = false;
  try {
    fs.writeFileSync(temp,bytes,{flag:'wx'});
    if(backup && fs.existsSync(file)) {
      fs.copyFileSync(file,bakTemp,fs.constants.COPYFILE_EXCL);
      fs.renameSync(bakTemp,file+'.bak');
      bakRenamed = true;
    }
    fs.renameSync(temp,file);
    renamed = true;
  } finally {
    if(!renamed) {
      try { fs.unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') console.error('Temp cleanup:', error.message); }
    }
    if(bakTemp && !bakRenamed) {
      try { fs.unlinkSync(bakTemp); } catch (error) { if (error.code !== 'ENOENT') console.error('Backup temp cleanup:', error.message); }
    }
  }
}
async function atomicWriteAsync(file, bytes, { shouldAbort } = {}) {
  const temp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  let renamed = false;
  try {
    await fs.promises.writeFile(temp, bytes, { flag: 'wx' });
    if (shouldAbort?.()) return false;
    await fs.promises.rename(temp, file);
    renamed = true;
    return true;
  } finally {
    if (!renamed) {
      try { await fs.promises.unlink(temp); } catch (error) { if (error.code !== 'ENOENT') console.error('Temp cleanup:', error.message); }
    }
  }
}
module.exports={hash,inside,decodeDocument,encodeDocument,imagePath,atomicWrite,atomicWriteAsync,MAX_DOCUMENT};

