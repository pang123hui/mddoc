'use strict';
// A bounded, independent snapshot. Never save, rename, or rewrite the source document.
const fs = require('node:fs');
const path = require('node:path');
const {inside, imagePath, encodeDocument, MAX_DOCUMENT, hash} = require('./file-utils');
const MAX_IMAGES = 256, MAX_TOTAL = 128 * 1024 * 1024;
// WHATWG URL preprocessing happens before URL decoding. Encoded filename spaces
// remain significant; literal HTML attribute whitespace does not name a file.
const urlInput = value => value.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g,'').replace(/[\t\r\n]/g,'');

function imageReferences(text) {
  const MarkdownIt = require('markdown-it');
  const {Parser} = require('htmlparser2');
  const md = require('./ui/callout-markdown').install(new MarkdownIt({html: true, linkify: false}));
  // Collect dangerous schemes too, so they cannot silently produce an incomplete copy.
  md.validateLink = () => true;
  const refs = [], remote = new Set();
  function add(value) {
    if (!value) return;
    value = urlInput(value);
    if (!value) return;
    if (/^(?:https?:\/\/|\/\/)/i.test(value)) {remote.add(value); return;}
    if (/^data:image\//i.test(value)) return; // Already embedded in the unchanged Markdown.
    refs.push(value);
    if (refs.length > 10000) throw Error('图片引用超过 10000 处，请拆分文档后重试。');
  }
  // HTML tokens share parser state: <script>, comments, and quoted attributes can
  // span tokens/lines. Markdown code tokens are never passed to this parser.
  let ignored = 0;
  const blocked = new Set(['script','style','textarea','pre','code','iframe','object','template','noscript']);
  const html = new Parser({
    onopentag(name, attrs) {
      if (blocked.has(name)) ignored++;
      if (!ignored && (name === 'picture' || name === 'source' || name === 'img' && Object.hasOwn(attrs,'srcset'))) throw Error('暂不支持复制 picture、source 或 srcset 图片引用，请改用 Markdown 图片或 HTML img[src]。');
      if (!ignored && name === 'img') add(attrs.src);
    },
    onclosetag(name) {if (blocked.has(name) && ignored) ignored--;}
  }, {decodeEntities: true});
  function walk(tokens) {
    for (const token of tokens) {
      if (token.type === 'image' && !ignored) add(token.attrGet('src'));
      else if (token.type === 'html_inline' || token.type === 'html_block') html.write(token.content);
      else if (token.children) walk(token.children);
    }
  }
  walk(md.parse(text, {})); html.end();
  return {refs, remoteCount: remote.size};
}

function relativeImage(src) {
  // URL fragments/queries are not filename bytes; percent-encoded #/? are.
  const raw = urlInput(src).split(/[?#]/, 1)[0];
  let decoded;
  try {decoded = decodeURIComponent(raw);} catch {throw Error('图片路径含有无效的 URL 编码。');}
  if (!decoded || /[\x00-\x1f<>:"|?*]/.test(decoded) || /^[\\/]/.test(decoded)) throw Error('仅允许文档目录内的相对图片路径。');
  const parts = decoded.split(/[\\/]/);
  if (parts.some(p => !p || p === '..' || /[. ]$/.test(p) && p !== '.' || /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(p))) throw Error('图片路径含有不安全的目录或 Windows 文件名。');
  return parts.filter(p => p !== '.').join(path.sep);
}

const identity = s => ({dev: s.dev, ino: s.ino, birthtimeMs: s.birthtimeMs});
const sameIdentity = (a,b) => a.dev === b.dev && a.ino === b.ino && a.birthtimeMs === b.birthtimeMs;
function regularTree(root, relative) {
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    const s = fs.lstatSync(current);
    if (s.isSymbolicLink() || s.nlink > 1 && s.isFile()) throw Error('不能复制符号链接、目录链接或硬链接图片。');
    if (current === path.join(root, relative) ? !s.isFile() : !s.isDirectory()) throw Error('图片必须是普通文件，不能是目录。');
  }
}
function readStable(file, limit) {
  const fd = fs.openSync(file, 'r');
  try {
    const before = fs.fstatSync(fd);
    if (!before.isFile() || before.nlink > 1 || before.size > limit) throw Error('图片不是普通文件或超过复制大小限制。');
    // Bounded even if another process grows the file while it is being read.
    const bytes = Buffer.alloc(before.size); let offset = 0;
    while (offset < bytes.length) {const n = fs.readSync(fd, bytes, offset, bytes.length-offset, offset); if (!n) break; offset += n;}
    const after = fs.fstatSync(fd), atPath = fs.lstatSync(file);
    if (offset !== bytes.length || !sameIdentity(before,after) || !sameIdentity(before,atPath) || atPath.isSymbolicLink() || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) throw Error('图片在复制时发生改变，请重试。');
    return {bytes, stat: after};
  } finally {fs.closeSync(fd);}
}

function prepareCopy(document) {
  if (typeof document.text !== 'string' || Buffer.byteLength(document.text) > MAX_DOCUMENT) throw Error('文档超过 12 MB。');
  const {refs, remoteCount} = imageReferences(document.text);
  if (refs.length && !document.path) throw Error('文档尚未保存，无法确定本地图片位置。请先保存文档。');
  const root = document.path ? fs.realpathSync(path.dirname(document.path)) : null;
  const name = document.path ? path.basename(document.path) : '未命名.md';
  const markdown = encodeDocument(document.text, document);
  if (markdown.length > MAX_DOCUMENT) throw Error('文档超过 12 MB。');
  const images = [], seen = new Map(); let total = markdown.length;
  for (const src of refs) {
    try {
    const relative = relativeImage(src), key = relative.toLowerCase();
    if (seen.has(key)) {
      if (seen.get(key) !== relative) throw Error('图片引用存在大小写不同的同名路径，请统一路径后再复制。');
      continue;
    }
    if (images.length >= MAX_IMAGES) throw Error('每次最多复制 256 张不同的本地图片。');
    regularTree(root, relative);
    // Encode once here because imagePath owns decoding. Never double-decode a filename.
    const file = imagePath(root, relative.split(path.sep).map(encodeURIComponent).join('/'));
    const remaining = Math.min(24*1024*1024, MAX_TOTAL-total);
    const data = readStable(file, remaining);
    regularTree(root, relative);
    total += data.bytes.length;
    images.push({relative, file, ...data}); seen.set(key, relative);
    } catch (error) {
      const reason = {ENOENT:'图片或所在文件夹不存在',EACCES:'没有读取图片的权限',EPERM:'没有读取图片的权限',EISDIR:'图片路径指向文件夹',ENOTDIR:'图片的父路径不是文件夹'}[error.code] || error.message;
      throw Error('无法复制本地图片“'+src+'”：'+reason+'。请检查图片引用后重试。',{cause:error});
    }
  }
  return {root, name, markdown, images, remoteCount, total};
}

// Disposal is supplied by Electron's recoverable trash API, never recursive rm.
// Tests may supply an isolated quarantine rename and deterministic fault injection.
async function writeCopy(plan, parent, {trash, checkpoint = () => {}} = {}) {
  if (typeof trash !== 'function') throw Error('复制回滚服务不可用。');
  if (!path.isAbsolute(parent) || /^\\\\/.test(parent)) throw Error('请选择本机文件夹。');
  const parentStat = fs.lstatSync(parent), realParent = fs.realpathSync(parent);
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink() || path.resolve(parent).toLowerCase() !== realParent.toLowerCase()) throw Error('目标不能是目录链接。');
  const directory = path.join(realParent, path.parse(plan.name).name + '-副本');
  if (plan.root && (inside(plan.root,directory) || inside(directory,plan.root))) throw Error('副本目录不能与原文档目录互相包含，请选择其他位置。');
  const owned = new Map(); let created = false;
  function verifyParent() {
    if (!sameIdentity(parentStat,fs.lstatSync(realParent)) || fs.realpathSync(realParent).toLowerCase() !== realParent.toLowerCase()) throw Error('目标文件夹在复制时发生改变。');
  }
  function verifyParents(file) {
    verifyParent();
    let p = path.dirname(file);
    while (inside(directory,p)) {
      const s = fs.lstatSync(p), expected = owned.get(p);
      if (!expected || s.isSymbolicLink() || !s.isDirectory() || !sameIdentity(s,expected.stat)) throw Error('副本目录在复制时发生改变。');
      if (p === directory) break; p = path.dirname(p);
    }
  }
  function mkdir(folder) {
    if (owned.has(folder)) return;
    if (folder !== directory) {mkdir(path.dirname(folder));verifyParents(folder);} else verifyParent();
    fs.mkdirSync(folder);
    if (folder === directory) created = true;
    owned.set(folder,{stat:identity(fs.lstatSync(folder)),directory:true});
  }
  function write(relative, bytes) {
    const file = path.join(directory,relative); mkdir(path.dirname(file)); verifyParents(file);
    const fd = fs.openSync(file,'wx');
    owned.set(file,{stat:identity(fs.fstatSync(fd)),directory:false,hash:hash(Buffer.alloc(0))});
    try {fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);owned.get(file).hash=hash(bytes);} finally {fs.closeSync(fd);}
    checkpoint('written',file);
  }
  function verifyOwned() {
    verifyParents(path.join(directory,'sentinel'));
    const visit = folder => {
      for (const entry of fs.readdirSync(folder)) {
        const file = path.join(folder,entry), expected = owned.get(file), s = fs.lstatSync(file);
        if (!expected || s.isSymbolicLink() || !sameIdentity(s,expected.stat) || s.isDirectory() !== expected.directory) throw Error('副本目录包含其他程序创建或修改的内容。');
        if (s.isDirectory()) visit(file);
        else if (expected.hash && (s.nlink !== 1 || s.size > MAX_TOTAL || hash(fs.readFileSync(file)) !== expected.hash)) throw Error('副本文件在复制时被修改。');
      }
    };
    visit(directory);
    for (const file of owned.keys()) if (!fs.existsSync(file)) throw Error('副本文件在复制时被移除。');
  }
  try {
    checkpoint('prepared');
    mkdir(directory);
    checkpoint('created',directory);
    for (const image of plan.images) {
      regularTree(plan.root,image.relative);
      const current = readStable(image.file,24*1024*1024);
      if (!sameIdentity(current.stat,image.stat) || !current.bytes.equals(image.bytes)) throw Error('原图片在复制时发生改变，请重试。');
      write(image.relative,image.bytes);
    }
    write(plan.name,plan.markdown);
    checkpoint('complete',directory); verifyOwned();
    return {directory, documentPath:path.join(directory,plan.name), imageCount:plan.images.length, remoteCount:plan.remoteCount};
  } catch (error) {
    if (!created) throw Error(error.code === 'EEXIST' ? '同名副本文件夹已存在，未覆盖任何内容。请另选位置或先重命名已有副本。' : error.message);
    try {verifyOwned();await trash(directory);} catch {
      throw Error('复制未完成；为保护文件，未清理有变动或无法回收的副本目录：'+directory+'。原因：'+error.message);
    }
    throw Error('复制未完成，新建的副本已移至回收站；原文档保持不变。原因：'+error.message);
  }
}
module.exports = {imageReferences, relativeImage, prepareCopy, writeCopy, MAX_IMAGES, MAX_TOTAL};
