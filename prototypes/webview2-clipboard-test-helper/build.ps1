param([Parameter(Mandatory=$true)][string]$Dotnet)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$env:DOTNET_CLI_HOME=Join-Path $repo 'test-output/webview2-clipboard-test-helper/dotnet-home'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
& $Dotnet build (Join-Path $PSScriptRoot 'ClipboardTestHelper.csproj') -c Release --configfile (Join-Path $PSScriptRoot 'NuGet.Config') "-p:BaseIntermediateOutputPath=$repo/test-output/webview2-clipboard-test-helper/obj/" "-p:BaseOutputPath=$repo/test-output/webview2-clipboard-test-helper/bin/"
if($LASTEXITCODE){throw 'Helper build failed'}
& $Dotnet (Join-Path $repo 'test-output/webview2-clipboard-test-helper/bin/Release/net8.0-windows/ClipboardTestHelper.dll') --self-test
if($LASTEXITCODE){throw 'Helper no-clipboard self-test failed'}
