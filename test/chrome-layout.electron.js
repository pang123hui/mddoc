'use strict';
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'chrome-layout-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const data = path.join(out, 'data');

async function launch(extraArgs = [path.join(root, 'src', 'welcome.md')]) {
  const args = process.env.MDDOC_EXECUTABLE
    ? extraArgs
    : [root, ...extraArgs];
  return electron.launch({
    ...(process.env.MDDOC_EXECUTABLE ? { executablePath: process.env.MDDOC_EXECUTABLE } : {}),
    args,
    env: { ...process.env, MDDOC_TEST_DATA: data, MDDOC_TEST_HIDDEN: '1' },
    timeout: 60000,
  });
}

async function menuItemByLabel(app, label) {
  await app.evaluate(({ Menu, BrowserWindow }, targetLabel) => {
    const scan = items => {
      for (const item of items) {
        if (item.label === targetLabel) return item;
        if (item.submenu) {
          const hit = scan(item.submenu.items);
          if (hit) return hit;
        }
      }
      return null;
    };
    const found = scan(Menu.getApplicationMenu().items);
    if (!found) throw new Error('Menu item not found: ' + targetLabel);
    found.click(found, BrowserWindow.getAllWindows()[0]);
  }, label);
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
  const recentA = path.join(out, 'recent-a.md');
  const recentB = path.join(out, 'recent-b.md');
  fs.writeFileSync(recentA, '# Recent A\n\nFirst recent doc.\n');
  fs.writeFileSync(recentB, '# Recent B\n\nSecond recent doc.\n');

  let app = await launch();
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.appReady === true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 900));
    await page.waitForTimeout(300);

    const accelerators = await app.evaluate(({ Menu }) => {
      const scan = items => items.flatMap(i => [i.accelerator, ...(i.submenu ? scan(i.submenu.items) : [])]);
      return scan(Menu.getApplicationMenu().items).filter(Boolean);
    });
    assert(accelerators.includes('CmdOrCtrl+Alt+B'), 'CmdOrCtrl+Alt+B must be registered');
    assert(accelerators.includes('CmdOrCtrl+Alt+H'), 'CmdOrCtrl+Alt+H must be registered');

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

    // Test middle-click close, horizontal wheel scroll, and close-other-tabs.
    for (let i = 0; i < 14; i++) {
      await page.locator('.tab-new').click();
      await page.waitForFunction(count => !operation && document.querySelectorAll('.document-tab').length === count, i + 2);
    }
    const countBeforeMiddle = await page.locator('.document-tab').count();
    await page.locator('.document-tab').nth(1).locator('.tab-select').click({ button: 'middle' });
    await page.waitForFunction(count => !operation && document.querySelectorAll('.document-tab').length === count, countBeforeMiddle - 1);

    const wheelResult = await page.evaluate(() => {
      const el = document.querySelector('#document-tabs');
      el.scrollLeft = 0;
      const before = el.scrollLeft;
      const overflow = el.scrollWidth > el.clientWidth;
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 180, deltaX: 0, bubbles: true, cancelable: true }));
      return { overflow, before, after: el.scrollLeft };
    });
    assert.equal(wheelResult.overflow, true, 'document tabs must overflow when 14 tabs exist');
    assert(wheelResult.after > wheelResult.before, 'vertical wheel over overflowing tabs must scroll horizontally');

    await menuItemByLabel(app, '关闭其他标签');
    await page.waitForFunction(() => !operation && document.querySelectorAll('.document-tab').length === 1);
    report.tabs = { wheelResult, remainingAfterCloseOthers: await page.locator('.document-tab').count() };

    // Open two real files so recent list contains removable targets.
    for (const file of [recentA, recentB]) {
      await app.evaluate(({ dialog }, target) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
      }, file);
      await menuItemByLabel(app, '打开…');
      await page.waitForFunction(expected => !operation && documentState.path && documentState.path.toLowerCase() === expected.toLowerCase(), fs.realpathSync(file));
    }

    const beforeCollapse = await metrics(page);
    await menuItemByLabel(app, '折叠 / 展开顶部栏');
    await page.waitForFunction(() => document.body.classList.contains('header-collapsed'));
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

    // Leave both headerCollapsed=true and sidebarHidden=true for restart persistence check.
    await page.locator('#toggle-header').click();
    await page.waitForTimeout(150);
    await page.locator('#toggle-sidebar-compact').click();
    await page.waitForTimeout(250);
    const boot = await page.evaluate(() => desktop.bootstrap());
    assert.equal(boot.document.dirty, false);
    assert(boot.preferences.sidebarWidth >= 290 && boot.preferences.sidebarWidth <= 310);
    assert.equal(boot.preferences.headerCollapsed, true);
    assert.equal(boot.preferences.sidebarHidden, true);
    report.collapsed = collapsed;
  } finally {
    await app.close();
  }

  fs.unlinkSync(recentB);
  app = await launch([]);
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.appReady === true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 900));
    await page.waitForTimeout(250);
    const persisted = await metrics(page);
    assert.equal(persisted.headerCollapsed, true);
    assert.equal(persisted.headerHeight, 0);
    assert.equal(persisted.sidebarHidden, true, 'sidebarHidden must persist across restarts');
    assert.equal(await page.locator('#toggle-sidebar-compact').isVisible(), true);

    // Reveal sidebar via compact toggle and verify persisted width + recent removal/clear.
    await page.locator('#toggle-sidebar-compact').click();
    await page.waitForTimeout(250);
    const revealed = await metrics(page);
    assert.equal(revealed.sidebarHidden, false);
    assert(revealed.sidebarWidth >= 290 && revealed.sidebarWidth <= 310, 'persisted sidebarWidth: ' + revealed.sidebarWidth);

    // RECENT starts collapsed by default to maximize outline viewport; clicking expands it and pointerleave collapses it.
    assert.equal(await page.locator('#recent').isVisible(), false, 'recent list should default to collapsed');
    assert.equal(await page.locator('#clear-recent').isVisible(), false, 'clear-recent should stay hidden while collapsed');
    const collapsedOutlineHeight = await page.locator('#outline').evaluate(el => Math.round(el.getBoundingClientRect().height));

    await page.locator('#recent-toggle').click();
    assert.equal(await page.locator('#recent').isVisible(), true, 'clicking recent toggle should expand recent list');
    assert.equal(await page.locator('#recent-toggle').getAttribute('aria-expanded'), 'true');
    const expandedOutlineHeight = await page.locator('#outline').evaluate(el => Math.round(el.getBoundingClientRect().height));
    assert(collapsedOutlineHeight > expandedOutlineHeight, 'collapsing recent must yield more height to outline');

    const recentBefore = await page.locator('#recent button').count();
    assert(recentBefore >= 2, 'expected at least 2 recent items, got ' + recentBefore);
    assert.equal(await page.locator('#clear-recent').isVisible(), true);

    // Moving pointer away from recent section auto-collapses it.
    const recentBox = await page.locator('#recent-section').boundingBox();
    assert(recentBox, 'recent-section boundingBox must exist');
    await page.mouse.move(recentBox.x + recentBox.width / 2, recentBox.y + recentBox.height / 2);
    await page.mouse.move(recentBox.x + recentBox.width + 120, Math.max(10, recentBox.y - 80));
    await page.waitForFunction(() => document.querySelector('#recent').hidden === true, null, { timeout: 5000 });
    assert.equal(await page.locator('#recent-toggle').getAttribute('aria-expanded'), 'false');

    // Re-expand to verify missing recent removal and one-click clear.
    await page.locator('#recent-toggle').click();
    assert.equal(await page.locator('#recent').isVisible(), true);
    await page.locator('#recent button').first().click();
    await page.waitForFunction(expected => document.querySelectorAll('#recent button').length === expected, recentBefore - 1);
    const toastText = await page.locator('#toast').innerText();
    assert.match(toastText, /移除/);

    await page.locator('#recent-toggle').click();
    assert.equal(await page.locator('#recent').isVisible(), true);
    await page.locator('#clear-recent').click();
    await page.waitForFunction(() => document.querySelectorAll('#recent button').length === 0);
    assert.equal(await page.locator('#clear-recent').isVisible(), false);
    const bootAfter = await page.evaluate(() => desktop.bootstrap());
    assert.equal(bootAfter.preferences.sidebarHidden, false);
    assert.deepEqual(bootAfter.preferences.recent, []);
    assert.equal(bootAfter.document.dirty, false);
    report.persisted = revealed;
  } finally {
    await app.close();
  }

  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log('PASS chrome layout: sidebar drag/hide persistence, header collapse, tab middle-click/wheel/close-others, recent cleanup and persistence. OUTPUT', out);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
