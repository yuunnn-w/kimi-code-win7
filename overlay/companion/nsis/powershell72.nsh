; Bundled PowerShell 7.2.24 LTS and Git for Windows (Win7 build) install/upgrade options, plus
; application-local UCRT deployment for machines without a system ucrtbase.dll.
; Placed under companion/nsis by overlay and included from upstream build/installer.nsh.
; Uninstall NEVER removes PowerShell 7 or Git (each keeps its own Windows uninstall entry).
!ifndef KIMI_WIN7_PS72_NSH
!define KIMI_WIN7_PS72_NSH

!include LogicLib.nsh
!include FileFunc.nsh
!include nsDialogs.nsh
!include WordFunc.nsh

!ifndef BM_GETCHECK
  !define BM_GETCHECK 0x00F0
!endif
!ifndef BM_SETCHECK
  !define BM_SETCHECK 0x00F1
!endif
!ifndef BST_CHECKED
  !define BST_CHECKED 1
!endif

; electron-builder defines customCheckAppRunning hook (checked by CHECK_APP_RUNNING macro).
; Upstream _CHECK_APP_RUNNING detects PowerShell via Get-CimInstance (absent on Win7 PowerShell 2.0)
; and its tasklist fallback omits $0 (/F) for INSTALL_MODE_PER_ALL_USERS, so running KimiCodeCommunity
; processes survive taskkill and NSIS Quit exits with 0 without replacing any file (false success).
; This hook uses native tasklist/findstr/taskkill (exact image filename, never matches "Kimi Code.exe").
; PowerShell 2.0 (powershell.exe) fails to start inside nsExec pipe handles on Win7 ("access denied"),
; so process detection and termination here deliberately avoid PowerShell entirely.
; Defined outside BUILD_UNINSTALLER so both installer and uninstaller builds use it, and it runs
; before initMultiUser in un.onInit so it must not depend on $installMode or SetShellVarContext.
!macro customCheckAppRunning
  StrCpy $R8 0
  ${Do}
    nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
    Pop $0
    ${If} $0 != 0
      ${ExitDo}
    ${EndIf}
    ${If} $R8 == 0
      ${IfNot} ${Silent}
        StrCpy $R7 0
        MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK +2
          StrCpy $R7 1
        ${If} $R7 == 1
          SetErrorLevel 2
          Quit
        ${EndIf}
      ${EndIf}
    ${EndIf}
    DetailPrint "Closing running ${PRODUCT_NAME} processes..."
    ; Native Win32 tools via nsExec (Win7 PS 2.0 fails to start under nsExec pipe handles).
    nsExec::Exec `"$SYSDIR\taskkill.exe" /IM "${APP_EXECUTABLE_FILENAME}"`
    Pop $0
    Sleep 1500
    nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
    Pop $0
    Sleep 1000
    IntOp $R8 $R8 + 1
  ${LoopUntil} $R8 >= 5

    nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
  Pop $0
  ${If} $0 == 0
    ${IfNot} ${Silent}
      MessageBox MB_ICONSTOP|MB_OK "$(appCannotBeClosed)" /SD IDOK
    ${EndIf}
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!ifndef BUILD_UNINSTALLER

Var KimiPs72Selected
Var KimiGitSelected
Var KimiPs72Checkbox
Var KimiGitCheckbox
Var kimiVcA
Var kimiVcB
Var kimiVcOut
Var kimiVcRestA
Var kimiVcRestB
Var kimiVcTokA
Var kimiVcTokB
Var kimiVcI

; Extract only digits and dots from $kimiVcA (e.g. "git version 2.56.1.2\r\n" -> "2.56.1.2").
Var kimiCleanIn
Var kimiCleanOut
Var kimiCleanLast
Function KimiCleanVersionStr
  StrCpy $kimiCleanOut ""
  StrCpy $kimiCleanLast ""
  ${Do}
    StrCmp $kimiCleanIn "" kimi_clean_done
    StrCpy $kimiVcI $kimiCleanIn 1 0
    StrCpy $kimiCleanIn $kimiCleanIn "" 1
    StrCmp $kimiVcI "0" kimi_clean_keep
    StrCmp $kimiVcI "1" kimi_clean_keep
    StrCmp $kimiVcI "2" kimi_clean_keep
    StrCmp $kimiVcI "3" kimi_clean_keep
    StrCmp $kimiVcI "4" kimi_clean_keep
    StrCmp $kimiVcI "5" kimi_clean_keep
    StrCmp $kimiVcI "6" kimi_clean_keep
    StrCmp $kimiVcI "7" kimi_clean_keep
    StrCmp $kimiVcI "8" kimi_clean_keep
    StrCmp $kimiVcI "9" kimi_clean_keep
    StrCmp $kimiVcI "." kimi_clean_dot
    Goto kimi_clean_loop
    kimi_clean_dot:
      StrCmp $kimiCleanLast "." kimi_clean_loop
      StrCmp $kimiCleanLast "" kimi_clean_loop
      Goto kimi_clean_keep
    kimi_clean_keep:
      StrCpy $kimiCleanOut "$kimiCleanOut$kimiVcI"
      StrCpy $kimiCleanLast $kimiVcI
    kimi_clean_loop:
  ${Loop}
  kimi_clean_done:
FunctionEnd

; Compare $kimiVcA and $kimiVcB (clean dotted versions): sets $kimiVcOut to "-1", "0" or "1".
Function KimiCompareVersions
  StrCpy $kimiVcRestA $kimiVcA
  StrCpy $kimiVcRestB $kimiVcB
  StrCpy $kimiVcI 0
  ${Do}
    IntOp $kimiVcI $kimiVcI + 1
    IntCmp $kimiVcI 5 kimi_vc_equal
    ; token A from $kimiVcRestA
    StrCpy $kimiVcTokA ""
    ${Do}
      StrCmp $kimiVcRestA "" kimi_tok_a_done
      StrCpy $kimiVcOut $kimiVcRestA 1 0
      StrCpy $kimiVcRestA $kimiVcRestA "" 1
      StrCmp $kimiVcOut "." kimi_tok_a_done
      StrCpy $kimiVcTokA "$kimiVcTokA$kimiVcOut"
    ${Loop}
    kimi_tok_a_done:
    StrCpy $kimiVcTokB ""
    ${Do}
      StrCmp $kimiVcRestB "" kimi_tok_b_done
      StrCpy $kimiVcOut $kimiVcRestB 1 0
      StrCpy $kimiVcRestB $kimiVcRestB "" 1
      StrCmp $kimiVcOut "." kimi_tok_b_done
      StrCpy $kimiVcTokB "$kimiVcTokB$kimiVcOut"
    ${Loop}
    kimi_tok_b_done:
    StrCmp $kimiVcTokA "" kimi_tok_a_zero
    Goto kimi_tok_a_ready
    kimi_tok_a_zero:
      StrCpy $kimiVcTokA "0"
    kimi_tok_a_ready:
    StrCmp $kimiVcTokB "" kimi_tok_b_zero
    Goto kimi_tok_b_ready
    kimi_tok_b_zero:
      StrCpy $kimiVcTokB "0"
    kimi_tok_b_ready:
    IntCmp $kimiVcTokA $kimiVcTokB kimi_next_seg kimi_a_less kimi_a_more
    kimi_next_seg:
  ${Loop}
  kimi_vc_equal:
    StrCpy $kimiVcOut "0"
    Goto kimi_vc_done
  kimi_a_less:
    StrCpy $kimiVcOut "-1"
    Goto kimi_vc_done
  kimi_a_more:
    StrCpy $kimiVcOut "1"
  kimi_vc_done:
FunctionEnd

!macro customInit
  SetRegView 64
  StrCpy $KimiPs72Selected "1"
  StrCpy $KimiGitSelected "1"
  ; On upgrades/reinstalls, default to what this machine last chose; first installs default to on.
  ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" "KimiPs72Selected"
  ${If} $0 == "0"
    StrCpy $KimiPs72Selected "0"
  ${EndIf}
  ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" "KimiGitSelected"
  ${If} $0 == "0"
    StrCpy $KimiGitSelected "0"
  ${EndIf}
  ${GetParameters} $R0
  ${GetOptions} $R0 "/KIMI_WITH_PS72" $R1
  ${IfNot} ${Errors}
    StrCpy $KimiPs72Selected "1"
  ${EndIf}
  ${GetOptions} $R0 "/KIMI_WITH_GIT" $R1
  ${IfNot} ${Errors}
    StrCpy $KimiGitSelected "1"
  ${EndIf}
  ${GetOptions} $R0 "/KIMI_NO_PS72" $R1
  ${IfNot} ${Errors}
    StrCpy $KimiPs72Selected "0"
  ${EndIf}
  ${GetOptions} $R0 "/KIMI_NO_GIT" $R1
  ${IfNot} ${Errors}
    StrCpy $KimiGitSelected "0"
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Page custom kimiPs72PageCreate kimiPs72PageLeave
!macroend

Function kimiPs72PageCreate
  nsDialogs::Create 1018
  Pop $0

  ${NSD_CreateLabel} 0 0 100% 20u "Bundled components (selected by default) / 默认捆绑组件:"
  Pop $1

  ${NSD_CreateCheckbox} 10u 24u 98% 20u "Install PowerShell 7.2.24 LTS (does not touch system PowerShell 2.0) 同时安装 PowerShell 7.2.24"
  Pop $KimiPs72Checkbox
  StrCmp $KimiPs72Selected "1" 0 +2
    SendMessage $KimiPs72Checkbox ${BM_SETCHECK} ${BST_CHECKED} 0

  ${NSD_CreateCheckbox} 10u 46u 98% 20u "Install Git for Windows $%KIMI_GIT_VERSION% Win7 build (git command + Git Bash) 同时安装最新 Git"
  Pop $KimiGitCheckbox
  StrCmp $KimiGitSelected "1" 0 +2
    SendMessage $KimiGitCheckbox ${BM_SETCHECK} ${BST_CHECKED} 0

  ${NSD_CreateLabel} 10u 70u 98% 58u "Offline bundled installers. If a component is already installed and its version is lower than the bundled one, it is upgraded; equal or newer versions are kept. Uninstalling this app never uninstalls PowerShell or Git."
  Pop $1

  nsDialogs::Show
FunctionEnd

Function kimiPs72PageLeave
  SendMessage $KimiPs72Checkbox ${BM_GETCHECK} 0 0 $0
  IntCmp $0 0 psOff psOn psOff
  psOn:
    StrCpy $KimiPs72Selected "1"
    Goto psDone
  psOff:
    StrCpy $KimiPs72Selected "0"
  psDone:
  SendMessage $KimiGitCheckbox ${BM_GETCHECK} 0 0 $0
  IntCmp $0 0 gitOff gitOn gitOff
  gitOn:
    StrCpy $KimiGitSelected "1"
    Goto gitDone
  gitOff:
    StrCpy $KimiGitSelected "0"
  gitDone:
FunctionEnd

Var kimiUcrtTargetDir

; Extract UCRT DLLs directly next to pwsh.exe ($kimiUcrtTargetDir) only when system UCRT is absent.
; Never touches System32 / SysWOW64. On 64-bit Windows Sysnative bypasses WOW64 redirection.
Function KimiDeployUcrtLocal
  IfFileExists "$WINDIR\Sysnative\ucrtbase.dll" kimi_ucrt_skip
  IfFileExists "$WINDIR\System32\ucrtbase.dll" kimi_ucrt_skip
  DetailPrint "System UCRT not found: deploying bundled UCRT locally next to executables (System32 untouched)..."
  SetOutPath "$kimiUcrtTargetDir"
  File "$%KIMI_UCRT_X64_DIR%\*.dll"
  SetOutPath "$INSTDIR"
  Goto kimi_ucrt_done
  kimi_ucrt_skip:
    DetailPrint "System UCRT present: local UCRT deployment not needed."
  kimi_ucrt_done:
FunctionEnd

; PowerShell install/upgrade with version check (lower installed version -> upgrade; higher/equal -> keep).
Function KimiInstallPs72
  StrCpy $R5 "$PROGRAMFILES64\PowerShell\7"
  ${If} ${FileExists} "$R5\pwsh.exe"
    nsExec::ExecToStack '"$R5\pwsh.exe" -NoLogo -NoProfile -Command "$$PSVersionTable.PSVersion.ToString()"'
    Pop $R0
    Pop $kimiCleanIn
    Call KimiCleanVersionStr
    StrCpy $kimiVcA $kimiCleanOut
    StrCpy $kimiVcB "$%KIMI_PS72_VERSION%"
    Call KimiCompareVersions
    ${If} $kimiVcOut == "-1"
      DetailPrint "Installed PowerShell ($kimiVcA) is older than $%KIMI_PS72_VERSION%: upgrading..."
      Goto kimi_ps72_do_install
    ${Else}
      DetailPrint "Installed PowerShell version $kimiVcA >= $%KIMI_PS72_VERSION%: keeping existing version."
      Goto kimi_ps72_done
    ${EndIf}
  ${EndIf}
  kimi_ps72_do_install:
  DetailPrint "Installing bundled PowerShell $%KIMI_PS72_VERSION% LTS (offline)..."
  ${GetFileName} "$%KIMI_PS72_MSI%" $R4
  SetOutPath "$PLUGINSDIR\kimi-ps72"
  File "$%KIMI_PS72_MSI%"
  StrCpy $R1 "$WINDIR\Sysnative\msiexec.exe"
  IfFileExists $R1 +2 0
  StrCpy $R1 "$WINDIR\System32\msiexec.exe"
  ; Pass PWRSHPLUGIN_VERSION override for LaunchCondition; add UNIVERSAL_C_RUNTIME_INSTALLED=1 only when UCRT is missing.
  IfFileExists "$WINDIR\Sysnative\ucrtbase.dll" kimi_ps72_have_ucrt
  ExecWait '"$R1" /i "$PLUGINSDIR\kimi-ps72\$R4" /qn /norestart USE_MU=0 ENABLE_MU=0 PWRSHPLUGIN_VERSION=4.0.0.0 UNIVERSAL_C_RUNTIME_INSTALLED=1' $R0
  Goto kimi_ps72_msi_after
  kimi_ps72_have_ucrt:
  ExecWait '"$R1" /i "$PLUGINSDIR\kimi-ps72\$R4" /qn /norestart USE_MU=0 ENABLE_MU=0 PWRSHPLUGIN_VERSION=4.0.0.0' $R0
  kimi_ps72_msi_after:
  ${If} $R0 == 0
    DetailPrint "PowerShell $%KIMI_PS72_VERSION% LTS installed/upgraded."
  ${ElseIf} $R0 == 3010
    DetailPrint "PowerShell $%KIMI_PS72_VERSION% LTS installed/upgraded (MSI requested restart, not restarted automatically)."
  ${Else}
    DetailPrint "PowerShell MSI returned $R0 - continuing application install."
  ${EndIf}
  ${If} $R0 == 0
  ${OrIf} $R0 == 3010
    StrCpy $kimiUcrtTargetDir "$R5"
    Call KimiDeployUcrtLocal
  ${EndIf}
  Delete "$PLUGINSDIR\kimi-ps72\$R4"
  SetOutPath "$INSTDIR"
  kimi_ps72_done:
FunctionEnd

; Git for Windows install/upgrade with version check against bundled KIMI_GIT_VERSION.
; Respects existing Git install directory from HKLM\Software\GitForWindowsWin7 InstallLocation
; (falling back to C:\Program Files\Git), passes it via /D= so custom-directory installs upgrade
; in place instead of creating a second Git tree. The bundled Git installer stops processes
; running from that directory and cleans stale files before extracting the new version.
Function KimiInstallGit
  ${If} $KimiGitSelected != "0"
    SetRegView 64
    StrCpy $R5 "$PROGRAMFILES64\Git"
    ReadRegStr $R6 HKLM "Software\GitForWindowsWin7" "InstallLocation"
    ${If} $R6 != ""
      ${If} ${FileExists} "$R6\cmd\git.exe"
        StrCpy $R5 $R6
      ${EndIf}
    ${EndIf}
    ${If} ${FileExists} "$R5\cmd\git.exe"
      nsExec::ExecToStack '"$R5\cmd\git.exe" --version'
      Pop $R0
      Pop $kimiCleanIn
      Call KimiCleanVersionStr
      StrCpy $kimiVcA $kimiCleanOut
      StrCpy $kimiVcB "$%KIMI_GIT_VERSION%"
      Call KimiCompareVersions
      ${If} $kimiVcOut == "-1"
        DetailPrint "Installed Git ($kimiVcA at $R5) is older than bundled $%KIMI_GIT_VERSION%: upgrading..."
        Goto kimi_git_do_install
      ${Else}
        DetailPrint "Installed Git version $kimiVcA >= $%KIMI_GIT_VERSION%: keeping existing Git."
        Goto kimi_git_done
      ${EndIf}
    ${EndIf}
    kimi_git_do_install:
    DetailPrint "Installing bundled Git for Windows $%KIMI_GIT_VERSION% (Win7 build) into $R5..."
    ${GetFileName} "$%KIMI_GIT_WIN7_INSTALLER%" $R4
    SetOutPath "$PLUGINSDIR\kimi-git"
    File "$%KIMI_GIT_WIN7_INSTALLER%"
    ExecWait '"$PLUGINSDIR\kimi-git\$R4" /S /D=$R5' $R0
    ${If} $R0 == 0
      DetailPrint "Bundled Git for Windows $%KIMI_GIT_VERSION% installed/updated at $R5."
    ${Else}
      DetailPrint "Bundled Git installer returned $R0 - continuing application install."
    ${EndIf}
    Delete "$PLUGINSDIR\kimi-git\$R4"
    SetOutPath "$INSTDIR"
    kimi_git_done:
  ${Else}
    DetailPrint "Bundled Git for Windows installation skipped."
  ${EndIf}
FunctionEnd

!macro installKimiPowerShell72
  ; Persist bundle selections so subsequent upgrades default to this choice (customInit reads them
  ; before uninstallOldVersion removes the app registry key, and here they are written again).
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "KimiPs72Selected" "$KimiPs72Selected"
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "KimiGitSelected" "$KimiGitSelected"
  ; registryAddInstallInfo already wrote DisplayVersion=${VERSION} (upstream base version); replace
  ; it with the exact upstream tag version so Windows Programs and Features shows the real build.
  ${If} "$%KIMI_UPSTREAM_DISPLAY_VERSION%" != ""
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "$%KIMI_UPSTREAM_DISPLAY_VERSION%"
  ${EndIf}
  ${If} $KimiPs72Selected != "0"
    Call KimiInstallPs72
  ${Else}
    DetailPrint "Bundled PowerShell 7.2 installation skipped."
  ${EndIf}
  Call KimiInstallGit
!macroend

!endif
!endif
