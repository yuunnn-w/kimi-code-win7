@echo off
REM kimi-code-win7 - Windows 7 host probe. Runs on the target machine (cmd.exe, no dependencies,
REM admin rights for default per-machine install; install UAC/admin). Driven by `node tools/cli.mjs win7 hostprobe …`; every step prints one
REM section so the collected log can be read as evidence afterwards.
setlocal
set ROOT=%~dp0
set INSTALLDIR=%ProgramFiles%\KimiCodeCommunity
if not "%KIMI_PROBE_INSTALLDIR%"=="" set INSTALLDIR=%KIMI_PROBE_INSTALLDIR%
set COMMUNITY_HOME=%USERPROFILE%\.kimi-code-community
set OFFICIAL_HOME=%USERPROFILE%\.kimi-code
set OFFICIAL_USERDATA=%APPDATA%\kimi-code-app
set COMMUNITY_USERDATA=%APPDATA%\KimiCodeCommunity

if "%~1"=="" goto usage
if /i "%~1"=="snapshot" goto snapshot
if /i "%~1"=="install" goto install
if /i "%~1"=="launch" goto launch
if /i "%~1"=="kit" goto kit
if /i "%~1"=="start" goto start
if /i "%~1"=="fingerprint" goto fingerprint
if /i "%~1"=="collect" goto collect
if /i "%~1"=="events" goto events
if /i "%~1"=="shell" goto shell
if /i "%~1"=="terminal" goto terminal
if /i "%~1"=="gui" goto gui
if /i "%~1"=="cleanup" goto cleanup
if /i "%~1"=="pre" goto pre
goto usage

:snapshot
echo == [snapshot] identity surfaces that must not be shared ==
if exist "%OFFICIAL_HOME%" (echo OFFICIAL_HOME present: %OFFICIAL_HOME%) else (echo OFFICIAL_HOME absent)
if exist "%COMMUNITY_HOME%" (echo COMMUNITY_HOME present: %COMMUNITY_HOME%) else (echo COMMUNITY_HOME absent)
echo -- uninstall entries mentioning Kimi --
reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall" /s /f "Kimi" /d 2>nul | findstr /i "DisplayName"
echo -- protocol handlers --
if exist "%OFFICIAL_HOME%" (reg query "HKCU\Software\Classes\kimi-code" >nul 2>nul && echo kimi-code registered) || echo kimi-code not registered in HKCU
reg query "HKCU\Software\Classes\kimi-code-community" >nul 2>nul && echo kimi-code-community registered || echo kimi-code-community not registered
goto end

:install
echo == [install] default silent per-machine install (admin UAC path, bundled PowerShell 7.2 option on) ==
if not exist "%ROOT%installer.exe" (echo MISSING installer.exe & exit /b 2)
start "" /wait "%ROOT%installer.exe" /S
echo installer_exit=%ERRORLEVEL%
if exist "%INSTALLDIR%\KimiCodeCommunity.exe" (echo OK exe: %INSTALLDIR%\KimiCodeCommunity.exe) else (echo MISSING exe under %INSTALLDIR%)
echo -- compat kit next to the exe (win7fixups.dll is what afterPack stages) --
if exist "%INSTALLDIR%\win7fixups.dll" (echo OK win7fixups.dll next to exe) else (echo MISSING win7fixups.dll next to exe)
echo -- bundled PowerShell 7.2.24 LTS (default option) --
if exist "%ProgramFiles%\PowerShell\7\pwsh.exe" (
  "%ProgramFiles%\PowerShell\7\pwsh.exe" -NoLogo -NoProfile -Command "Write-Output ('PW72_VERSION=' + $PSVersionTable.PSVersion.ToString())"
  echo ps72_probe_exit=%ERRORLEVEL%
) else (echo PS72_NOT_INSTALLED)
powershell -NoProfile -Command "Write-Output ('SYSTEM_POWERSHELL_VERSION=' + $PSVersionTable.PSVersion.ToString())"
goto end

:launch
call :pre || exit /b 90
echo == [launch] via Task Scheduler in the interactive session (with --enable-logging) ==
schtasks /delete /tn kimi-win7-probe /f >nul 2>nul
schtasks /create /tn kimi-win7-probe /tr "\"%INSTALLDIR%\KimiCodeCommunity.exe\" --enable-logging" /sc once /st 23:59 /f >nul
if exist "%APPDATA%\KimiCodeCommunity\chrome_debug.log" del /q "%APPDATA%\KimiCodeCommunity\chrome_debug.log" >nul 2>nul
schtasks /run /tn kimi-win7-probe
ping -n 36 127.0.0.1 >nul
echo -- processes --
tasklist /fi "IMAGENAME eq KimiCodeCommunity.exe" /fo csv
tasklist /fi "IMAGENAME eq KimiCodeCommunity.exe" /nh 2>nul | find /c "KimiCodeCommunity.exe"
echo -- scheduled task result --
schtasks /query /tn kimi-win7-probe /v /fo list 2>nul | findstr /i "Last Run Last Result Status"
echo -- our modules loaded in any surviving process --
tasklist /m /fi "IMAGENAME eq KimiCodeCommunity.exe" /fo list 2>nul | findstr /i "win7fixups bcrypt"
echo -- product logs (what criterion 3 asks for) --
if exist "%APPDATA%\KimiCodeCommunity\chrome_debug.log" (
  echo chrome_debug.log present: & for %%F in ("%APPDATA%\KimiCodeCommunity\chrome_debug.log") do echo   size=%%~zF
  powershell -NoProfile -Command "Get-Content -Tail 25 '%APPDATA%\KimiCodeCommunity\chrome_debug.log'" 2>nul
) else (echo NO chrome_debug.log under %APPDATA%\KimiCodeCommunity)
if exist "%COMMUNITY_HOME%" (echo community home present: %COMMUNITY_HOME% & dir /b /s "%COMMUNITY_HOME%\*.log" 2>nul) else (echo NO community home %COMMUNITY_HOME%)
if exist "%APPDATA%\KimiCodeCommunity" (dir /b /s "%APPDATA%\KimiCodeCommunity\*.log" 2>nul)
goto end

:kit
call :pre || exit /b 90
echo == [kit] the compat layer itself, on Windows 7 ==
if not exist "%ROOT%kit\kit-smoke.exe" (echo MISSING kit files - push them first& exit /b 2)
cd /d "%ROOT%kit"
kit-smoke.exe .
echo kit_smoke_exit=%ERRORLEVEL%
cd /d "%ROOT%"
if exist "%ROOT%kit\win7fixups.dll" (echo kit module present: win7fixups.dll) else (echo MISSING win7fixups.dll in %ROOT%kit)
goto end

:start
call :pre || exit /b 90
echo == [start] direct launch with file logging (session-0 safe, no registry edits, no deleting others' dumps) ==
set "STARTUD=%ROOT%start-userdata"
if not exist "%STARTUD%" mkdir "%STARTUD%"
if exist "%STARTUD%\chrome_debug.log" del /q "%STARTUD%\chrome_debug.log" 2>nul

start "" "%INSTALLDIR%\KimiCodeCommunity.exe" --enable-logging --user-data-dir="%STARTUD%"
ping -n 50 127.0.0.1 >nul
tasklist /fi "IMAGENAME eq KimiCodeCommunity.exe" /fo csv
tasklist /m /fi "IMAGENAME eq KimiCodeCommunity.exe" /fo list 2>nul | findstr /i "win7fixups d3dcompiler"
echo -- renderer/gpu child processes --
tasklist /fi "IMAGENAME eq KimiCodeCommunity.exe" /fo csv | find /c "KimiCodeCommunity.exe"
if exist "%STARTUD%\chrome_debug.log" (
  echo chrome_debug.log written: & for %%F in ("%STARTUD%\chrome_debug.log") do echo   size=%%~zF
  powershell -NoProfile -Command "Get-Content -Tail 25 '%STARTUD%\chrome_debug.log'" 2>nul
) else (echo NO chrome_debug.log in %STARTUD%)
goto end

:fingerprint
echo == [fingerprint] official vs community state ==
call :stat "%OFFICIAL_HOME%" OFFICIAL_HOME
call :stat "%COMMUNITY_HOME%" COMMUNITY_HOME
call :stat "%OFFICIAL_USERDATA%" OFFICIAL_USERDATA
call :stat "%COMMUNITY_USERDATA%" COMMUNITY_USERDATA
goto end

:stat
if not exist "%~1" (
  echo %~2: absent
  goto :eof
)
rem bounded count (top-level only): recursive counting on a big official profile used to stall probes
for /f %%c in ('dir /a "%~1" 2^>nul ^| find /c /v ""') do set CNT=%%c
for %%f in ("%~1") do echo %~2: top_level_entries=%CNT% last_written=%%~tf
goto :eof

:events
echo == [events] recent Application-log entries about this app ==
wevtutil qe Application /c:20 /rd:true /f:text 2>nul | findstr /i /c:"Source:" /c:"KimiCode" /c:"APPCRASH" /c:"SideBySide" /c:"Application Hang" /c:"exception code" /c:"Faulting application" /c:"Faulting module" /c:"Application error"
goto end

:shell
call :pre || exit /b 90
echo == [shell] the bundled POSIX runtime under the product's Bash env ==
rem Product (windows-bash-runtime.ts resolveWindowsBashEnv, bundled fallback branch):
rem   KIMI_SHELL_PATH=<binDir>\bash.exe and PATH=<binDir>;<rest of PATH>.
rem Running without %BIN% at the front of PATH lets a machine's other bash/uname (w64devkit etc.) answer
rem instead - that tests the machine, not our runtime.
set BIN=%INSTALLDIR%\resources\windows-bash\usr\bin
if not exist "%BIN%\bash.exe" (echo MISSING bash.exe& exit /b 2)
if not exist "%BIN%\msys-2.0.dll" (echo MISSING msys-2.0.dll& exit /b 2)
set KIMI_SHELL_PATH=%BIN%\bash.exe
set PATH=%BIN%;%PATH%
echo -- bash identity --
"%KIMI_SHELL_PATH%" --version 2>&1 | findstr /i "version"
echo -- non-login invocation with --noprofile --norc (what Bash tool calls run) --
"%KIMI_SHELL_PATH%" --noprofile --norc -c "echo SHELL_OK; echo which_uname=$(command -v uname); uname -srm; echo UNAME_RC=$?; ls /usr/bin >/dev/null; echo LS_RC=$?" 2>&1
echo SHELL_PROBE_EXIT=%ERRORLEVEL%
echo -- helper tools launched from INSIDE bash (not from cmd) --
"%KIMI_SHELL_PATH%" --noprofile --norc -c "fail=0; for t in ls grep sed tar which cygpath cat find mktemp awk sort; do if ! \"$t\" --version >/dev/null 2>&1; then echo FAIL_TOOL $t; fail=1; fi; done; if [ $fail -eq 0 ]; then echo ALL_HELPER_TOOLS_OK; fi" 2>&1
echo HELPER_TOOLS_EXIT=%ERRORLEVEL%
set KIMI_SHELL_PATH=
exit /b 0

:terminal
call :pre || exit /b 90
echo == [terminal] the shipped node-pty addon, inside the shipped runtime ==
REM This is the terminal capability itself. On Windows 7 the apps path is node-pty -> winpty
REM (ConPTY does not exist there). Running it through the packaged executable with
REM ELECTRON_RUN_AS_NODE=1 loads the .node addon with the ABI it will really have, from the path
REM the app will really use. A zero exit means a pty was spawned and read.
set ELECTRON_RUN_AS_NODE=1
"%INSTALLDIR%\KimiCodeCommunity.exe" -e "const p=require('path');try{const r=require(p.join(p.dirname(process.execPath),'resources/app.asar.unpacked/node_modules/node-pty'));const t=r.spawn(process.env.ComSpec||'cmd.exe',['/c','echo KIMI_PT_PROBE']);let o='';t.onData(function(d){o+=d;if(o.indexOf('KIMI_PT_PROBE')>=0){console.log('TERM_OK');process.exit(0);}});setTimeout(function(){console.log('TERM_TIMEOUT');process.exit(1);},15000);}catch(e){console.log('TERM_FAIL '+e.message);process.exit(2);}"
set EC=%ERRORLEVEL%
set ELECTRON_RUN_AS_NODE=
echo terminal probe exit=%EC% (0 = a pty really ran)
echo -- the winpty backend Windows 7 has to fall back to --
"%INSTALLDIR%\resources\app.asar.unpacked\node_modules\node-pty\prebuilds\win32-x64\winpty-agent.exe" --version 2>&1
echo == [terminal] every native addon the app would load, inside the shipped runtime ==
REM require() is the assertion: a wrong ABI, a missing Visual C runtime, or an import table this
REM project rewrote badly each fail here and name the module. Native_OK <mine>/<total> means all the
REM addons for this platform loaded; the others are for other platforms and are skipped on purpose.
set ELECTRON_RUN_AS_NODE=1
"%INSTALLDIR%\KimiCodeCommunity.exe" -e "const fs=require('fs'),path=require('path');const root=path.join(path.dirname(process.execPath),'resources/app.asar.unpacked/node_modules');let all=[];(function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory())w(f);else if(f.endsWith('.node'))all.push(f);}})(root);const mine=all.filter(function(f){const r=path.relative(root,f).split(path.sep).join('/');return /(^|\/)win32-x64(\/|$)/.test(r)||/build\/Release\//.test(r);});const bad=[];for(const f of mine){try{require(f)}catch(e){bad.push(path.basename(f)+': '+String(e.message).split('\n')[0])}}console.log(bad.length?('NATIVE_FAIL '+bad.join(' ; ')):('NATIVE_OK '+mine.length+'/'+all.length));process.exit(bad.length?3:0);"
set EC2=%ERRORLEVEL%
set ELECTRON_RUN_AS_NODE=
echo native addon probe exit=%EC2% (0 = every win32-x64 addon loaded)
exit /b 0

:gui
call :pre || exit /b 90
echo == [gui] start the app the way a user does, and look for evidence it ran ==
REM Nothing here assumes the node-mode trick: the product path is the GUI process, its own
REM --enable-logging file, and its engine home. A missing log is a fact to report, not an error.
set APP=%INSTALLDIR%\KimiCodeCommunity.exe
set UD=%ROOT%userdata
if not exist "%UD%" mkdir "%UD%"
start "" /b "%APP%" --enable-logging --user-data-dir="%UD%" > "%ROOT%gui.out" 2>&1
ping -n 25 127.0.0.1 >nul
echo -- processes --
tasklist /fi "IMAGENAME eq KimiCodeCommunity.exe" /nh 2>&1
echo -- renderer/gpu children --
tasklist /fi "IMAGENAME eq KimiCodeCommunity.exe" /nh 2>&1 | find /c "KimiCodeCommunity.exe"
echo -- what it wrote --
if exist "%UD%\chrome_debug.log" (echo chrome_debug.log: & for %%F in ("%UD%\chrome_debug.log") do echo   size=%%~zF & powershell -NoProfile -Command "Get-Content -Tail 20 '%UD%\chrome_debug.log'" 2>nul) else (echo NO chrome_debug.log)
if exist "%COMMUNITY_HOME%" (echo engine home: & dir /b /s "%COMMUNITY_HOME%" 2>nul | findstr /i "\.log$") else (echo NO engine home %COMMUNITY_HOME%)
echo -- stdout/stderr captured --
type "%ROOT%gui.out" 2>nul
echo -- crash dumps (WER LocalDumps, if enabled) --
dir /b /o-d "%ROOT%dumps" 2>nul
taskkill /im KimiCodeCommunity.exe /f /t >nul 2>&1
exit /b 0

:collect
echo == [collect] crash evidence ==
if not exist "%ROOT%dumps" (echo no LocalDumps folder - the app did not crash, or WER did not write)
if exist "%ROOT%dumps" (echo ---- dumps
 dir /b /o-d "%ROOT%dumps\*.dmp" 2>nul)
echo == [collect] what the app wrote on this host ==
if exist "%APPDATA%\KimiCodeCommunity\chrome_debug.log" (echo ---- chrome_debug.log (tail)
 powershell -NoProfile -Command "Get-Content -Tail 40 \"%APPDATA%\KimiCodeCommunity\chrome_debug.log\"" 2>nul)
if not exist "%COMMUNITY_HOME%" (echo MISSING community home - the app did not start or did not use it& goto end)
for /r "%COMMUNITY_HOME%\logs" %%f in (*.log) do (
  echo ---- %%f
  type "%%f"
)
goto end

:cleanup
echo == [cleanup] ==
taskkill /im KimiCodeCommunity.exe /f /t >nul 2>nul
schtasks /delete /tn kimi-win7-probe /f >nul 2>nul
echo done
goto end

:pre
echo == [pre] preconditions: installed app present, and no external compat layer injected into it ==
if not exist "%INSTALLDIR%\KimiCodeCommunity.exe" (echo PRECONDITION_FAILED: no installed exe at %INSTALLDIR%& exit /b 90)
if not exist "%INSTALLDIR%\resources\windows-bash\usr\bin\bash.exe" (echo PRECONDITION_FAILED: no bundled bash& exit /b 90)
rem An IFEO UseFilter/VerifierDlls (e.g. VxKex) would make our process "work" thanks to someone else's DLLs,
rem which is a different claim from our own compat layer working. Refuse to measure in that case.
set "IFEO=HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options"
reg query "%IFEO%\KimiCodeCommunity.exe" /s 2>nul | findstr /i "VerifierDlls" >nul && (echo PRECONDITION_FAILED: IFEO VerifierDlls found under KimiCodeCommunity.exe - external injection would taint the test& exit /b 90)
reg query "%IFEO%\KimiCodeCommunity.exe" /v UseFilter >nul 2>nul && (echo PRECONDITION_FAILED: IFEO UseFilter set on KimiCodeCommunity.exe& exit /b 90)
reg query "%IFEO%\bash.exe" /v VerifierDlls >nul 2>nul && (echo PRECONDITION_FAILED: global IFEO VerifierDlls on bash.exe - bundled bash would be injected& exit /b 90)
echo PRECONDITIONS_OK
exit /b 0
:usage
echo usage: probe.cmd snapshot | pre | shell ^| terminal ^| gui ^| install ^| launch ^| fingerprint ^| collect ^| cleanup
exit /b 1

:end
endlocal
exit /b 0
