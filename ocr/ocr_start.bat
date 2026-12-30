@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0ocr_start.ps1"
set "OCR_EXIT=%errorlevel%"
if not "%OCR_EXIT%"=="0" pause
exit /b %OCR_EXIT%
