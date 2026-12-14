'use strict';
const { _electron: electron } = require('playwright');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseProcessListOutput } = require('../scripts/pack');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'exit-processes-' + Date.now());
fs.mkdirSync(out, { recursive: true });

function liveProcessesById(pids) {
  if (!pids.length || process.platform !== 'win32') return [];
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = `$ErrorActionPreference='Stop'; $ids=@(${pids.join(',')}); $items=@(Get-Process -Id $ids -ErrorAction SilentlyContinue | ForEach-Object { $t=$null; $h=$null; try { if ($null -ne $_.Threads) { $t=[int]$_.Threads.Count } } catch {}; try { if ($null -ne $_.HandleCount) { $h=[int]$_.HandleCount } } catch {}; [PSCustomObject]@{ id=[int]$_.Id; name=$_.ProcessName; threads=$t; handles=$h } }); Write-Output 'MDDOC_PROCESS_JSON_BEGIN'; ConvertTo-Json -InputObject $items -Compress; Write-Output 'MDDOC_PROCESS_JSON_END'; exit 0`;
  const result = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', input: '', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const list = parseProcessListOutput(result.stdout);
  return list.filter(p => p.threads !== 0 || p.handles !== 0);
}

async function runCase(name, crashBeforeClose) {
  const data = path.join(out, name + '-data');
  fs.mkdirSync(data, { recursive: true });
  let app;
  let exitCode = null;
  let exitSignal = null;
  try {
    app = await electron.launch({
      ...(process.env.MDDOC_EXECUTABLE ? { executablePath: process.env.MDDOC_EXECUTABLE, args: [] } : { args: [root] }),
      env: { ...process.env, MDDOC_TEST_DATA: data, MDDOC_TEST_HIDDEN: '1' },
      timeout: 120000,
    });
    const proc = app.process();
    const exited = new Promise(resolve => {
      proc.once('exit', (code, signal) => {
        exitCode = code;
        exitSignal = signal;
        resolve();
      });
    });

    const page = await app.firstWindow({ timeout: 120000 });
    await page.waitForFunction(() => window.appReady === true, null, { timeout: 60000 });
    const pids = await app.evaluate(({ app }) => app.getAppMetrics().map(m => m.pid));
    assert.ok(pids.length >= 2, 'Expected browser and renderer processes');

    if (crashBeforeClose) {
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0];
        win.webContents.forcefullyCrashRenderer();
      });
      await new Promise(resolve => setTimeout(resolve, 200));
    }

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].close();
    });

    let timer;
    try {
      await Promise.race([
        exited,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(name + ' timed out waiting for process exit')), 10000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    assert.equal(exitCode, 0, `${name} exitCode=${exitCode} signal=${exitSignal}`);

    let remaining = [];
    for (let i = 0; i < 10; i++) {
      remaining = liveProcessesById(pids);
      if (!remaining.length) break;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.deepEqual(remaining, [], `${name} left live child processes: ${JSON.stringify(remaining)}`);
    return { name, pids, exitCode, exitSignal, remaining };
  } finally {
    if (app) {
      await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
      await app.close().catch(() => {});
    }
  }
}

(async () => {
  const results = [];
  results.push(await runCase('normal-close', false));
  results.push(await runCase('crashed-renderer-close', true));
  const report = { passed: true, executable: process.env.MDDOC_EXECUTABLE || 'source', results };
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
})().catch(error => {
  fs.writeFileSync(path.join(out, 'error.txt'), error.stack || String(error));
  console.error(error);
  process.exitCode = 1;
});
