@echo off
REM Preview site: local pages + TEST database only. See preview_server.js
chcp 65001 >nul
cd /d "%~dp0"
if exist "..\grabber\node_syncer\node.exe" (
  "..\grabber\node_syncer\node.exe" "preview_server.js"
) else (
  node "preview_server.js"
)
echo.
pause
