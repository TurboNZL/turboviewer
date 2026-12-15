@echo off
rem The browser starts this for TurboViewer (native messaging); it runs the helper in Windows PowerShell. Arguments from the browser are not passed on.
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0turboviewer-updater.ps1"
