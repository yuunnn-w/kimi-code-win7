; Bundled PowerShell 7.2.24 LTS and Git for Windows (Win7 build) install/upgrade options, plus
; application-local UCRT deployment for machines without a system ucrtbase.dll.
; Placed under companion/nsis by overlay and included from upstream build/installer.nsh.
; Uninstall NEVER removes PowerShell 7 or Git (each keeps its own Windows uninstall entry).
!ifndef KIMI_WIN7_PS72_NSH
!define KIMI_WIN7_PS72_NSH

; Derived from makensis command-line -DAPP_GUID / -DUNINSTALL_APP_KEY (always defined before parsing).
; Plain Functions in this file must use these instead of ${INSTALL_REGISTRY_KEY}, because multiUser.nsh
; (which defines INSTALL_REGISTRY_KEY) is included AFTER installer.nsh, i.e. after Function bodies parse.
!define KIMI_APP_REG_KEY "Software\${APP_GUID}"
!define KIMI_UNINSTALL_REG_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"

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
  StrCpy $KimiPs72ForceReinstall "0"
  StrCpy $KimiGitForceReinstall "0"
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
  ; Optional force-reinstall/repair switches also select the component (equal versions otherwise skip).
  ${GetOptions} $R0 "/KIMI_REINSTALL_BUNDLES" $R1
  ${IfNot} ${Errors}
    StrCpy $KimiPs72Selected "1"
    StrCpy $KimiGitSelected "1"
    StrCpy $KimiPs72ForceReinstall "1"
    StrCpy $KimiGitForceReinstall "1"
  ${EndIf}
  ${GetOptions} $R0 "/KIMI_REINSTALL_PS72" $R1
  ${IfNot} ${Errors}
    StrCpy $KimiPs72Selected "1"
    StrCpy $KimiPs72ForceReinstall "1"
  ${EndIf}
  ${GetOptions} $R0 "/KIMI_REINSTALL_GIT" $R1
  ${IfNot} ${Errors}
    StrCpy $KimiGitSelected "1"
    StrCpy $KimiGitForceReinstall "1"
  ${EndIf}
  ; Explicit /KIMI_NO_* always win last.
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

  ${NSD_CreateLabel} 10u 70u 98% 58u "Offline bundled installers. Lower versions are upgraded; equal versions are skipped by default; newer versions are kept (no downgrade). Optional /KIMI_REINSTALL_PS72, /KIMI_REINSTALL_GIT or /KIMI_REINSTALL_BUNDLES forces same-version reinstall/repair. Uninstalling this app never uninstalls PowerShell or Git."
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
Var KimiPs72ForceReinstall
Var KimiGitForceReinstall
Var kimiPsMsiExtra
Var kimiUcrtArg
Var kimiMsiArgs
Var kimiPsAction
Var kimiGitArgTail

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

; PowerShell install / upgrade / equal-skip logic (MSI handles in-place upgrade and repair).
; Default: missing -> install, lower -> upgrade MSI, equal -> skip, higher -> keep (no downgrade).
; /KIMI_REINSTALL_PS72 (or /KIMI_REINSTALL_BUNDLES) forces same-version MSI reinstall/repair.
Function KimiInstallPs72
  StrCpy $R5 "$PROGRAMFILES64\PowerShell\7"
  StrCpy $kimiPsAction "installed"
  StrCpy $kimiPsMsiExtra ""
  ${If} ${FileExists} "$R5\pwsh.exe"
    nsExec::ExecToStack '"$R5\pwsh.exe" -NoLogo -NoProfile -Command "$$PSVersionTable.PSVersion.ToString()"'
    Pop $R0
    Pop $kimiCleanIn
    ${If} $R0 != 0
      StrCpy $kimiPsAction "reinstalled"
      StrCpy $kimiPsMsiExtra " REINSTALL=ALL REINSTALLMODE=vamus"
      Goto kimi_ps72_do_install
    ${EndIf}
    Call KimiCleanVersionStr
    StrCpy $kimiVcA $kimiCleanOut
    ${If} $kimiVcA == ""
      StrCpy $kimiPsAction "reinstalled"
      StrCpy $kimiPsMsiExtra " REINSTALL=ALL REINSTALLMODE=vamus"
      Goto kimi_ps72_do_install
    ${EndIf}
    StrCpy $kimiVcB "$%KIMI_PS72_VERSION%"
    Call KimiCompareVersions
    ${If} $kimiVcOut == "-1"
      StrCpy $kimiPsAction "upgraded"
      DetailPrint "Installed PowerShell ($kimiVcA) is older than $%KIMI_PS72_VERSION%: upgrading..."
      Goto kimi_ps72_do_install
    ${ElseIf} $kimiVcOut == "0"
      ${If} $KimiPs72ForceReinstall == "1"
        StrCpy $kimiPsAction "reinstalled"
        StrCpy $kimiPsMsiExtra " REINSTALL=ALL REINSTALLMODE=vamus"
        DetailPrint "Installed PowerShell ($kimiVcA) equals bundled $%KIMI_PS72_VERSION% and reinstall requested: reinstalling/repairing..."
        Goto kimi_ps72_do_install
      ${Else}
        StrCpy $kimiPsAction "skipped-same"
        DetailPrint "Installed PowerShell version $kimiVcA equals bundled $%KIMI_PS72_VERSION%: keeping existing version (equal skip)."
      ${EndIf}
    ${Else}
      StrCpy $kimiPsAction "kept-newer"
      DetailPrint "Installed PowerShell version $kimiVcA is newer than $%KIMI_PS72_VERSION%: keeping existing version (no downgrade)."
    ${EndIf}
  ${EndIf}

  ${If} $kimiPsAction == "skipped-same"
  ${OrIf} $kimiPsAction == "kept-newer"
    WriteRegStr SHELL_CONTEXT "${KIMI_APP_REG_KEY}" "KimiLastPs72Action" "$kimiPsAction"
    Goto kimi_ps72_done
  ${EndIf}

  kimi_ps72_do_install:
  DetailPrint "Installing bundled PowerShell $%KIMI_PS72_VERSION% LTS (offline, mode $kimiPsAction)..."
  ${GetFileName} "$%KIMI_PS72_MSI%" $R4
  SetOutPath "$PLUGINSDIR\kimi-ps72"
  File "$%KIMI_PS72_MSI%"
  StrCpy $R1 "$WINDIR\Sysnative\msiexec.exe"
  IfFileExists $R1 +2 0
  StrCpy $R1 "$WINDIR\System32\msiexec.exe"
  ; Pass PWRSHPLUGIN_VERSION override for LaunchCondition; add UNIVERSAL_C_RUNTIME_INSTALLED=1 only when UCRT missing.
  StrCpy $kimiUcrtArg " UNIVERSAL_C_RUNTIME_INSTALLED=1"
  ${If} ${FileExists} "$WINDIR\Sysnative\ucrtbase.dll"
    StrCpy $kimiUcrtArg ""
  ${EndIf}
  ${If} ${FileExists} "$WINDIR\System32\ucrtbase.dll"
    StrCpy $kimiUcrtArg ""
  ${EndIf}
  StrCpy $kimiMsiArgs `/i "$PLUGINSDIR\kimi-ps72\$R4" /qn /norestart USE_MU=0 ENABLE_MU=0 PWRSHPLUGIN_VERSION=4.0.0.0$kimiPsMsiExtra$kimiUcrtArg`
  ExecWait '"$R1" $kimiMsiArgs' $R0
  WriteRegStr SHELL_CONTEXT "${KIMI_APP_REG_KEY}" "KimiLastPs72MsiExit" "$R0"
  WriteRegStr SHELL_CONTEXT "${KIMI_APP_REG_KEY}" "KimiLastPs72Action" "$kimiPsAction"
  ${If} $R0 == 0
    DetailPrint "PowerShell $%KIMI_PS72_VERSION% LTS mode $kimiPsAction succeeded."
  ${ElseIf} $R0 == 3010
    DetailPrint "PowerShell $%KIMI_PS72_VERSION% LTS mode $kimiPsAction succeeded (MSI requested restart, not restarted automatically)."
  ${Else}
    DetailPrint "PowerShell MSI ($kimiPsAction) returned $R0 - continuing application install."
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

; Git for Windows is delegated to the bundled Git installer's OWN logic (single source of truth):
; the Git installer itself compares installed vs embedded version and decides install, upgrade,
; equal-version skip (default), keep-newer (no downgrade), or reinstall (when /KIMI_REINSTALL).
Function KimiInstallGit
  ${If} $KimiGitSelected != "0"
    DetailPrint "Running bundled Git for Windows installer $%KIMI_GIT_VERSION% (delegated to Git installer's own version logic)..."
    ${GetFileName} "$%KIMI_GIT_WIN7_INSTALLER%" $R4
    SetOutPath "$PLUGINSDIR\kimi-git"
    File "$%KIMI_GIT_WIN7_INSTALLER%"
    StrCpy $kimiGitArgTail ""
    ${If} $KimiGitForceReinstall == "1"
      StrCpy $kimiGitArgTail " /KIMI_REINSTALL"
    ${EndIf}
    ExecWait '"$PLUGINSDIR\kimi-git\$R4" /S$kimiGitArgTail' $R0
    WriteRegStr SHELL_CONTEXT "${KIMI_APP_REG_KEY}" "KimiLastGitInstallerExit" "$R0"
    ${If} $R0 == 0
      DetailPrint "Bundled Git installer finished (Git installer handled its own install/upgrade/skip logic)."
    ${Else}
      DetailPrint "Bundled Git installer returned $R0 - continuing application install."
    ${EndIf}
    Delete "$PLUGINSDIR\kimi-git\$R4"
    SetOutPath "$INSTDIR"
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
    WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "KimiLastPs72Action" "skipped-by-user"
  ${EndIf}
  Call KimiInstallGit
!macroend

!endif
!endif
