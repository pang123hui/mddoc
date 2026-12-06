#requires -Version 5.1
# Isolated, small fixtures only. Leaves all evidence in test-output; no cleanup.
# Uses this host's executable without changing execution policy.
[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$output = Join-Path $repo 'test-output'
$cursor = $output
while ($cursor) {
    if (Test-Path -LiteralPath $cursor) {
        if (((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Unsafe test parent: $cursor"
        }
    }
    $cursor = Split-Path $cursor -Parent
}
$base = Join-Path $output ('handoff-check-' + [guid]::NewGuid().ToString('N'))
[void](New-Item -ItemType Directory -Path $base)
$hostExe = (Get-Process -Id $PID).Path
$utf8 = New-Object Text.UTF8Encoding($false)
$results = @()

function New-Fixture([string]$Name) {
    $case = Join-Path $base $Name
    $scripts = Join-Path $case 'scripts'
    $runtime = Join-Path $case 'dist/win-unpacked'
    [void](New-Item -ItemType Directory -Path $scripts, $runtime)
    Copy-Item -LiteralPath (Join-Path $repo 'scripts/verify-portable.ps1') -Destination $scripts
    $files = @()
    foreach ($i in 1..76) {
        $relative = 'file{0:D3}.bin' -f $i
        $path = Join-Path $runtime $relative
        [IO.File]::WriteAllText($path, "fixture-$i", $utf8)
        $files += [pscustomobject]@{path=$relative;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash}
    }
    return [pscustomobject]@{Case=$case;Scripts=$scripts;Runtime=$runtime;Manifest=[pscustomobject]@{schemaVersion=1;version='0.3.10';fileCount=76;files=$files}}
}
function Save-Manifest($Fixture) {
    [IO.File]::WriteAllText((Join-Path $Fixture.Scripts 'portable-manifest.json'), ($Fixture.Manifest | ConvertTo-Json -Depth 5), $utf8)
}
function Run-Case($Fixture, [bool]$Pass, [string]$Diagnostic, [string]$OverrideRoot = '') {
    $scriptPath = Join-Path $Fixture.Scripts 'verify-portable.ps1'
    $arguments = @('-NoProfile', '-File', $scriptPath)
    if ($OverrideRoot) { $arguments += @('-PortableRoot', $OverrideRoot) }
    Push-Location $env:SystemRoot
    try {
        $lines = @(& $hostExe @arguments 2>&1)
        $code = $LASTEXITCODE
    } finally { Pop-Location }
    $text = $lines -join "`n"
    [IO.File]::WriteAllText((Join-Path $Fixture.Case 'result.txt'), "Exit=$code`n$text", $utf8)
    if (($Pass -and $code -ne 0) -or (-not $Pass -and $code -eq 0) -or $text -notmatch $Diagnostic) {
        throw "Case $(Split-Path $Fixture.Case -Leaf) failed expectations: exit=$code $text"
    }
    $script:results += "PASS: $(Split-Path $Fixture.Case -Leaf) (exit $code)"
}

$f = New-Fixture 'valid-default-nonrepo-cwd'; Save-Manifest $f; Run-Case $f $true 'all 76'
$f = New-Fixture 'valid-explicit-root'; Save-Manifest $f; Run-Case $f $true 'all 76' $f.Runtime
$f = New-Fixture 'missing-file'; $f.Manifest.files[0].path = 'missing.bin'; Save-Manifest $f; Run-Case $f $false 'failed verification'
$f = New-Fixture 'tampered-file'; [IO.File]::WriteAllText((Join-Path $f.Runtime 'file001.bin'), 'changed', $utf8); Save-Manifest $f; Run-Case $f $false 'SHA256 mismatch'

$badPaths = @('../escape.bin', '/absolute.bin', 'C:/absolute.bin', 'folder\file.bin', 'file.bin:stream', 'data/private.bin', 'folder/../file.bin', 'NUL.txt', 'file.bin.', '//server/share')
$i = 0
foreach ($bad in $badPaths) {
    $i++; $f = New-Fixture "invalid-path-$i"; $f.Manifest.files[0].path = $bad
    Save-Manifest $f; Run-Case $f $false '(Invalid|Unsafe) manifest path'
}
$f = New-Fixture 'duplicate-case-path'; $f.Manifest.files[1].path = 'FILE001.BIN'; Save-Manifest $f; Run-Case $f $false 'Duplicate manifest path'
$f = New-Fixture 'wrong-version'; $f.Manifest.version = '0.3.11'; Save-Manifest $f; Run-Case $f $false 'Unsupported manifest'
$f = New-Fixture 'wrong-count'; $f.Manifest.fileCount = 75; Save-Manifest $f; Run-Case $f $false 'exactly 76'
$f = New-Fixture 'wrong-hash'; $f.Manifest.files[0].sha256 = 'invalid'; Save-Manifest $f; Run-Case $f $false 'Invalid SHA256'
$f = New-Fixture 'malformed-json'; [IO.File]::WriteAllText((Join-Path $f.Scripts 'portable-manifest.json'), '{bad json', $utf8); Run-Case $f $false 'FAIL:'

# Junctions point only to synthetic fixture directories. No admin rights required.
$f = New-Fixture 'linked-child'; [void](New-Item -ItemType Junction -Path (Join-Path $f.Runtime 'linked') -Target $f.Runtime)
$f.Manifest.files[0].path = 'linked/file001.bin'; Save-Manifest $f; Run-Case $f $false 'Link/reparse point rejected'
$f = New-Fixture 'linked-root'; $link = Join-Path $f.Case 'linked-root'
[void](New-Item -ItemType Junction -Path $link -Target $f.Runtime); Save-Manifest $f; Run-Case $f $false 'Link/reparse point rejected' $link
$f = New-Fixture 'linked-ancestor'; $link = Join-Path $f.Case 'linked-dist'
[void](New-Item -ItemType Junction -Path $link -Target (Split-Path $f.Runtime -Parent)); Save-Manifest $f; Run-Case $f $false 'Link/reparse point rejected' (Join-Path $link 'win-unpacked')
$f = New-Fixture 'data-link-and-extra-ignored'
[void](New-Item -ItemType Junction -Path (Join-Path $f.Runtime 'data') -Target $f.Runtime)
[IO.File]::WriteAllText((Join-Path $f.Runtime 'extra.bin'), 'unlisted', $utf8)
Save-Manifest $f; Run-Case $f $true 'Extra files and user data were not scanned'

$summary = "Host: $($PSVersionTable.PSVersion)`n" + ($results -join "`n") + "`nTotal: $($results.Count) passed`nEvidence: $base"
[IO.File]::WriteAllText((Join-Path $base 'summary.txt'), $summary, $utf8)
Write-Output $summary
