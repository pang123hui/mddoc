param([Parameter(Mandatory=$true)][string]$Dotnet)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$env:DOTNET_CLI_HOME=Join-Path $repo 'test-output/webview2-localization-tests/dotnet-home'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
& $Dotnet build (Join-Path $PSScriptRoot 'Localization.Tests.csproj') -c Release "-p:BaseIntermediateOutputPath=$repo/test-output/webview2-localization-tests/obj/" "-p:BaseOutputPath=$repo/test-output/webview2-localization-tests/bin/"
if($LASTEXITCODE){throw 'Localization test build failed'}
& $Dotnet (Join-Path $repo 'test-output/webview2-localization-tests/bin/Release/net8.0/Localization.Tests.dll')
if($LASTEXITCODE){throw 'Localization tests failed'}
