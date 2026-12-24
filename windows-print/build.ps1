<#
  Builds EDU POS Печать and puts it where the site gives it from: frontend/public/downloads.
  Needs Visual Studio 2022 (or its Build Tools) with «Разработка классических приложений .NET».

    powershell -ExecutionPolicy Bypass -File windows-print/build.ps1            build only
    powershell -ExecutionPolicy Bypass -File windows-print/build.ps1 -Publish   and update the file on the site
#>
param([switch]$Publish)
$ErrorActionPreference = 'Stop'

$where = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$msbuild = & $where -latest -products * -requires Microsoft.Component.MSBuild -find 'MSBuild\**\Bin\MSBuild.exe' | Select-Object -First 1
if (-not $msbuild) { throw 'MSBuild was not found: install Visual Studio 2022 Build Tools' }

& $msbuild (Join-Path $PSScriptRoot 'EduPosPrint.csproj') -t:Build -p:Configuration=Release -v:minimal -nologo -clp:ErrorsOnly`;Summary
if ($LASTEXITCODE) { throw "The build failed ($LASTEXITCODE)" }

$exe = Join-Path $PSScriptRoot 'bin\Release\EduPosPrint.exe'
$version = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).FileVersion
Write-Host ('{0}  {1}  {2:N0} KB' -f $exe, $version, ((Get-Item $exe).Length / 1KB))
if (-not $Publish) { return }

$downloads = Join-Path $PSScriptRoot '..\frontend\public\downloads'
New-Item -ItemType Directory -Force -Path $downloads | Out-Null
Copy-Item $exe (Join-Path $downloads 'edu-pos-print.exe') -Force
# vite.config.ts reads the version from here and computes the checksum itself.
[IO.File]::WriteAllText((Join-Path $downloads 'edu-pos-print.version'), $version + "`n", (New-Object Text.UTF8Encoding($false)))
Write-Host 'frontend/public/downloads is updated'
