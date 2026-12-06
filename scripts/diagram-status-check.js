'use strict';
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), out = path.join(root, 'test-output', 'diagram-status-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const fixture = path.join(out, 'diagram.md');
const content = '# Diagram boundary\n\n# Software boundary\n\n## Unchanged diagram section\n\n## Input interfaces\n\n| Signal | Type | Description |\n|---|---|---|\n' + Array.from({ length: 24 }, (_, i) => '|`Signal_' + i + '`|Enum (0\\~3)|' + ('Stable interface description ' + i + '. ').repeat(6) + '<br>Preserved value.|').join('\n') + '\n\n## Unchanged tail\n\nPreserve this paragraph.\n';
const original = Buffer.from('\ufeff' + content.replace(/\n/g, '\r\n'));
fs.writeFileSync(fixture, original);
let app, page; const results = [];
const settle = () => page.waitForTimeout(550);
async function status() { return page.evaluate(() => ({ ...document.querySelector('#line-status-gutter').dataset })); }
async function snapshot(name) { await app.evaluate(async ({ BrowserWindow }) => { await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); }); await page.waitForTimeout(200); const image = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG().toString('base64')); fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(image, 'base64')); }
function pass(name) { results.push(name); console.log('PASS', name); }
async function tableText() { return page.evaluate(() => mdEditor.vditor.ir.element.querySelector('table').textContent); }
async function assertMarkersStayInChangedBlock() {
 const result = await page.evaluate(() => {
  const root = mdEditor.vditor.ir.element, block = root.querySelector('[data-type=code-block]'), box = block.getBoundingClientRect();
  const empty = block.nextElementSibling, extra = empty?.tagName === 'P' && !empty.textContent.trim() ? empty.getBoundingClientRect() : box;
  return { top: box.top, bottom: Math.max(box.bottom, extra.bottom), marks: [...document.querySelectorAll('.line-status-mark.changed')].map(el => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom })) };
 });
 assert(result.marks.length > 0, 'Changed visible diagram must have red markers');
 assert(result.marks.every(mark => mark.top >= result.top - 1 && mark.bottom <= result.bottom + 1), 'Markers must stay within the changed diagram, not hidden source coordinates: ' + JSON.stringify(result));
}
(async () => {
 try {
  app = await electron.launch({ ...(process.env.MDDOC_EXECUTABLE ? { executablePath: process.env.MDDOC_EXECUTABLE, args: [fixture] } : { args: [root, fixture] }), env: { ...process.env, MDDOC_TEST_DATA: path.join(out, 'data'), MDDOC_TEST_HIDDEN: '1' }, timeout: 60000 });
  page = await app.firstWindow(); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.waitForFunction(() => window.appReady); await settle();
  const table = await tableText(), canonicalTable = await page.evaluate(() => mdEditor.getValue().slice(mdEditor.getValue().indexOf('|')));
  assert.equal((await status()).changed, '0'); await page.evaluate(() => command('save')); assert.deepEqual(fs.readFileSync(fixture), original);
  await page.locator('.vditor-ir > pre > h1').nth(1).click(); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await settle();
  await page.locator('#insert-diagram').click(); await page.waitForFunction(() => !!mdEditor.vditor.ir.element.querySelector('.language-mermaid svg')); await settle();
  assert.equal(await tableText(), table); assert.equal(await page.evaluate(() => mdEditor.getValue().slice(mdEditor.getValue().indexOf('| Signal'))), canonicalTable);
  await assertMarkersStayInChangedBlock(); await snapshot('diagram-collapsed'); pass('Chart insertion preserves unrelated table content and confines red marks to the changed block');
  await page.evaluate(() => { const r = mdEditor.vditor.ir.element, table = r.querySelector('table'); r.scrollTop += table.getBoundingClientRect().top - r.getBoundingClientRect().top; }); await settle();
  assert.equal(await page.locator('.line-status-mark.changed').count(), 0, 'Unchanged table must not inherit hidden code markers'); await snapshot('unchanged-table'); pass('Scrolling into unchanged table leaves no ghost red markers');
  await page.evaluate(() => { const r = mdEditor.vditor.ir.element; r.scrollTop = 0; }); await settle();
  await page.locator('.language-mermaid svg').dblclick(); await settle(); assert(await page.locator('[data-type=code-block] pre.vditor-ir__marker--pre').evaluate(el => el.getBoundingClientRect().height > 0), 'Diagram source really expands'); await assertMarkersStayInChangedBlock(); pass('Expanding diagram source keeps markers inside its actual block');
  await page.locator('.vditor-ir > pre > h1').first().click(); await settle(); await assertMarkersStayInChangedBlock();
  await page.evaluate(() => command('undo')); await settle(); await page.evaluate(() => command('undo')); await settle();
  assert.equal(await page.evaluate(() => session.history.text), content); assert.equal((await status()).changed, '0'); assert.equal(await page.evaluate(() => documentState.dirty), false); pass('Undo restores the exact original Markdown and clean baseline');
  await page.evaluate(() => command('redo')); await page.evaluate(() => command('redo')); await settle();
  assert.equal(await tableText(), table); await assertMarkersStayInChangedBlock();
  await page.evaluate(() => command('save')); await settle(); assert.equal((await status()).changed, '0'); assert.equal(await page.locator('.line-status-mark.changed').count(), 0); assert.equal(await page.evaluate(() => documentState.dirty), false); pass('Redo and save establish a clean baseline without losing the diagram');
  await page.locator('#source-mode').click(); await settle(); assert.equal((await status()).changed, '0'); await page.locator('#rich-mode').click(); await settle(); assert.equal((await status()).changed, '0'); pass('Saved source/rich mode switches remain clean');
  assert.deepEqual(errors, []); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ passed: results, rendererErrors: errors }, null, 2)); console.log('OUTPUT', out);
 } catch (error) { if (page) await snapshot('failure').catch(() => {}); throw error; }
 finally { if (app) { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.destroy())).catch(() => {}); await app.close().catch(() => {}); } }
})().catch(error => { console.error(error); process.exitCode = 1; });
