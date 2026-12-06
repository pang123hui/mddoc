param([string]$Dotnet = '', [string]$OutputRoot = '')
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if (!$Dotnet) { $Dotnet = Join-Path $repo 'test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe' }
if (!(Test-Path -LiteralPath $Dotnet)) { throw 'Pass -Dotnet with an installed .NET 8 SDK. This script installs nothing.' }
if (!$OutputRoot) { $OutputRoot = Join-Path $repo 'test-output/webview2-paste-transaction-tests' }
$OutputRoot = [IO.Path]::GetFullPath($OutputRoot)
$env:DOTNET_CLI_HOME = Join-Path $OutputRoot 'dotnet-home'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE = '1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
$project = Join-Path $PSScriptRoot 'PasteTransaction.Tests.csproj'
$paths = @("-p:BaseIntermediateOutputPath=$OutputRoot/obj/", "-p:BaseOutputPath=$OutputRoot/bin/")
# No PackageReference and cleared sources: restore/build need no package network access.
& $Dotnet restore $project --configfile (Join-Path $PSScriptRoot 'NuGet.Config') @paths
if ($LASTEXITCODE) { throw 'Paste transaction test restore failed' }
& $Dotnet build $project -c Release --no-restore @paths
if ($LASTEXITCODE) { throw 'Paste transaction test build failed' }
& $Dotnet (Join-Path $OutputRoot 'bin/Release/net8.0/PasteTransaction.Tests.dll') (Join-Path $OutputRoot 'report.json') $repo
if ($LASTEXITCODE) { throw 'Paste transaction tests failed' }
