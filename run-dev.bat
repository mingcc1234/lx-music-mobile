@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
title LX Music 移动版 - 一键运行

echo ============================================
echo   LX Music 移动版 一键运行脚本
echo   检查环境 -^> 启动模拟器 -^> 启动 Metro -^> 安装运行
echo ============================================
echo.

:: ---------- 1. 检查 Node.js ----------
where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未找到 Node.js，请先安装 Node.js 18 或更高版本：https://nodejs.org/
    goto :fail
)
for /f "delims=" %%v in ('node -v') do echo [1/5] Node.js %%v

:: ---------- 2. 查找 JDK ----------
call :find_java
if errorlevel 1 goto :fail

:: ---------- 3. 查找 Android SDK ----------
call :find_sdk
if errorlevel 1 goto :fail

:: ---------- 4. 安装依赖、检测设备 ----------
if not exist "node_modules" (
    echo       未找到 node_modules，正在执行 npm install ...
    call npm install
    if errorlevel 1 (
        echo [错误] npm install 失败，请检查网络后重试。
        goto :fail
    )
)
call :ensure_device
if errorlevel 1 goto :fail

:: ---------- 5. 启动 Metro 并运行 ----------
call :ensure_metro
if errorlevel 1 goto :fail

echo.
echo 开始编译并安装到设备，请耐心等待...
echo.
call npm run dev
if errorlevel 1 (
    echo.
    echo [失败] 编译或安装失败，请查看上方日志。
    goto :fail
)
echo.
echo [完成] 应用已安装并启动。Metro 窗口请保持打开，关闭后应用将无法加载 JS。
pause
exit /b 0

:fail
echo.
pause
exit /b 1

:: ============================================
:: 查找 JDK，设置 JAVA_HOME 与 PATH
:: ============================================
:find_java
set "JAVA_EXE="
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\java.exe" set "JAVA_EXE=%JAVA_HOME%\bin\java.exe"

if not defined JAVA_EXE for /d %%d in ("%LOCALAPPDATA%\Programs\jdk-*") do if exist "%%~d\bin\java.exe" set "JAVA_EXE=%%~d\bin\java.exe"
if not defined JAVA_EXE for /d %%d in ("%ProgramFiles%\Eclipse Adoptium\jdk-*") do if exist "%%~d\bin\java.exe" set "JAVA_EXE=%%~d\bin\java.exe"
if not defined JAVA_EXE for /d %%d in ("%ProgramFiles%\Java\jdk-*") do if exist "%%~d\bin\java.exe" set "JAVA_EXE=%%~d\bin\java.exe"
if not defined JAVA_EXE for /d %%d in ("%ProgramFiles%\Microsoft\jdk-*") do if exist "%%~d\bin\java.exe" set "JAVA_EXE=%%~d\bin\java.exe"
if not defined JAVA_EXE if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe" set "JAVA_EXE=%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe"
if not defined JAVA_EXE if exist "%LOCALAPPDATA%\Programs\Android Studio\jbr\bin\java.exe" set "JAVA_EXE=%LOCALAPPDATA%\Programs\Android Studio\jbr\bin\java.exe"

if not defined JAVA_EXE (
    echo [错误] 未找到 JDK。本项目需要 JDK 17。
    echo        请单独安装 JDK 17 并设置 JAVA_HOME；新版 Android Studio 自带的 JBR 可能版本过新，Gradle 8.8 不支持。
    exit /b 1
)
for %%f in ("%JAVA_EXE%") do for %%d in ("%%~dpf..") do set "JAVA_HOME=%%~fd"
set "PATH=%JAVA_HOME%\bin;%PATH%"

set "JVER="
set "JMAJOR="
"%JAVA_EXE%" -version >"%TEMP%\lx_java_ver.txt" 2>&1
for /f "tokens=3" %%v in ('findstr /i "version" "%TEMP%\lx_java_ver.txt"') do if not defined JVER set "JVER=%%~v"
del "%TEMP%\lx_java_ver.txt" >nul 2>nul
for /f "tokens=1 delims=." %%m in ("%JVER%") do set "JMAJOR=%%m"
if "%JMAJOR%"=="1" for /f "tokens=2 delims=." %%m in ("%JVER%") do set "JMAJOR=%%m"
echo [2/5] Java %JVER%
if not "%JMAJOR%"=="17" echo       [提示] 推荐使用 JDK 17，当前为 %JMAJOR%，构建可能失败
exit /b 0

:: ============================================
:: 查找 Android SDK，设置 ANDROID_HOME 与 PATH
:: ============================================
:find_sdk
set "SDK="
if defined ANDROID_HOME if exist "%ANDROID_HOME%\platform-tools\adb.exe" set "SDK=%ANDROID_HOME%"
if not defined SDK if defined ANDROID_SDK_ROOT if exist "%ANDROID_SDK_ROOT%\platform-tools\adb.exe" set "SDK=%ANDROID_SDK_ROOT%"
if not defined SDK if exist "android\local.properties" (
    for /f "tokens=1,* delims==" %%a in ('findstr /b "sdk.dir=" "android\local.properties" 2^>nul') do set "SDK=%%b"
    if defined SDK set "SDK=!SDK:\:=:!"
    if defined SDK set "SDK=!SDK:\\=\!"
    if defined SDK if not exist "!SDK!\platform-tools\adb.exe" set "SDK="
)
if not defined SDK if exist "%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe" set "SDK=%LOCALAPPDATA%\Android\Sdk"

if not defined SDK (
    echo [错误] 未找到 Android SDK。
    echo        请安装 Android Studio 并在 SDK Manager 中安装 Android SDK Platform-Tools，
    echo        或设置环境变量 ANDROID_HOME 指向 SDK 目录。
    exit /b 1
)
set "ANDROID_HOME=%SDK%"
set "ANDROID_SDK_ROOT=%SDK%"
set "PATH=%SDK%\platform-tools;%SDK%\emulator;%PATH%"
echo [3/5] Android SDK: %SDK%
exit /b 0

:: ============================================
:: 检测已连接设备，没有则启动第一个模拟器
:: ============================================
:ensure_device
set "DEVICE="
set "UNAUTH="
for /f "skip=1 tokens=1,2" %%a in ('adb devices 2^>nul') do (
    if "%%b"=="device" set "DEVICE=%%a"
    if "%%b"=="unauthorized" set "UNAUTH=1"
)
if defined DEVICE (
    echo [4/5] 已连接设备: !DEVICE!
    exit /b 0
)
if defined UNAUTH (
    echo [错误] 检测到设备但未授权，请在手机上确认"允许 USB 调试"后重新运行。
    exit /b 1
)

set "AVD="
for /f "delims=" %%a in ('emulator -list-avds 2^>nul') do if not defined AVD set "AVD=%%a"
if not defined AVD (
    echo [错误] 未检测到已连接的设备，也没有可用的模拟器。
    echo        请用 USB 连接手机并开启 USB 调试，或在 Android Studio 中创建一个模拟器。
    exit /b 1
)

echo       未检测到设备，正在启动模拟器: !AVD!
start "" "%SDK%\emulator\emulator.exe" -avd "!AVD!"
echo       等待模拟器启动（首次启动可能需要几分钟）...
adb wait-for-device
set /a BOOT_WAIT=0
:wait_boot
set "BOOT="
for /f "delims=" %%b in ('adb shell getprop sys.boot_completed 2^>nul') do set "BOOT=%%b"
if "!BOOT!"=="1" (
    echo [4/5] 模拟器已就绪
    exit /b 0
)
set /a BOOT_WAIT+=1
if !BOOT_WAIT! GEQ 120 (
    echo [错误] 模拟器启动超时，请手动启动模拟器后重试。
    exit /b 1
)
timeout /t 2 /nobreak >nul
goto :wait_boot

:: ============================================
:: 检查 8081 端口，未运行则在新窗口启动 Metro
:: ============================================
:ensure_metro
netstat -ano | findstr /R /C:":8081 .*LISTENING" >nul
if not errorlevel 1 (
    echo [5/5] Metro 已在 8081 端口运行
    exit /b 0
)

echo [5/5] 正在新窗口启动 Metro ...
start "LX Music Metro" /D "%~dp0" cmd /k "npm start"
set /a METRO_WAIT=0
:wait_metro
netstat -ano | findstr /R /C:":8081 .*LISTENING" >nul
if not errorlevel 1 (
    echo       Metro 已就绪
    exit /b 0
)
set /a METRO_WAIT+=1
if !METRO_WAIT! GEQ 60 (
    echo       [提示] 等待 Metro 超时，继续执行构建（Metro 窗口请保持打开）
    exit /b 0
)
timeout /t 1 /nobreak >nul
goto :wait_metro
