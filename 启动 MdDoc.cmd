@echo off
setlocal
if not exist "%~dp0dist\win-unpacked\MdDoc.exe" (
  echo MdDoc has not been built on this computer.
  echo Run build-update.bat first, then launch MdDoc again.
  pause
  exit /b 1
)
start "" "%~dp0dist\win-unpacked\MdDoc.exe"
exit /b %ERRORLEVEL%