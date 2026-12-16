@echo off
setlocal
pushd "%~dp0"

rem ===========================================================================
rem  Launcher - multi-profile-browser
rem
rem  Encoding note: this file is intentionally pure ASCII, CRLF, no BOM.
rem  cmd.exe reads .bat files with the console OEM codepage (936 on zh-CN
rem  Windows, 65001 on UTF-8 beta systems), so any non-ASCII byte here would
rem  render as mojibake on at least one of those. ASCII-only is codepage-proof.
rem  A UTF-8 BOM is worse still: cmd would try to execute the BOM as part of
rem  the first command and fail with "'i??@echo' is not recognized".
rem ===========================================================================

set "ELECTRON_BIN=%~dp0node_modules\electron\dist\electron.exe"

rem Electron inherits ELECTRON_RUN_AS_NODE from the parent shell in this
rem environment, which silently downgrades the GUI binary into a plain Node
rem process: require('electron') then returns a path string instead of the
rem API object and startup dies on app.getPath(). Clearing it is mandatory.
set "ELECTRON_RUN_AS_NODE="

if exist "%ELECTRON_BIN%" goto launch
call :install
if errorlevel 1 goto fail

:launch
if /i "%~1"=="smoke" (
  echo [run] smoke test - artifacts go to .\smoke\
  "%ELECTRON_BIN%" . --smoke
) else if /i "%~1"=="smoke-restore" (
  echo [run] restore smoke - reuses .\smoke\userdata from the previous run
  "%ELECTRON_BIN%" . --smoke-restore
) else (
  echo [run] starting multi-profile-browser...
  "%ELECTRON_BIN%" .
)
if errorlevel 1 goto fail

popd
exit /b 0

:install
echo [setup] electron binary not found, installing dependencies...
where npm >nul 2>nul
if errorlevel 1 (
  echo [error] npm not found. Install Node.js 18 or newer first.
  exit /b 1
)
set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo [error] npm install failed. Check the network and retry.
  exit /b 1
)
exit /b 0

:fail
echo.
echo [failed] see the messages above.
pause
popd
exit /b 1
