#requires -Version 5.1
<#
.SYNOPSIS
Read-only SHA256 check of the tracked MdDoc 0.3.10 portable runtime.
.DESCRIPTION
No Git, Node, network, application launch, or recursive directory scan is used.
Only manifest-listed files are read. Extra files (including data) are not checked.
This detects differences from the supplied manifest; it is NOT a digital signature
or proof of publisher authenticity. Obtain the script and manifest from a trusted
checkout. Updating a release requires explicit review of version and all hashes.
Do not modify execution policy to run this tool. Run only where scripts are allowed.
.PARAMETER PortableRoot
Runtime directory. Defaults to ../dist/win-unpacked relative to this script.
Local filesystem directories only; reparse points in every ancestor are rejected.
#>
[CmdletBinding()]
param([string]$PortableRoot = (Join-Path $PSScriptRoot '../dist/win-unpacked'))

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-PlainPath([string]$Path, [bool]$Directory) {
    # Inspect from the drive root downward, before touching any child of a link.
    $driveRoot = [IO.Path]::GetPathRoot($Path)
    if ($driveRoot -notmatch '^[A-Za-z]:\\$') { throw 'Only local drive paths are supported.' }
    $parts = $Path.Substring($driveRoot.Length).Split([char]'\')
    $current = $driveRoot
    $all = @($driveRoot)
    foreach ($part in $parts) {
        if ($part.Length -gt 0) { $current = [IO.Path]::Combine($current, $part); $all += $current }
    }
    foreach ($candidate in $all) {
        $item = Get-Item -LiteralPath $candidate -Force -ErrorAction Stop
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Link/reparse point rejected: $candidate"
        }
        if ($candidate -ne $Path -and -not $item.PSIsContainer) { throw "Not a directory: $candidate" }
    }
    if ([bool]$item.PSIsContainer -ne $Directory) { throw "Unexpected file/directory type: $Path" }
}

try {
    if ([string]::IsNullOrWhiteSpace($PortableRoot)) { throw 'PortableRoot must not be empty.' }
    if (-not [IO.Path]::IsPathRooted($PortableRoot)) {
        $PortableRoot = Join-Path (Get-Location).Path $PortableRoot
    }
    $root = [IO.Path]::GetFullPath($PortableRoot).TrimEnd([char]'\')
    Assert-PlainPath $root $true
    $manifestPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'portable-manifest.json'))
    Assert-PlainPath $manifestPath $false
    $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($manifest.schemaVersion -ne 1 -or $manifest.version -cne '0.3.10') {
        throw 'Unsupported manifest schema or release (expected 0.3.10).'
    }
    if ($manifest.fileCount -ne 76 -or @($manifest.files).Count -ne 76) {
        throw 'Release 0.3.10 requires exactly 76 manifest entries.'
    }
    $seen = @{}
    $validated = @()
    # Validate the ENTIRE manifest before reading any runtime file.
    foreach ($entry in $manifest.files) {
        if ($entry.path -isnot [string] -or $entry.sha256 -isnot [string]) { throw 'Invalid manifest entry types.' }
        $relative = $entry.path
        if ($relative -notmatch '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$') { throw "Invalid manifest path: $relative" }
        foreach ($part in $relative.Split([char]'/')) {
            if ($part -eq '.' -or $part -eq '..' -or $part.EndsWith('.') -or
                $part -ieq 'data' -or $part -match '^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])([.]|$)') {
                throw "Unsafe manifest path: $relative"
            }
        }
        if ($seen.ContainsKey($relative)) { throw "Duplicate manifest path: $relative" }
        $seen[$relative] = $true
        if ($entry.sha256 -notmatch '^[a-fA-F0-9]{64}$') { throw "Invalid SHA256: $relative" }
        $full = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $relative.Replace('/', '\')))
        if (-not $full.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) { throw "Path escapes runtime: $relative" }
        $validated += [pscustomobject]@{ Path = $full; Relative = $relative; Hash = $entry.sha256 }
    }
    $failures = 0
    foreach ($entry in $validated) {
        try {
            Assert-PlainPath $entry.Path $false
            $actual = (Get-FileHash -LiteralPath $entry.Path -Algorithm SHA256).Hash
            if ($actual -ine $entry.Hash) { throw "SHA256 mismatch: $($entry.Relative)" }
        } catch {
            $failures++
            Write-Output "FAIL: $($_.Exception.Message)"
        }
    }
    if ($failures -gt 0) { throw "$failures of 76 runtime files failed verification." }
    Write-Output 'PASS: MdDoc 0.3.10, all 76 manifest-listed runtime files match SHA256.'
    Write-Output 'Extra files and user data were not scanned. This is not signature verification or functional acceptance.'
    exit 0
} catch {
    Write-Output "FAIL: $($_.Exception.Message)"
    exit 1
}
