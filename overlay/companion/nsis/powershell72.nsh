; Bundled PowerShell 7.2.24 LTS option and WinRM-free offline MSI install for the community installer.
; Placed under companion/nsis by overlay and included from upstream build/installer.nsh.
!ifndef KIMI_WIN7_PS72_NSH
!define KIMI_WIN7_PS72_NSH

!include LogicLib.nsh
!include FileFunc.nsh
!include nsDialogs.nsh

!ifndef BM_GETCHECK
  !define BM_GETCHECK 0x00F0
!endif
!ifndef BM_SETCHECK
  !define BM_SETCHECK 0x00F1
!endif
!ifndef BST_CHECKED
  !define BST_CHECKED 1
!endif

!ifndef BUILD_UNINSTALLER
Var KimiPs72Selected
Var KimiPs72Checkbox

!macro customInit
  StrCpy $KimiPs72Selected "1"
  ${GetParameters} $R0
  ${GetOptions} $R0 "/KIMI_NO_PS72" $R1
  ${IfNot} ${Errors}
    StrCpy $KimiPs72Selected "0"
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Page custom kimiPs72PageCreate kimiPs72PageLeave
!macroend

Function kimiPs72PageCreate
  nsDialogs::Create 1018
  Pop $0

  ${NSD_CreateLabel} 0 0 100% 22u "Additional component (selected by default) / Optional component:"
  Pop $1

  ${NSD_CreateCheckbox} 10u 28u 98% 22u "Install PowerShell 7.2.24 LTS (recommended: modern pwsh terminal) 同时安装 PowerShell 7.2.24 LTS"
  Pop $KimiPs72Checkbox
  StrCmp $KimiPs72Selected "1" 0 +2
    SendMessage $KimiPs72Checkbox ${BM_SETCHECK} ${BST_CHECKED} 0

  ${NSD_CreateLabel} 10u 56u 98% 58u "Bundled offline installer; no download needed. PowerShell 7 goes to Program Files\PowerShell\7 and runs alongside system PowerShell without modifying PowerShell 2.0. Uncheck to skip installing PowerShell."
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
FunctionEnd

!endif

!macro installKimiPowerShell72
  ${If} $KimiPs72Selected != "0"
    ${If} ${FileExists} "$PROGRAMFILES64\PowerShell\7\pwsh.exe"
      DetailPrint "PowerShell 7 already present at $PROGRAMFILES64\PowerShell\7\pwsh.exe - keeping existing version."
    ${Else}
      DetailPrint "Installing bundled PowerShell 7.2.24 LTS (offline, WinRM remoting left unchanged)..."
      SetOutPath "$PLUGINSDIR\kimi-ps72"
      File "$%KIMI_PS72_MSI%"
      StrCpy $R1 "$WINDIR\Sysnative\msiexec.exe"
      IfFileExists $R1 +2 0
      StrCpy $R1 "$WINDIR\System32\msiexec.exe"
      ExecWait '"$R1" /i "$PLUGINSDIR\kimi-ps72\PowerShell-7.2.24-win-x64.msi" /qn /norestart USE_MU=0 ENABLE_MU=0 PWRSHPLUGIN_VERSION=4.0.0.0' $0
      ${If} $0 == 0
        DetailPrint "PowerShell 7.2.24 LTS installed successfully."
      ${ElseIf} $0 == 3010
        DetailPrint "PowerShell 7.2.24 LTS installed (exit 3010 indicates Windows restart requested by MSI; not restarted automatically)."
      ${Else}
        DetailPrint "PowerShell 7.2 MSI returned $0 - continuing application install (bundled shell and app remain usable)."
      ${EndIf}
      Delete "$PLUGINSDIR\kimi-ps72\PowerShell-7.2.24-win-x64.msi"
      SetOutPath "$INSTDIR"
    ${EndIf}
  ${Else}
    DetailPrint "Bundled PowerShell 7.2 installation skipped."
  ${EndIf}
!macroend

!endif
