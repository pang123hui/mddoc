'use strict';
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'chrome-layout-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const data = path.join(out, 'data');

async function launch() {
  const args = process.env.MDDOC_EXECUTABLE
    ? [path.join(root, 'src', 'welcome.md')]
    : [root, path.join(root, 'src', 'welcome.md')];
  return electron.launch({
    ...(process.env.MDDOC_EXECUTABLE ? { executablePath: process.env.MDDOC_EXECUTABLE } : {}),
    args,
    env: { ...process.env, MDDOC_TEST_DATA: data, MDDOC_TEST_HIDDEN: '1' },
    timeout: 60000,
  });
}

async function dragResizer(page, dx) {
  const box = await page.locator('#sidebar-resizer').boundingBox();
  assert(box, 'sidebar resizer boundingBox must exist');
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(150);
}

async function metrics(page) {
  return page.evaluate(() => {
    const sidebar = document.querySelector('#sidebar').getBoundingClientRect();
    const main = document.querySelector('main').getBoundingClientRect();
    const header = document.querySelector('header').getBoundingClientRect();
    const editorArea = document.querySelector('#editor-area').getBoundingClientRect();
    return {
      sidebarWidth: Math.round(sidebar.width),
      sidebarHidden: document.body.classList.contains('sidebar-hidden'),
      mainWidth: Math.round(main.width),
      headerHeight: Math.round(header.height),
      headerCollapsed: document.body.classList.contains('header-collapsed'),
      editorHeight: Math.round(editorArea.height),
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      viewportWidth: window.innerWidth,
    };
  });
}

(async () => {
  const report = {};
  let app = await launch();
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.appReady === true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 900));
    await page.waitForTimeout(300);

    const initial = await metrics(page);
    assert.equal(initial.sidebarWidth, 235);
    assert(initial.headerHeight >= 75, 'initial header should be visible');
    assert.equal(initial.headerCollapsed, false);
    assert.equal(initial.overflowX, false);
    report.initial = initial;

    await dragResizer(page, 120);
    const widened = await metrics(page);
    assert(widened.sidebarWidth >= 345 && widened.sidebarWidth <= 365, 'widened sidebar: ' + widened.sidebarWidth);
    assert.equal(widened.overflowX, false);
    report.widened = widened;

    await dragResizer(page, -300);
    const minimum = await metrics(page);
    assert.equal(minimum.sidebarWidth, 180, 'sidebar must clamp to 180px minimum');
    assert.equal(minimum.overflowX, false);
    report.minimum = minimum;

    await dragResizer(page, 240);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(840, 580));
    await page.waitForTimeout(250);
    const narrowClamped = await metrics(page);
    assert(narrowClamped.sidebarWidth <= 360, 'narrow viewport must reserve >= 480px for main: ' + narrowClamped.sidebarWidth);
    assert(narrowClamped.mainWidth >= 480, 'main width must stay >= 480px: ' + narrowClamped.mainWidth);
    assert.equal(narrowClamped.overflowX, false);
    report.narrowClamped = narrowClamped;

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 900));
    await page.waitForTimeout(250);
    await page.locator('#sidebar-resizer').dblclick();
    await page.waitForTimeout(200);
    const reset = await metrics(page);
    assert.equal(reset.sidebarWidth, 235, 'double click resets sidebar to default 235px');

    await dragResizer(page, 65);
    const custom = await metrics(page);
    assert(custom.sidebarWidth >= 290 && custom.sidebarWidth <= 310, 'custom sidebar: ' + custom.sidebarWidth);
    report.custom = custom;

    const beforeCollapse = await metrics(page);
    await page.locator('#toggle-header').click();
    await page.waitForTimeout(200);
    const collapsed = await metrics(page);
    assert.equal(collapsed.headerCollapsed, true);
    assert.equal(collapsed.headerHeight, 0);
    assert(collapsed.editorHeight - beforeCollapse.editorHeight >= 70, 'collapsing header must expand editor area');
    assert.equal(await page.locator('#toggle-sidebar-compact').isVisible(), true);

    await page.locator('#toggle-sidebar-compact').click();
    await page.waitForTimeout(150);
    assert.equal((await metrics(page)).sidebarHidden, true);
    await page.locator('#toggle-sidebar-compact').click();
    await page.waitForTimeout(150);
    assert.equal((await metrics(page)).sidebarHidden, false);

    await page.locator('#toggle-header').click();
    await page.waitForTimeout(200);
    const expanded = await metrics(page);
    assert.equal(expanded.headerCollapsed, false);
    assert(expanded.headerHeight >= 75);

    await page.locator('#toggle-header').click();
    await page.waitForTimeout(250);
    const boot = await page.evaluate(() => desktop.bootstrap());
    assert.equal(boot.document.dirty, false);
    assert(boot.preferences.sidebarWidth >= 290 && boot.preferences.sidebarWidth <= 310);
    assert.equal(boot.preferences.headerCollapsed, true);
    report.collapsed = collapsed;
  } finally {
    await app.close();
  }

  app = await launch();
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.appReady === true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 900));
    await page.waitForTimeout(250);
    const persisted = await metrics(page);
    assert(persisted.sidebarWidth >= 290 && persisted.sidebarWidth <= 310, 'persisted sidebarWidth: ' + persisted.sidebarWidth);
    assert.equal(persisted.headerCollapsed, true);
    assert.equal(persisted.headerHeight, 0);
    assert.equal(await page.locator('#toggle-sidebar-compact').isVisible(), true);
    assert.equal((await page.evaluate(() => desktop.bootstrap())).document.dirty, false);
    report.persisted = persisted;
  } finally {
    await app.close();
  }

  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log('PASS chrome layout: sidebar drag resize, min/max bounds, header collapse, compact sidebar toggle and persistence. OUTPUT', out);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
