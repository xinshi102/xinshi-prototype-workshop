@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PORT=%WORKSHOP_PORT%"
if "%PORT%"=="" set "PORT=4367"
set "URL=http://127.0.0.1:%PORT%/"

where node >nul 2>nul
if errorlevel 1 (
  echo 未检测到 Node.js，请先安装 Node.js 22+。
  pause
  exit /b 1
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%URL%api/status' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if %errorlevel%==0 (
  start "" "%URL%"
  exit /b 0
)

set "NEED_INSTALL=0"
if not exist "node_modules\grapesjs\dist\grapes.min.js" set "NEED_INSTALL=1"
if not exist "node_modules\fflate\package.json" set "NEED_INSTALL=1"
if not exist "node_modules\@modelcontextprotocol\sdk\package.json" set "NEED_INSTALL=1"
if not exist "node_modules\playwright-core\package.json" set "NEED_INSTALL=1"

if "%NEED_INSTALL%"=="1" (
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    echo 依赖安装失败，请检查网络连接或 Node.js/npm 环境。
    pause
    exit /b 1
  )
)

node server.mjs --open
if errorlevel 1 (
  pause
  exit /b 1
)
