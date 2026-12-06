param([Parameter(Mandatory=$true)][string]$Dotnet,[Parameter(ValueFromRemainingArguments=$true)][string[]]$HelperArgs)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
$env:DOTNET_CLI_HOME=Join-Path $repo 'test-output/webview2-clipboard-test-helper/dotnet-home'
& $Dotnet (Join-Path $repo 'test-output/webview2-clipboard-test-helper/bin/Release/net8.0-windows/ClipboardTestHelper.dll') @HelperArgs
exit $LASTEXITCODE
