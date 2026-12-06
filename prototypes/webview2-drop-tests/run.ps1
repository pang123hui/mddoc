param([Parameter(Mandatory=$true)][string]$Dotnet)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_CLI_HOME=Join-Path $repo 'test-output/webview2/dotnet-home'
$out=Join-Path $repo 'test-output/webview2-drop-tests'
& $Dotnet build (Join-Path $PSScriptRoot 'DropTickets.Tests.csproj') "-p:BaseIntermediateOutputPath=$out/obj/" "-p:BaseOutputPath=$out/bin/"
if($LASTEXITCODE){throw 'Drop ticket test build failed'}
& $Dotnet (Join-Path $out 'bin/Debug/net8.0/DropTickets.Tests.dll')
if($LASTEXITCODE){throw 'Drop ticket tests failed'}
