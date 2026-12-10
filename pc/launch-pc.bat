@echo off
cd /d "%~dp0\.."
if not exist "pc\dist\index.html" (
  echo Building PC desktop bundle...
  call npm.cmd run build:pc
)
call npm.cmd run start:pc
