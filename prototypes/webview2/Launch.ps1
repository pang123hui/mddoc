param([switch]$CheckOnly,[string]$DotnetExecutable=(Join-Path $env:ProgramFiles 'dotnet/dotnet.exe'),[string[]]$Documents=@())
$ErrorActionPreference='Stop'
if(!(Test-Path -LiteralPath $DotnetExecutable -PathType Leaf)){throw '需要 .NET 8 Desktop Runtime x64，请从微软官方网站安装；此启动器不会安装任何组件。'}
$runtimes=& $DotnetExecutable --list-runtimes
if(!($runtimes -match '^Microsoft.WindowsDesktop.App 8\.')){throw '未找到 .NET 8 Desktop Runtime x64，此实验性应用依赖该运行时，暂时无法启动。'}
if($CheckOnly){Write-Output '已检测到 .NET Desktop Runtime 8。启动时将由宿主检查 WebView2 是否可用。';exit 0}
$exe=Join-Path $PSScriptRoot 'MdDoc.WebView2.Prototype.exe'
& $exe @Documents
