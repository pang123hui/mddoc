param([Parameter(Mandatory=$true)][string]$Dotnet)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$env:DOTNET_CLI_HOME=Join-Path $repo 'test-output/webview2-session-tests/dotnet-home'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
& $Dotnet build (Join-Path $PSScriptRoot 'SessionStore.Tests.csproj') -c Release "-p:BaseIntermediateOutputPath=$repo/test-output/webview2-session-tests/obj/" "-p:BaseOutputPath=$repo/test-output/webview2-session-tests/bin/"
if($LASTEXITCODE){throw 'Session test build failed'}
$data=Join-Path $repo ('test-output/webview2-session-tests/run-'+[guid]::NewGuid().ToString('N'))
& $Dotnet (Join-Path $repo 'test-output/webview2-session-tests/bin/Release/net8.0/SessionStore.Tests.dll') $data
if($LASTEXITCODE){throw 'Session persistence tests failed'}
