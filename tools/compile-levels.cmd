@echo off
setlocal
if not exist .test-output mkdir .test-output
for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSROOT=%%i"
if not defined VSROOT exit /b 1
call "%VSROOT%\VC\Auxiliary\Build\vcvars64.bat" >nul
cl /std:c++20 /EHsc /O2 /nologo /Fo.test-output\levels.obj /Fe.test-output\levels.exe tools\window-levels.cpp
