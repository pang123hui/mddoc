$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$source=(Resolve-Path (Join-Path $repo 'test-output/webview2/Release')).Path
[xml]$versionFile=Get-Content -Raw (Join-Path $PSScriptRoot 'Version.props')
$version=[string]$versionFile.Project.PropertyGroup.Version
if($version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid prototype version'}
$builtVersion=[Diagnostics.FileVersionInfo]::GetVersionInfo((Join-Path $source 'MdDoc.WebView2.Prototype.dll')).ProductVersion
if($builtVersion -ne "$version-webview2-PROTOTYPE"){throw 'Release build version differs from Version.props; rebuild before packaging'}
$zip=Join-Path $repo "test-output/webview2/MdDoc-WebView2-Prototype-$version-Windows-x64.zip"
if(Test-Path -LiteralPath $zip){throw 'Archive already exists; choose a new output name rather than overwriting it.'}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$allowedRoot=@('PROTOTYPE-CHANGELOG.md','HOST-COMPONENT-NOTICES.txt','MdDoc.WebView2.Prototype.exe','MdDoc.WebView2.Prototype.dll','MdDoc.WebView2.Prototype.pdb','MdDoc.WebView2.Prototype.deps.json','MdDoc.WebView2.Prototype.runtimeconfig.json','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.Core.xml','Microsoft.Web.WebView2.WinForms.dll','Microsoft.Web.WebView2.WinForms.xml','WebView2Loader.dll','AngleSharp.dll','ANGLESHARP-LICENSE.txt','bridge.js','Launch.ps1','README.md','LICENSE','THIRD-PARTY-NOTICES.txt','WEBVIEW2-SDK-LICENSE.txt')
$files=@(Get-ChildItem -LiteralPath $source -File -Recurse | Where-Object { $relative=[IO.Path]::GetRelativePath($source,$_.FullName);$relative.StartsWith('ui\') -or $allowedRoot.Contains($relative) })
$stream=[IO.File]::Open($zip,[IO.FileMode]::CreateNew)
$archive=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create)
try{foreach($file in $files){if($file.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Reparse point in package'};$relative=[IO.Path]::GetRelativePath($source,$file.FullName).Replace('\','/');[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.FullName,('MdDoc-WebView2-Prototype/'+$relative),[IO.Compression.CompressionLevel]::Optimal)|Out-Null}}finally{$archive.Dispose();$stream.Dispose()}
$result=[pscustomobject]@{zip=$zip;zipBytes=(Get-Item -LiteralPath $zip).Length;fileCount=$files.Count;uncompressedBytes=($files|Measure-Object Length -Sum).Sum;sha256=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash;runtimeIncluded=$false;webviewRuntimeIncluded=$false;note='Experimental non-equivalent feature subset. No profile or test documents included.'}
$result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $repo "test-output/webview2/package-manifest-$version.json") -Encoding utf8
$result | ConvertTo-Json
