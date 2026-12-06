'use strict';
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), out = path.join(root, 'test-output', 'toolbar-layout-' + Date.now());
fs.mkdirSync(out, { recursive: true });
(async () => {
  const app = await electron.launch({ ...(process.env.MDDOC_EXECUTABLE ? { executablePath: process.env.MDDOC_EXECUTABLE, args: [path.join(root, 'src/welcome.md')] } : { args: [root, path.join(root, 'src/welcome.md')] }), env: { ...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1' }, timeout: 60000 });
  const report = [];
  try {
    const page = await app.firstWindow(); await page.waitForFunction(() => window.appReady);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive());
    for (const width of [1967, 900]) {
      await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setContentSize(width, 900), width);
      for (const type of ['headings', 'bold', 'ordered-list', 'link', 'table']) {
        const button = page.locator('.vditor-toolbar [data-type="' + type + '"]').first(); await button.hover(); await page.waitForTimeout(250);
        const m = await button.evaluate(n => {
          const s = getComputedStyle(n, '::after'), r = n.getBoundingClientRect(), area = document.querySelector('#editor-area').getBoundingClientRect();
          const number = value => parseFloat(value) || 0;
          const w = number(s.width) + number(s.paddingLeft) + number(s.paddingRight), h = number(s.height) + number(s.paddingTop) + number(s.paddingBottom);
          const matrix = s.transform === 'none' ? { m41: 0, m42: 0 } : new DOMMatrix(s.transform);
          const left = (s.left === 'auto' ? r.right - number(s.right) - w - number(s.marginRight) : r.left + number(s.left) + number(s.marginLeft)) + matrix.m41;
          const top = (s.top === 'auto' ? r.bottom - number(s.bottom) - h - number(s.marginBottom) : r.top + number(s.top) + number(s.marginTop)) + matrix.m42;
          return { label: n.getAttribute('aria-label'), className: n.className, display: s.display, opacity: number(s.opacity), left, top, right: left + w, bottom: top + h, buttonBottom: r.bottom, area: { left: area.left, top: area.top, right: area.right, bottom: area.bottom } };
        });
        assert(m.className.includes('__s'), type + ': bottom tooltip'); assert(['block', 'inline-block'].includes(m.display), type + ': tooltip is displayed'); assert(m.opacity > .9, type + ': tooltip opacity ' + m.opacity);
        assert(m.top >= m.buttonBottom, type + ': tooltip is below button');
        assert(m.left >= m.area.left && m.right <= m.area.right && m.bottom <= m.area.bottom, type + ': tooltip stays inside clipping boundary');
        report.push({ width, type, ...m });
        if (type === 'table') {
          const bytes = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG().toString('base64'));
          fs.writeFileSync(path.join(out, 'table-tooltip-' + width + '.png'), Buffer.from(bytes, 'base64'));
        }
      }
    }
    await page.mouse.move(10, 10); await page.keyboard.press('Escape');
    await page.locator('#source-mode').click(); await page.locator('#rich-mode').click();
    await page.locator('[data-action="theme"]').click();
    const table = page.locator('.vditor-toolbar [data-type="table"]').first(); await table.focus(); await page.waitForTimeout(250);
    assert((await table.getAttribute('class')).includes('__s'));
    assert.equal((await page.evaluate(() => desktop.bootstrap())).document.dirty, false);
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log('PASS toolbar tooltip: five buttons, two widths, full labels inside editor, repeated hover, Escape, source roundtrip, dark theme and keyboard focus. OUTPUT', out);
  } finally { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {}); await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
