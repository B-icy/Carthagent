@echo off
setlocal
set "_prog=node"
if exist "%~dp0..\..\..\..\node.exe" set "_prog=%~dp0..\..\..\..\node.exe"
"%_prog%" "%~dp0codex-rewards.mjs" hook
exit /b %ERRORLEVEL%
