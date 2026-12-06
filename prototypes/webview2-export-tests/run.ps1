param([string]$Dotnet='')
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if(!$Dotnet){$Dotnet=Join-Path $repo 'test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe'}
$env:DOTNET_CLI_HOME=Join-Path $repo 'test-output/webview2/dotnet-home'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
# References the official package restored by the prototype's locked restore.
if(!(Test-Path (Join-Path $repo 'test-output/webview2/nuget/anglesharp/1.10.1/lib/net8.0/AngleSharp.dll'))){throw 'Build the prototype with its locked restore first.'}
& $Dotnet build (Join-Path $PSScriptRoot 'ExportContent.Tests.csproj') -c Release "-p:BaseIntermediateOutputPath=$repo/test-output/webview2-export-tests/obj/" "-p:BaseOutputPath=$repo/test-output/webview2-export-tests/bin/"
if($LASTEXITCODE){throw 'Export content test build failed'}
& $Dotnet (Join-Path $repo 'test-output/webview2-export-tests/bin/Release/net8.0-windows/ExportContent.Tests.dll')
if($LASTEXITCODE){throw 'Export content security tests failed'}
