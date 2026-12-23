; Standalone Windows installer for Win7-adapted Git for Windows (built by tools/git/package.mjs).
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
  ; Stop only processes whose executable lives inside $INSTDIR (PS 2.0 compatible Get-WmiObject,
  ; no Get-CimInstance and no cross-bitness MainModule.Path access). Never touches processes of
  ; other Git installations elsewhere on the machine. $R9 = $INSTDIR without trailing backslash.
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

  ; Clean upgrade: remove stale files from an earlier Git installation at this directory so
  ; files deleted by newer upstream releases never linger. Only clean directories that actually
  ; held Git (our registry InstallLocation match, or an existing cmd\git.exe) and pass safety guards.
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
      DetailPrint "Removing previous Git directory $INSTDIR for clean upgrade..."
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
SectionEnd

Section "Add Git to system PATH" SEC_PATH
  ${If} $KimiSkipPath == 1
    DetailPrint "Skipped system PATH update by request"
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
  ${GetParameters} $0
  ${GetOptions} $0 "/KIMI_NO_PATH" $1
  ${IfNot} ${Errors}
    StrCpy $KimiSkipPath 1
  ${EndIf}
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
