@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [preview] 未检测到 Node.js 环境，请先安装 Node.js 18+ 后重试。
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo [preview] 正在安装项目依赖...
  call npm.cmd install
  if errorlevel 1 (
    echo [preview] 依赖安装失败，请检查网络与 Node 环境。
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [preview] 正在构建静态产物并执行门禁校验...
  call npm.cmd run build
  if errorlevel 1 (
    echo [preview] 构建失败，请查看错误输出。
    pause
    exit /b 1
  )
)

echo [preview] 正在启动 2027魔法上网 本地静态预览服务...
node scripts/local-preview.mjs --open
if errorlevel 1 pause
