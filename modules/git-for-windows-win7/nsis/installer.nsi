; Standalone Windows installer for Win7-adapted Git for Windows (built by tools/git/package.mjs).
; Also embedded into and invoked by the main Kimi installer, where Git's own logic in this script
; is the single source of truth for version upgrade / equal-skip / keep-newer / reinstall decisions.
; Expects -DGIT_SRC_DIR=<adapted tree> -DOUT_FILE=<output exe> -DAPP_VERSION=<ver> -DAPP_VERSION_NUM=<a.b.c.d>
Unicode True
!define APP_NAME "Git for Windows (Win7 Build)"
!define REG_UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\Git_for_Windows_Win7"
!define REG_INNO_UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\Git_is1"
!define REG_APP "Software\GitForWindowsWin7"
!define REG_ENV "SYSTEM\CurrentControlSet\Control\Session Manager\Environment"

Name "${APP_NAME}"
OutFile "${OUT_FILE}"
InstallDir "$PROGRAMFILES64\Git"
; InstallDirRegKey is read by NSIS before .onInit in the default 32-bit view. We mirror
; InstallLocation into both 32-bit and 64-bit HKLM views on install (and delete both on
; uninstall) so NSIS native lookup finds custom directories and native /D= still overrides.
InstallDirRegKey HKLM "${REG_APP}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "Sections.nsh"

!define MUI_ABORTWARNING
Var KimiSkipPath
Var KimiCleanGitDir
Var KimiForceReinstall
Var KimiSkipGitInstall
Var KimiGitAction
Var kimiVcA
Var kimiVcB
Var kimiVcOut
Var kimiVcRestA
Var kimiVcRestB
Var kimiVcTokA
Var kimiVcTokB
Var kimiVcI
Var kimiCleanIn
Var kimiCleanOut
Var kimiCleanLast

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "Git for Windows" SEC_GIT
  SectionIn RO
  SetRegView 64
  StrCpy $KimiSkipGitInstall "0"
  StrCpy $KimiGitAction "installed"

  ; Version/upgrade/skip decisions owned by THIS Git installer (no external wrapper decides them).
  ; Target dir is $INSTDIR (NSIS native: /D= if given, else InstallDirRegKey from mirrored views, else default).
  ; 1) Official Inno Git present -> uninstall it and replace with our Win7 build.
  ReadRegStr $0 HKLM "${REG_INNO_UNINSTALL}" "UninstallString"
  ${If} $0 != ""
    StrCpy $KimiGitAction "replaced-inno"
  ${ElseIf} ${FileExists} "$INSTDIR\cmd\git.exe"
    ; Probe installed git in the target directory (native git.exe works under nsExec).
    nsExec::ExecToStack '"$INSTDIR\cmd\git.exe" --version'
    Pop $R0
    Pop $kimiCleanIn
    ${If} $R0 != 0
      StrCpy $KimiGitAction "reinstalled"
    ${Else}
      Call KimiCleanVersionStr
      StrCpy $kimiVcA $kimiCleanOut
      ${If} $kimiVcA == ""
        StrCpy $KimiGitAction "reinstalled"
      ${Else}
        StrCpy $kimiVcB "${APP_VERSION}"
        Call KimiCompareVersions
        ${If} $kimiVcOut == "-1"
          StrCpy $KimiGitAction "upgraded"
        ${ElseIf} $kimiVcOut == "0"
          ${If} $KimiForceReinstall == "1"
            StrCpy $KimiGitAction "reinstalled"
          ${Else}
            ; Equal version: skip ONLY if registration is complete and matches this directory.
            ; Missing/stale uninstall registration is repaired via clean reinstall (never orphaned files).
            StrCpy $KimiGitAction "skipped-same"
            StrCpy $KimiSkipGitInstall "1"
            ReadRegStr $1 HKLM "${REG_UNINSTALL}" "InstallLocation"
            ${If} $1 != $INSTDIR
              StrCpy $KimiGitAction "reinstalled"
              StrCpy $KimiSkipGitInstall "0"
            ${EndIf}
            ReadRegStr $1 HKLM "${REG_APP}" "InstallLocation"
            ${If} $1 != $INSTDIR
              StrCpy $KimiGitAction "reinstalled"
              StrCpy $KimiSkipGitInstall "0"
            ${EndIf}
            ${If} ${FileExists} "$INSTDIR\Uninstall.exe"
            ${Else}
              StrCpy $KimiGitAction "reinstalled"
              StrCpy $KimiSkipGitInstall "0"
            ${EndIf}
          ${EndIf}
        ${Else}
          ; Higher version installed: never downgrade.
          StrCpy $KimiGitAction "kept-newer"
          StrCpy $KimiSkipGitInstall "1"
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}

  WriteRegStr HKLM "${REG_APP}" "LastInstallAction" "$KimiGitAction"
  DetailPrint "Git installer version decision: $KimiGitAction (installed=$kimiVcA bundled=${APP_VERSION} target=$INSTDIR)"

  ${If} $KimiSkipGitInstall == "1"
    DetailPrint "Existing Git left untouched (decision: $KimiGitAction)."
    Goto kimi_sec_git_done
  ${EndIf}

  ; Stop only processes whose executable lives inside $INSTDIR (PS 2.0 compatible Get-WmiObject via
  ; ExecWait - PowerShell 2.0 fails to start inside nsExec pipe handles). Never touches other dirs.
  DetailPrint "Stopping any running processes from $INSTDIR before replacing Git files..."
  StrCpy $R9 "$INSTDIR"
  StrCpy $R8 $R9 1 -1
  ${If} $R8 == "\"
    StrCpy $R9 $R9 -1
  ${EndIf}
  ExecWait `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -WindowStyle Hidden -Command "$$d = ('$R9' + '\').ToLower(); Get-WmiObject Win32_Process -ErrorAction SilentlyContinue | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.ToLower().StartsWith($$d) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"` $0
  Sleep 500

  ; If official Inno-based Git for Windows is installed, uninstall it cleanly via its own
  ; uninstaller first so the machine is never left with two uninstall entries over one directory.
  ReadRegStr $0 HKLM "${REG_INNO_UNINSTALL}" "UninstallString"
  ${If} $0 != ""
    DetailPrint "Existing Inno Git for Windows detected: running its silent uninstaller before installing Win7 build..."
    ExecWait '$0 /VERYSILENT /SUPPRESSMSGBOXES /NORESTART' $2
    DetailPrint "Previous Inno Git uninstaller returned $2"
  ${EndIf}

  ; Clean install/upgrade/reinstall: remove stale files from an earlier Git installation at this
  ; directory so files deleted by newer upstream releases never linger. Safety-guarded.
  StrCpy $KimiCleanGitDir "0"
  ReadRegStr $1 HKLM "${REG_APP}" "InstallLocation"
  ${If} $1 != ""
  ${AndIf} $1 == $INSTDIR
    StrCpy $KimiCleanGitDir "1"
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\cmd\git.exe"
    StrCpy $KimiCleanGitDir "1"
  ${EndIf}
  StrLen $R6 $INSTDIR
  ${If} $KimiCleanGitDir == "1"
    ${If} $R6 > 3
    ${AndIf} $INSTDIR != $PROGRAMFILES64
    ${AndIf} $INSTDIR != $PROGRAMFILES
    ${AndIf} $INSTDIR != $WINDIR
    ${AndIf} $INSTDIR != $PROFILE
      DetailPrint "Removing previous Git directory $INSTDIR for clean install..."
      SetOutPath "$TEMP"
      RMDir /r "$INSTDIR"
      SetOutPath "$INSTDIR"
    ${EndIf}
  ${EndIf}

  SetOutPath "$INSTDIR"
  File /r "${GIT_SRC_DIR}\*"

  SetRegView 64
  WriteRegStr HKLM "${REG_APP}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${REG_APP}" "Version" "${APP_VERSION}"
  WriteRegStr HKLM "${REG_APP}" "LastInstallAction" "$KimiGitAction"
  SetRegView 32
  WriteRegStr HKLM "${REG_APP}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${REG_APP}" "Version" "${APP_VERSION}"
  SetRegView 64

  WriteRegStr HKLM "${REG_UNINSTALL}" "DisplayName" "Git for Windows Win7 ${APP_VERSION}"
  WriteRegStr HKLM "${REG_UNINSTALL}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "${REG_UNINSTALL}" "Publisher" "kimi-code-win7 (upstream: Git for Windows)"
  WriteRegStr HKLM "${REG_UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${REG_UNINSTALL}" "DisplayIcon" "$INSTDIR\cmd\git.exe"
  WriteRegStr HKLM "${REG_UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "${REG_UNINSTALL}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKLM "${REG_UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKLM "${REG_UNINSTALL}" "NoRepair" 1
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  kimi_sec_git_done:
SectionEnd

Section "Add Git to system PATH" SEC_PATH
  ${If} $KimiSkipPath == 1
  ${OrIf} $KimiSkipGitInstall == "1"
    DetailPrint "Skipped system PATH update (KimiSkipPath=$KimiSkipPath, skippedInstall=$KimiSkipGitInstall)"
    Goto path_section_done
  ${EndIf}
  Call KimiGitAddToPath
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
  path_section_done:
SectionEnd

; Install functions live after install sections and before the uninstall section so NSIS assigns
; them to install code space (labels are plain and fixed: each Function is emitted once).
Function .onInit
  SetRegView 64
  StrCpy $KimiSkipPath 0
  StrCpy $KimiForceReinstall "0"
  ${GetParameters} $0
  ${GetOptions} $0 "/KIMI_NO_PATH" $1
  ${IfNot} ${Errors}
    StrCpy $KimiSkipPath 1
  ${EndIf}
  ${GetOptions} $0 "/KIMI_REINSTALL" $1
  ${IfNot} ${Errors}
    StrCpy $KimiForceReinstall "1"
  ${EndIf}
FunctionEnd

; Extract only digits and dots from $kimiCleanIn (e.g. "git version 2.56.1.windows.2" -> "2.56.1.2").
Function KimiCleanVersionStr
  StrCpy $kimiCleanOut ""
  StrCpy $kimiCleanLast ""
  ${Do}
    StrCmp $kimiCleanIn "" git_clean_done
    StrCpy $kimiVcI $kimiCleanIn 1 0
    StrCpy $kimiCleanIn $kimiCleanIn "" 1
    StrCmp $kimiVcI "0" git_clean_keep
    StrCmp $kimiVcI "1" git_clean_keep
    StrCmp $kimiVcI "2" git_clean_keep
    StrCmp $kimiVcI "3" git_clean_keep
    StrCmp $kimiVcI "4" git_clean_keep
    StrCmp $kimiVcI "5" git_clean_keep
    StrCmp $kimiVcI "6" git_clean_keep
    StrCmp $kimiVcI "7" git_clean_keep
    StrCmp $kimiVcI "8" git_clean_keep
    StrCmp $kimiVcI "9" git_clean_keep
    StrCmp $kimiVcI "." git_clean_dot
    Goto git_clean_loop
    git_clean_dot:
      StrCmp $kimiCleanLast "." git_clean_loop
      StrCmp $kimiCleanLast "" git_clean_loop
      Goto git_clean_keep
    git_clean_keep:
      StrCpy $kimiCleanOut "$kimiCleanOut$kimiVcI"
      StrCpy $kimiCleanLast $kimiVcI
    git_clean_loop:
  ${Loop}
  git_clean_done:
FunctionEnd

; Compare $kimiVcA and $kimiVcB (clean dotted versions): sets $kimiVcOut to "-1", "0" or "1".
Function KimiCompareVersions
  StrCpy $kimiVcRestA $kimiVcA
  StrCpy $kimiVcRestB $kimiVcB
  StrCpy $kimiVcI 0
  ${Do}
    IntOp $kimiVcI $kimiVcI + 1
    IntCmp $kimiVcI 5 git_vc_equal
    StrCpy $kimiVcTokA ""
    ${Do}
      StrCmp $kimiVcRestA "" git_tok_a_done
      StrCpy $kimiVcOut $kimiVcRestA 1 0
      StrCpy $kimiVcRestA $kimiVcRestA "" 1
      StrCmp $kimiVcOut "." git_tok_a_done
      StrCpy $kimiVcTokA "$kimiVcTokA$kimiVcOut"
    ${Loop}
    git_tok_a_done:
    StrCpy $kimiVcTokB ""
    ${Do}
      StrCmp $kimiVcRestB "" git_tok_b_done
      StrCpy $kimiVcOut $kimiVcRestB 1 0
      StrCpy $kimiVcRestB $kimiVcRestB "" 1
      StrCmp $kimiVcOut "." git_tok_b_done
      StrCpy $kimiVcTokB "$kimiVcTokB$kimiVcOut"
    ${Loop}
    git_tok_b_done:
    StrCmp $kimiVcTokA "" git_tok_a_zero
    Goto git_tok_a_ready
    git_tok_a_zero:
      StrCpy $kimiVcTokA "0"
    git_tok_a_ready:
    StrCmp $kimiVcTokB "" git_tok_b_zero
    Goto git_tok_b_ready
    git_tok_b_zero:
      StrCpy $kimiVcTokB "0"
    git_tok_b_ready:
    IntCmp $kimiVcTokA $kimiVcTokB git_next_seg git_a_less git_a_more
    git_next_seg:
  ${Loop}
  git_vc_equal:
    StrCpy $kimiVcOut "0"
    Goto git_vc_done
  git_a_less:
    StrCpy $kimiVcOut "-1"
    Goto git_vc_done
  git_a_more:
    StrCpy $kimiVcOut "1"
  git_vc_done:
FunctionEnd

; Pure StrCpy/StrCmp token scanning: no external string macros that clobber $R registers.
Function KimiGitAddToPath
  StrCpy $R0 "$INSTDIR\cmd"
  ReadRegStr $R1 HKLM "${REG_ENV}" "Path"
  StrCpy $R2 $R1
  StrCpy $R3 0
  kimi_path_add_loop:
    StrCmp $R2 "" kimi_path_add_scan_done
    StrCpy $R5 ""
  kimi_path_add_tok_loop:
    StrCmp $R2 "" kimi_path_add_tok_done
    StrCpy $R6 $R2 1 0
    StrCpy $R2 $R2 "" 1
    StrCmp $R6 ";" kimi_path_add_tok_done
    StrCpy $R5 "$R5$R6"
    Goto kimi_path_add_tok_loop
  kimi_path_add_tok_done:
    StrCmp $R5 $R0 kimi_path_add_found
    Goto kimi_path_add_loop
  kimi_path_add_found:
    StrCpy $R3 1
  kimi_path_add_scan_done:
  StrCmp $R3 1 kimi_path_add_done
    StrCmp $R1 "" kimi_path_add_empty
    WriteRegExpandStr HKLM "${REG_ENV}" "Path" "$R1;$R0"
    Goto kimi_path_add_done
    kimi_path_add_empty:
    WriteRegExpandStr HKLM "${REG_ENV}" "Path" "$R0"
  kimi_path_add_done:
  DetailPrint "Git cmd PATH ensured"
FunctionEnd

Section "Uninstall"
  SetRegView 64
  StrCpy $R9 "$INSTDIR"
  StrCpy $R8 $R9 1 -1
  ${If} $R8 == "\"
    StrCpy $R9 $R9 -1
  ${EndIf}
  ExecWait `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -WindowStyle Hidden -Command "$$d = ('$R9' + '\').ToLower(); Get-WmiObject Win32_Process -ErrorAction SilentlyContinue | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.ToLower().StartsWith($$d) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"` $0
  Sleep 500
  StrLen $R6 $INSTDIR
  ${If} $R6 > 3
    ${If} $INSTDIR != $PROGRAMFILES64
      ${If} $INSTDIR != $PROGRAMFILES
        ${If} $INSTDIR != $WINDIR
          ${If} $INSTDIR != $PROFILE
            RMDir /r "$INSTDIR"
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Call un.KimiGitRemoveFromPath
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
  DeleteRegKey HKLM "${REG_UNINSTALL}"
  DeleteRegKey HKLM "${REG_APP}"
  SetRegView 32
  DeleteRegKey HKLM "${REG_APP}"
  SetRegView 64
SectionEnd

Function un.onInit
  SetRegView 64
  ReadRegStr $0 HKLM "${REG_APP}" "InstallLocation"
  ${If} $0 != ""
    StrCpy $INSTDIR $0
  ${EndIf}
FunctionEnd

Function un.KimiGitRemoveFromPath
  StrCpy $R0 "$INSTDIR\cmd"
  ReadRegStr $R1 HKLM "${REG_ENV}" "Path"
  StrCpy $R2 $R1
  StrCpy $R7 ""
  kimi_path_un_loop:
    StrCmp $R2 "" kimi_path_un_scan_done
    StrCpy $R5 ""
  kimi_path_un_tok_loop:
    StrCmp $R2 "" kimi_path_un_tok_done
    StrCpy $R6 $R2 1 0
    StrCpy $R2 $R2 "" 1
    StrCmp $R6 ";" kimi_path_un_tok_done
    StrCpy $R5 "$R5$R6"
    Goto kimi_path_un_tok_loop
  kimi_path_un_tok_done:
    StrCmp $R5 "" kimi_path_un_loop
    StrCmp $R5 $R0 kimi_path_un_loop
    StrCmp $R7 "" kimi_path_un_first
    StrCpy $R7 "$R7;$R5"
    Goto kimi_path_un_loop
    kimi_path_un_first:
    StrCpy $R7 "$R5"
    Goto kimi_path_un_loop
  kimi_path_un_scan_done:
  StrCmp $R7 $R1 kimi_path_un_done
    WriteRegExpandStr HKLM "${REG_ENV}" "Path" "$R7"
  kimi_path_un_done:
FunctionEnd
