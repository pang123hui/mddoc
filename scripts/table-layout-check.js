'use strict';
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'table-layout-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const fixture = path.join(out, 'responsive-table.md');
const longValue = '0x00：关闭；0x01：启动；0x02：保持；0x03：等待；'.repeat(8);
const markdown = '# 表格响应式回归\n\n| 信号名 | 数据类型 | 值定义 | 说明 |\n| --- | --- | --- | --- |\n' +
  '| `VehicleOperatingMode_enum` | Enum (PowerMode) | 0：关闭；1：附件；2：运行 | 车辆状态（电源模式），所有说明应完整显示。 |\n' +
  '| `Input_ButtonState_flag` | Boolean | 0：未按下；1：按下 | 硬线喇叭开关（唤醒输入）完整文本。 |\n' +
  '| `Alarm_SoundRequest_flag` | Boolean | ' + longValue + ' | ALM 应用层鸣笛请求，最后一列不能被裁切。 |\n' +
  '| 连续英文标识符 | String | `' + 'LongUnbrokenValue'.repeat(12) + '` | [较长链接](https://example.invalid/a) 和中文描述。 |\n\n' +
  '| 第一列 | 类型 | 默认值 | 最小值 | 最大值 | 单位 | 描述 |\n| --- | --- | --- | --- | --- | --- | --- |\n' +
  '| 较长的名称与 `Identifier` | UINT32 | 0 | 0 | 4294967295 | ms | 七列表格的最后内容也要完整显示。 |\n';
const extra = '\n| ID | Kind | Description |\n| --- | --- | --- |\n| 1 | bool | This description is considerably longer than either numeric identifier or type. |\n| 2 | int | A second long explanatory sentence keeps this column usefully wide. |\n\n| A very long first header | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n';
const completeMarkdown = markdown + extra;
fs.writeFileSync(fixture, completeMarkdown);
function inspectTables() {
  const scope = document.querySelector('.vditor-ir pre[contenteditable=true]') || document.querySelector('article');
  const style = getComputedStyle(scope), rect = scope.getBoundingClientRect();
  return { viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
    contentWidth: rect.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
    tables: [...scope.querySelectorAll('table')].map(table => {
      const r = table.getBoundingClientRect(), cells = [...table.querySelectorAll('th,td')];
      return { width: r.width, height: r.height, firstWidth: cells[0].getBoundingClientRect().width,
        clipped: cells.filter(cell => cell.scrollWidth > cell.clientWidth + 2).map(cell => cell.textContent),
        right: r.right, contentRight: rect.right - parseFloat(style.paddingRight),
        hints: [...table.rows[0].cells].map(cell=>parseFloat(cell.style.width)), columns: table.rows[0].cells.length, columnWidths: [...table.rows[0].cells].map(cell => cell.getBoundingClientRect().width), text: table.textContent };
    }) };
}
function verify(m, label) {
  assert(m.tables.length === 4, label + ': all four tables rendered');
  assert(m.documentWidth <= m.viewport + 1, label + ': no page overflow');
  for (const [index,t] of m.tables.entries()) {
    assert(t.width <= m.contentWidth + 2, label + ': table fits content width');
    assert(t.right <= t.contentRight + 2, label + ': final column is visible');
    assert.deepEqual(t.clipped, [], label + ': cell text is not clipped');
    if(index<2)assert(t.firstWidth >= Math.min(120, m.contentWidth * .2), label + ': readable first column');
    if(index<2)assert(t.text.includes(t.columns === 4 ? '最后一列不能被裁切' : '最后内容也要完整显示'), label + ': final text retained');
  }
}
async function capture(app, winId, file) {
  const bytes = await app.evaluate(async ({ BrowserWindow }, id) => (await BrowserWindow.fromId(id).webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG().toString('base64'), winId);
  fs.writeFileSync(path.join(out, file), Buffer.from(bytes, 'base64'));
}
(async () => {
  const app = await electron.launch({ ...(process.env.MDDOC_EXECUTABLE ? { executablePath: process.env.MDDOC_EXECUTABLE, args: [fixture] } : { args: [root, fixture] }), env: { ...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1' }, timeout: 60000 });
  const report = {};
  try {
    const page = await app.firstWindow(); await page.waitForFunction(() => window.appReady);
    const id = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].id);
    for (const width of [1967, 1320, 900]) {
      await app.evaluate(({ BrowserWindow }, { id, width }) => BrowserWindow.fromId(id).setContentSize(width, 1000), { id, width });
      await page.waitForTimeout(250); const m = await page.evaluate(inspectTables); verify(m, 'editor ' + width); report[width] = m;
      if(width===1967){assert(m.tables[0].firstWidth>=220,'Wide first column must no longer be squeezed');assert(m.tables[0].columnWidths[1]<m.tables[0].columnWidths[2]*.7,'Short type column is narrower than long value column');assert(m.tables[2].columnWidths[2]>m.tables[2].columnWidths[0]*2,'Long description grows while short numeric column shrinks');assert(m.tables[3].columnWidths[0]>m.tables[3].columnWidths[1]*2,'Long header influences widths');}
      await capture(app, id, 'editor-' + width + '.png');
    }
    assert(report[900].tables[0].height > report[1967].tables[0].height, 'Rows reflow as width decreases');
    await page.locator('#page-width').click(); verify(await page.evaluate(inspectTables), 'reading width');
    await page.evaluate(() => changeReading({ fontSize: 26 })); verify(await page.evaluate(inspectTables), 'large text');
    await page.locator('[data-action="theme"]').click(); verify(await page.evaluate(inspectTables), 'dark theme');
    await page.locator('#source-mode').click(); assert.equal(await page.locator('#source').inputValue(), completeMarkdown);
    await page.locator('#rich-mode').click(); await page.waitForTimeout(180); verify(await page.evaluate(inspectTables), 'source roundtrip');
    await page.locator('[data-action="save"]').click(); await page.waitForTimeout(300);
    assert.equal(fs.readFileSync(fixture, 'utf8'), completeMarkdown, 'Layout does not modify Markdown');
    assert.equal((await page.evaluate(() => desktop.bootstrap())).document.dirty, false);
    const payload = await page.evaluate(() => prepareExport());
    const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>' + payload.css + '</style><article class="vditor-reset">' + payload.html + '</article>';
    fs.writeFileSync(path.join(out, 'table-export.html'), html);
    const newPage = app.waitForEvent('window');
    const exportId = await app.evaluate(async ({ BrowserWindow }, html) => {
      const win = new BrowserWindow({ show: false, width: 1040, height: 1200, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)); return win.id;
    }, html);
    const exported = await newPage; await exported.waitForLoadState('load');
    const pdf = await app.evaluate(async ({ BrowserWindow }, id) => (await BrowserWindow.fromId(id).webContents.printToPDF({ printBackground: true, preferCSSPageSize: true })).toString('base64'), exportId);
    fs.writeFileSync(path.join(out, 'table-export.pdf'), Buffer.from(pdf, 'base64'));
    for (const width of [1040, 720, 390]) {
      await app.evaluate(({ BrowserWindow }, { id, width }) => BrowserWindow.fromId(id).setContentSize(width, 1200), { id: exportId, width });
      const m = await exported.evaluate(inspectTables); fs.writeFileSync(path.join(out,'latest-export-metrics.json'),JSON.stringify(m,null,2)); verify(m, 'export ' + width); for(let i=0;i<4;i++)for(let column=0;column<m.tables[i].hints.length;column++)assert(Math.abs(m.tables[i].hints[column]-report[1967].tables[i].hints[column])<0.01,'Editor and export use same visible-content proportions'); report['export-' + width] = m;
      await capture(app, exportId, 'export-' + width + '.png');
    }
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).destroy(), exportId);
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log('PASS responsive tables: editor widths, first-column space, all content, 7 columns, long tokens, reading width, 26px, dark, source roundtrip, unchanged save, responsive export. OUTPUT', out);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {}); await app.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
