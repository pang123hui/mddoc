param([Parameter(Mandatory=$true)][string]$Dotnet)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$env:DOTNET_CLI_HOME=Join-Path $repo 'test-output/webview2-recent-tests/dotnet-home'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
& $Dotnet build (Join-Path $PSScriptRoot 'RecentDocuments.Tests.csproj') -c Release "-p:BaseIntermediateOutputPath=$repo/test-output/webview2-recent-tests/obj/" "-p:BaseOutputPath=$repo/test-output/webview2-recent-tests/bin/"
if($LASTEXITCODE){throw 'Recent document test build failed'}
$data=Join-Path $repo ('test-output/webview2-recent-tests/run-'+[guid]::NewGuid().ToString('N'))
& $Dotnet (Join-Path $repo 'test-output/webview2-recent-tests/bin/Release/net8.0/RecentDocuments.Tests.dll') $data
if($LASTEXITCODE){throw 'Recent document tests failed'}
