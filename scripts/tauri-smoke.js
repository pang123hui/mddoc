'use strict';
// Isolated end-to-end smoke check for the compiled Rust + Tauri 2 single-file MdDoc.exe.
// Verifies: hidden launch with isolated MDDOC_TEST_DATA & UTF-8 BOM/CRLF Chinese fixture,
// portable data/webview2 creation, zero crash during runtime settle, clean WM_CLOSE shutdown,
// zero orphan MdDoc.exe / msedgewebview2.exe child processes, and intact fixture bytes.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

function resolveExePath(argv = process.argv.slice(2)) {
  const idx = argv.indexOf('--exe');
  if (idx >= 0 && argv[idx + 1]) return path.resolve(argv[idx + 1]);
  if (process.env.MDDOC_RUST_EXECUTABLE) return path.resolve(process.env.MDDOC_RUST_EXECUTABLE);
  const distExe = path.join(ROOT, 'dist', 'win-unpacked', 'MdDoc.exe');
  if (fs.existsSync(distExe)) return distExe;
  const targetExe = path.join(ROOT, 'src-tauri', 'target', 'release', 'mddoc.exe');
  return targetExe;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function psPath() {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function listProcessTreePids(rootPid, dataDir) {
  const qData = dataDir.replace(/'/g, "''");
  const cmd = [
    "$ErrorActionPreference='SilentlyContinue'",
    `$needle = '${qData}'`,
    `$procs = @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq ${rootPid} -or $_.ParentProcessId -eq ${rootPid} -or ($_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -and $_.CommandLine.IndexOf($needle, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) })`,
    '$ids = @($procs | ForEach-Object { [int]$_.ProcessId })',
    "Write-Output ('JSON:' + ($ids | ConvertTo-Json -Compress))",
  ].join('; ');
  const res = spawnSync(psPath(), ['-NoProfile', '-NonInteractive', '-Command', cmd], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const line = String(res.stdout || '')
    .split(/\r?\n/)
    .find(l => l.startsWith('JSON:'));
  if (!line) return [];
  const raw = line.slice(5).trim();
  if (!raw || raw === 'null') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

function sendGracefulClose(pid) {
  const cmd = [
    "$ErrorActionPreference='SilentlyContinue'",
    'Add-Type @"',
    'using System;',
    'using System.Text;',
    'using System.Runtime.InteropServices;',
    'public static class MdDocWinClose {',
    '  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);',
    '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);',
    '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);',
    '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder lpString, int nMaxCount);',
    '  [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);',
    '}',
    '"@',
    `$targetPid = [uint32]${pid}`,
    '$sent = 0',
    '[MdDocWinClose]::EnumWindows({ param($h, $l) $wpid = [uint32]0; [void][MdDocWinClose]::GetWindowThreadProcessId($h, [ref]$wpid); if ($wpid -eq $targetPid) { $sb = New-Object System.Text.StringBuilder 256; [void][MdDocWinClose]::GetWindowTextW($h, $sb, 256); if ($sb.ToString() -like "*MdDoc*") { [void][MdDocWinClose]::PostMessageW($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero); $script:sent++ } }; return $true }, [IntPtr]::Zero) | Out-Null',
    'Write-Output ("SENT:" + $sent)',
  ].join('\n');
  const res = spawnSync(psPath(), ['-NoProfile', '-NonInteractive', '-Command', cmd], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const m = String(res.stdout || '').match(/SENT:(\d+)/);
  return m ? Number(m[1]) : 0;
}

async function runTauriSmoke(exePath = resolveExePath()) {
  if (process.platform !== 'win32') {
    throw new Error('Tauri WebView2 smoke check requires Windows.');
  }
  if (!fs.existsSync(exePath)) {
    throw new Error('Tauri executable not found: ' + exePath);
  }
  const outDir = path.join(ROOT, 'test-output', 'tauri-smoke-' + crypto.randomUUID());
  const dataDir = path.join(outDir, 'data');
  fs.mkdirSync(outDir, { recursive: true });

  const fixturePath = path.join(outDir, '冒烟测试 文档.md');
  const fixtureBytes = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('# 冒烟测试\r\n\r\n保持 UTF-8 BOM 与 CRLF 完整。\r\n', 'utf8'),
  ]);
  fs.writeFileSync(fixturePath, fixtureBytes);
  const expectedSha = crypto.createHash('sha256').update(fixtureBytes).digest('hex');

  const env = {
    ...process.env,
    MDDOC_TEST_DATA: dataDir,
    MDDOC_TEST_HIDDEN: '1',
  };

  let exitCode = null;
  let exitSignal = null;
  const child = spawn(exePath, [fixturePath], {
    cwd: outDir,
    env,
    stdio: 'ignore',
    windowsHide: true,
  });
  const exited = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      exitCode = code;
      exitSignal = signal;
      resolve({ code, signal });
    });
  });

  try {
    const pid = child.pid;
    assert(pid > 0, 'Failed to spawn MdDoc.exe');

    // Wait up to 15s for WebView2 portable profile initialization while ensuring process stays alive.
    const webviewDir = path.join(dataDir, 'webview2');
    const deadline = Date.now() + 15000;
    let webviewReady = false;
    while (Date.now() < deadline) {
      if (exitCode !== null || exitSignal !== null) {
        throw new Error(`MdDoc.exe exited prematurely during startup (code=${exitCode}, signal=${exitSignal})`);
      }
      if (fs.existsSync(webviewDir) && fs.readdirSync(webviewDir).length > 0) {
        webviewReady = true;
        break;
      }
      await sleep(200);
    }
    assert(webviewReady, 'Portable data/webview2 profile was not initialized within 15s (check Edge WebView2 Runtime).');

    // Give frontend renderer time to finish bootstrap & rendererReady in hidden WebView2.
    await sleep(1600);
    assert.equal(exitCode, null, 'MdDoc.exe crashed during post-bootstrap settle');

    // Post WM_CLOSE to main HWND to exercise real CloseRequested -> close-flush -> closeReady shutdown.
    const sent = sendGracefulClose(pid);
    assert(sent > 0, 'Could not locate top-level HWND for MdDoc.exe PID ' + pid);

    await Promise.race([
      exited,
      sleep(12000).then(() => {
        throw new Error('MdDoc.exe did not exit within 12s after WM_CLOSE');
      }),
    ]);
    assert.equal(exitCode, 0, `Expected clean exit code 0, got ${exitCode}`);

    // Allow OS/WebView2 child processes up to 4s to reap cleanly, then assert zero remaining processes.
    let remaining = [];
    for (let i = 0; i < 16; i++) {
      remaining = listProcessTreePids(pid, dataDir);
      if (remaining.length === 0) break;
      await sleep(250);
    }
    assert.deepEqual(remaining, [], 'Orphan processes remained after Tauri exit: ' + remaining.join(', '));

    // Verify unmodified fixture bytes & clean recovery state.
    const afterSha = crypto.createHash('sha256').update(fs.readFileSync(fixturePath)).digest('hex');
    assert.equal(afterSha, expectedSha, 'Fixture file bytes were unexpectedly modified');
    assert.equal(fs.existsSync(path.join(dataDir, 'recovery.json')), false, 'Clean session must not leave recovery.json');

    console.log(`PASS Tauri binary smoke check (${path.basename(exePath)}, PID ${pid}, data/webview2 isolated, 0 orphan processes)`);
  } finally {
    if (exitCode === null && exitSignal === null) {
      try { child.kill(); } catch {}
    }
    const leftover = child.pid ? listProcessTreePids(child.pid, dataDir) : [];
    if (leftover.length > 0) {
      const killCmd = leftover.map(id => `Stop-Process -Id ${id} -Force -ErrorAction SilentlyContinue`).join('; ');
      spawnSync(psPath(), ['-NoProfile', '-NonInteractive', '-Command', killCmd], { windowsHide: true });
      await sleep(300);
    } else {
      await sleep(200);
    }
    try {
      fs.rmSync(outDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup if Windows Defender holds brief read handle
    }
  }
}

module.exports = { runTauriSmoke, resolveExePath };

if (require.main === module) {
  runTauriSmoke().catch(err => {
    console.error('Tauri smoke check failed:', err.message || err);
    process.exitCode = 1;
  });
}
