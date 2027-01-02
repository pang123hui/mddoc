'use strict';

const DEFAULT_EXPORT_TIMEOUT_MS = 60000;

/**
 * Creates the isolated document export service (DOCX, HTML, PDF, and PNG).
 * PDF/PNG rendering runs inside a dedicated scriptless, non-persistent Electron session.
 */
function createExportService(deps) {
  const {
    session,
    BrowserWindow,
    dialog,
    nativeImage,
    fs,
    path,
    crypto,
    atomicWrite,
    atomicWriteAsync = null,
    imagePath,
    isRawText,
    secureSession,
    getWin,
    getPdfOptions = () => ({}),
    isOpenDocumentPath = null,
    markdownToDocx = () => require('./export-docx').markdownToDocx,
    timeoutMs = DEFAULT_EXPORT_TIMEOUT_MS,
    setTimeout: setTimer = setTimeout,
    clearTimeout: clearTimer = clearTimeout,
    Response: ResponseClass = Response,
  } = deps;

  const escapeHtml = value => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  function resolveExportTitle(payload, doc) {
    const explicit = typeof payload?.title === 'string' ? payload.title.trim() : '';
    if (explicit) return explicit.slice(0, 200);
    if (doc?.path) {
      const stem = path.basename(doc.path, path.extname(doc.path)).trim();
      if (stem) return stem.slice(0, 200);
    }
    return 'MdDoc export';
  }

  let exportSession;
  const exportPages = new Map();

  function getExportSession() {
    if (exportSession) return exportSession;
    const s = session.fromPartition('export', { cache: false });
    secureSession(s);
    s.webRequest.onBeforeRequest((details, callback) => {
      const page = exportPages.get(details.url);
      const isMainDoc = page && details.method === 'GET' && details.resourceType === 'mainFrame' && page.webContentsId === details.webContentsId;
      const isEmbedded = details.url.startsWith('data:') && ['image', 'font'].includes(details.resourceType);
      callback({ cancel: !isMainDoc && !isEmbedded });
    });
    s.protocol.handle('mddoc', request => {
      const page = exportPages.get(request.url);
      if (request.method !== 'GET' || !page) return new ResponseClass('Denied', { status: 403 });
      return new ResponseClass(page.html, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': page.csp,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    });
    exportSession = s;
    return s;
  }

  const MAX_DOCX_IMAGE_CACHE_BYTES = 32 * 1024 * 1024;
  const writeOutput = async (file, bytes, shouldAbort) => {
    if (typeof atomicWriteAsync === 'function') {
      const wrote = await atomicWriteAsync(file, bytes, { shouldAbort });
      if (!wrote) throw Error('导出已取消。');
      return true;
    }
    atomicWrite(file, bytes);
    return true;
  };

  async function exportDocument(kind, payload, doc) {
    if (isRawText(doc.kind)) throw Error('TXT / C / H / JSON 文档不支持 Markdown 导出。');
    if (!['pdf', 'html', 'png', 'docx'].includes(kind)) throw Error('不支持的导出格式。');
    const win = getWin();
    const r = await dialog.showSaveDialog(win, {
      title: `导出 ${kind.toUpperCase()}`,
      defaultPath: (doc.path ? doc.path.replace(/\.[^.]+$/, '') : '文档') + '.' + kind,
      filters: [{ name: kind.toUpperCase(), extensions: [kind] }],
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    });
    if (r.canceled) return null;
    let targetFile = r.filePath;
    if (!path.extname(targetFile)) targetFile += '.' + kind;
    if (typeof fs?.lstatSync === 'function') {
      try {
        if (fs.lstatSync(targetFile).isSymbolicLink()) {
          throw Error('导出目标路径不能是符号链接。');
        }
      } catch (err) {
        if (err && err.code !== 'ENOENT') throw err;
      }
    }
    let resolvedTarget = path.resolve(targetFile);
    if (typeof fs?.realpathSync === 'function') {
      try {
        resolvedTarget = fs.existsSync?.(targetFile)
          ? fs.realpathSync(targetFile)
          : path.join(fs.realpathSync(path.dirname(targetFile)), path.basename(targetFile));
      } catch {
        // Keep path.resolve fallback when mock/dir not pre-created
      }
    }
    const collidesWithDoc =
      (doc?.path && path.resolve(doc.path).toLowerCase() === resolvedTarget.toLowerCase()) ||
      (typeof isOpenDocumentPath === 'function' && isOpenDocumentPath(resolvedTarget));
    if (collidesWithDoc) {
      throw Error('导出目标文件已在标签页中打开，请选择其他文件名。');
    }

    if (kind === 'docx') {
      const toDocx = markdownToDocx();
      const imageCache = new Map();
      let cachedBytes = 0;
      const bytes = await toDocx(doc.text, {
        title: path.basename(targetFile),
        resolveImage: async src => {
          try {
            const file = imagePath(path.dirname(doc.path), src);
            if (imageCache.has(file)) return imageCache.get(file);
            const data = await fs.promises.readFile(file);
            const image = nativeImage.createFromBuffer(data);
            if (image.isEmpty?.()) return null;
            const png = image.toPNG();
            const entry = { data: png, ...image.getSize() };
            if (cachedBytes + png.length <= MAX_DOCX_IMAGE_CACHE_BYTES) {
              imageCache.set(file, entry);
              cachedBytes += png.length;
            }
            return entry;
          } catch {
            return null;
          }
        },
      });
      await writeOutput(targetFile, bytes);
      return targetFile;
    }

    if (typeof payload?.html !== 'string' || payload.html.length > 80 * 1024 * 1024) {
      throw Error('导出内容无效。');
    }

    // The HTML is sanitized in the renderer. A scriptless, isolated export window provides a second boundary.
    const pdfOpts = kind === 'pdf' ? (getPdfOptions() || {}) : {};
    const landscape = kind === 'pdf' && pdfOpts.landscape === true;
    const pageNumbers = kind === 'pdf' && pdfOpts.pageNumbers === true;
    const pageSizeCss = landscape ? 'A4 landscape' : 'A4';
    const extraCss = (landscape || pageNumbers)
      ? `\n@page{size:${pageSizeCss};margin:${pageNumbers ? '15mm 15mm 19mm 15mm' : '15mm'}}`
      : '';
    const titleText = escapeHtml(resolveExportTitle(payload, doc));
    const csp = "default-src 'none'; img-src data: mddoc:; style-src 'unsafe-inline' mddoc:; font-src data: mddoc:; script-src 'none'; base-uri 'none'; form-action 'none'";
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width"><title>${titleText}</title><style>${(payload.css || '') + extraCss}</style></head><body><article class="vditor-reset">${payload.html}</article></body></html>`;
    if (kind === 'html') {
      await writeOutput(targetFile, html);
      return targetFile;
    }

    const render = new BrowserWindow({
      show: false,
      width: 1040,
      height: 900,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        session: getExportSession(),
        webSecurity: true,
      },
    });

    let settled = false;
    let abortError = null;
    let timeout;
    let abort;
    let exportURL = '';
    const assertActive = () => {
      if (settled) throw abortError || Error('导出已取消。');
    };

    try {
      exportURL = 'mddoc://export/' + crypto.randomUUID();
      const aborted = new Promise((_, reject) => {
        abort = err => {
          if (settled) return;
          settled = true;
          abortError = err;
          reject(err);
        };
      });
      aborted.catch(() => {});
      timeout = setTimer(() => abort(Error('导出超时，已取消。请重试或拆分文档。')), timeoutMs);
      render.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      render.webContents.on('will-navigate', e => e.preventDefault());
      render.webContents.on('render-process-gone', (_event, details) =>
        abort(Error('导出渲染进程意外终止（' + (details?.reason || 'unknown') + '）。'))
      );
      exportPages.set(exportURL, { html, csp, webContentsId: render.webContents.id });

      return await Promise.race([
        (async () => {
          await render.loadURL(exportURL);
          assertActive();
          await render.webContents.executeJavaScript(
            'document.fonts.ready.then(()=>Promise.all(Array.from(document.images).map(i=>i.complete?Promise.resolve():new Promise(r=>{i.onload=r;i.onerror=r}))))'
          );
          assertActive();
          if (kind === 'pdf') {
            const pdfSettings = {
              printBackground: true,
              pageSize: 'A4',
              landscape,
              preferCSSPageSize: true,
              margins: { top: 0.55, bottom: pageNumbers ? 0.72 : 0.55, left: 0.6, right: 0.6 },
            };
            if (pageNumbers) {
              pdfSettings.displayHeaderFooter = true;
              pdfSettings.headerTemplate = '<div></div>';
              pdfSettings.footerTemplate = '<div style="width:100%;font-size:9px;color:#666;text-align:center;font-family:\'Segoe UI\',\'Microsoft YaHei\',sans-serif;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>';
            }
            const bytes = await render.webContents.printToPDF(pdfSettings);
            assertActive();
            await writeOutput(targetFile, bytes, () => settled);
          } else {
            const height = await render.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)');
            assertActive();
            if (height > 16000) throw Error('文档过长，PNG 导出限制为 16000 像素。请改用 PDF。');
            render.setContentSize(1040, Math.max(200, height));
            await new Promise(res => setTimer(res, 300));
            assertActive();
            const img = await render.webContents.capturePage({
              x: 0,
              y: 0,
              width: 1040,
              height: Math.max(200, height),
            });
            assertActive();
            await writeOutput(targetFile, img.toPNG(), () => settled);
          }
          return targetFile;
        })(),
        aborted,
      ]);
    } finally {
      settled = true;
      clearTimer(timeout);
      if (exportURL) exportPages.delete(exportURL);
      if (!render.isDestroyed()) render.destroy();
    }
  }

  return { getExportSession, exportPages, exportDocument };
}

module.exports = { DEFAULT_EXPORT_TIMEOUT_MS, createExportService };
