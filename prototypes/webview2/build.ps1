param([ValidateSet('Debug','Release','Profile')][string]$Configuration='Release',[string]$Dotnet='',[string]$OutputRoot='')
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if(!$OutputRoot){$OutputRoot=Join-Path $repo "test-output/webview2"}
$OutputRoot=[IO.Path]::GetFullPath($OutputRoot)
$out=Join-Path $OutputRoot $Configuration
$active=@(Get-Process -Name "MdDoc.WebView2.Prototype" -ErrorAction SilentlyContinue | Where-Object { $_.Path -and [IO.Path]::GetDirectoryName($_.Path) -eq $out }); if($active.Count){throw "Build output is in use. Choose a separate -OutputRoot; do not close user windows."}
if(!$Dotnet){$Dotnet=Join-Path $repo 'test-output/dotnet-sdk-8.0.427/sdk/dotnet.exe'}
if(!(Test-Path -LiteralPath $Dotnet)){throw 'Pass -Dotnet with an installed .NET SDK 8 executable. This script does not install system components.'}
$env:DOTNET_CLI_HOME=Join-Path $repo 'test-output/webview2/dotnet-home'
$env:NUGET_PACKAGES=Join-Path $repo 'test-output/webview2/nuget'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
& $Dotnet restore (Join-Path $PSScriptRoot 'MdDoc.WebView2.csproj') -r win-x64 --locked-mode "-p:BaseIntermediateOutputPath=$OutputRoot/obj/" "-p:BaseOutputPath=$OutputRoot/bin/"
if($LASTEXITCODE){throw 'Locked dependency restore failed'}
& $Dotnet publish (Join-Path $PSScriptRoot 'MdDoc.WebView2.csproj') -c $Configuration -r win-x64 --self-contained false --no-restore -o $out "-p:BaseIntermediateOutputPath=$OutputRoot/obj/" "-p:BaseOutputPath=$OutputRoot/bin/"
if($LASTEXITCODE){throw 'Build failed'}
$ui=Join-Path $out 'ui'
New-Item -ItemType Directory -Force $ui | Out-Null
& robocopy (Join-Path $repo 'src/ui') $ui /E /XF '*.map' '*.d.ts' 'help-data.json' /XD .git | Out-Null
if($LASTEXITCODE -ge 8){throw 'Frontend copy failed'}
& node (Join-Path $PSScriptRoot 'adapt-ui.js') $ui
if($LASTEXITCODE){throw 'Prototype UI adaptation failed'}
& node (Join-Path $PSScriptRoot 'patch-heading-ids.js') $ui
if($LASTEXITCODE){throw 'Prototype heading-ID adaptation failed'}
# Match stable packaging exclusions; do not change src/ui or dist.
foreach($relative in @('vendor/vditor/dist/index.js','vendor/vditor/dist/method.js')){ $p=Join-Path $ui $relative;if(Test-Path -LiteralPath $p){Remove-Item -LiteralPath $p} }
& node (Join-Path $PSScriptRoot 'word-build.js') $ui
if($LASTEXITCODE){throw 'Local Word bundle build failed'}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'licenses/AngleSharp-LICENSE.txt') -Destination (Join-Path $out 'ANGLESHARP-LICENSE.txt')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'bridge.js') -Destination $out
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Launch.ps1') -Destination $out
foreach($file in @('LICENSE','THIRD-PARTY-NOTICES.txt')){Copy-Item -LiteralPath (Join-Path $repo $file) -Destination $out}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'README.md') -Destination $out
Copy-Item -LiteralPath (Join-Path $env:NUGET_PACKAGES 'microsoft.web.webview2/1.0.4314.35/LICENSE.txt') -Destination (Join-Path $out 'WEBVIEW2-SDK-LICENSE.txt')
Write-Output "Built: $out"

foreach($name in @('PROTOTYPE-CHANGELOG.md','HOST-COMPONENT-NOTICES.txt')){Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $out}
