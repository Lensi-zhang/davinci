@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 18 或更高版本：https://nodejs.org
  pause
  exit /b 1
)

if not exist dist\index.html (
  echo [1/2] 正在安装依赖...
  call npm install
  if errorlevel 1 (
    echo [错误] 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
  echo [2/2] 正在构建界面...
  call npm run build
  if errorlevel 1 (
    echo [错误] 构建失败，请查看上方错误信息。
    pause
    exit /b 1
  )
)

start "" http://localhost:5178
node server.mjs
pause
