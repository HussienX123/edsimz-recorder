@echo off
set "APP_EXE=%~dp0release\EdSimz Recorder\EdSimz Recorder.exe"
if exist "%APP_EXE%" (
  start "" "%APP_EXE%"
) else (
  pushd "%~dp0"
  call npm run package:win
  start "" "%APP_EXE%"
  popd
)
