@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0streaming-layer\start_background_streaming.ps1"
if errorlevel 1 pause
