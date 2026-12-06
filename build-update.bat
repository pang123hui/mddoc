@echo off
setlocal
set "MDDOC_NO_PAUSE="
if /i "%~1"=="--no-pause" set "MDDOC_NO_PAUSE=1"
pushd "%~dp0"
if errorlevel 1 (
  echo ERROR: Cannot open the MdDoc source directory.
  exit /b 1
)
where node.exe >nul 2>&1
if errorlevel 1 (
  echo ERROR: Install Node.js 24 LTS x64 from https://nodejs.org/ and reopen this file.
  set "MDDOC_EXIT=1"
  goto finish
)
node.exe "%~dp0scripts\update-windows.js"
set "MDDOC_EXIT=%ERRORLEVEL%"
:finish
popd
if not defined MDDOC_NO_PAUSE pause
exit /b %MDDOC_EXIT%