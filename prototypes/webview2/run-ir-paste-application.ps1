param([string]$Dotnet = '')
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if (!$Dotnet) { $Dotnet = Join-Path $repo 'test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe' }
# Rebuild the exact linked core/codec offline and run its independent wire suite first.
& (Join-Path $repo 'prototypes/webview2-paste-wire-tests/run.ps1') -Dotnet $Dotnet
if ($LASTEXITCODE) { throw 'Paste wire prerequisites failed' }
$dll = Join-Path $repo 'test-output/webview2-paste-wire-tests/bin/Release/net8.0/PasteWire.Tests.dll'
& node (Join-Path $PSScriptRoot 'ir-paste-application-test.js') $Dotnet $dll
if ($LASTEXITCODE) { throw 'Isolated IR paste application checks failed' }
