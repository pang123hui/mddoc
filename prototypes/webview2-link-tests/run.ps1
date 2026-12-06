param([Parameter(Mandatory=$true)][string]$Dotnet)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$env:DOTNET_CLI_HOME=Join-Path $repo 'test-output/webview2-link-tests/dotnet-home'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
& $Dotnet build (Join-Path $PSScriptRoot 'ExternalLinkPolicy.Tests.csproj') -c Release "-p:BaseIntermediateOutputPath=$repo/test-output/webview2-link-tests/obj/" "-p:BaseOutputPath=$repo/test-output/webview2-link-tests/bin/"
if($LASTEXITCODE){throw 'External link policy test build failed'}
& $Dotnet (Join-Path $repo 'test-output/webview2-link-tests/bin/Release/net8.0/ExternalLinkPolicy.Tests.dll')
if($LASTEXITCODE){throw 'External link policy tests failed'}