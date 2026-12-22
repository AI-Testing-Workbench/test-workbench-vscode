@echo off
rem test-workbench_change - new file
setlocal
set "RUNTIME=%~dp0..\resources\app\resources\dsh-agent"
if not defined DSH_HOME set "DSH_HOME=%USERPROFILE%\.testagent-dsh"
"%RUNTIME%\node\node.exe" "%RUNTIME%\app\node_modules\@deepseek-ai\dsh\lib\bin.js" %*
exit /b %ERRORLEVEL%
