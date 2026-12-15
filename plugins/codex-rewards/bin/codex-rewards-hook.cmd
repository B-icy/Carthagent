@echo off
setlocal
set "_prog="
if exist "%~dp0..\..\..\..\node.exe" set "_prog=%~dp0..\..\..\..\node.exe"
if not defined _prog for %%I in (node.exe) do set "_prog=%%~$PATH:I"
if not defined _prog exit /b 1
"%_prog%" "%~dp0codex-rewards.mjs" hook
exit /b %ERRORLEVEL%
