; QTerminal Pure Rust + Slint NSIS Installer Script (Windows x64)
Unicode true
!include "MUI2.nsh"
!include "hooks.nsh"

!ifndef VERSION
  !define VERSION "0.3.0"
!endif

!ifndef OUTFILE
  !define OUTFILE "..\..\dist-release\${VERSION}v\QTerminal_${VERSION}_x64-setup.exe"
!endif

Name "QTerminal ${VERSION}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\QTerminal"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ICON "..\..\crates\qterminal-app\assets\icons\icon.ico"
!define MUI_UNICON "..\..\crates\qterminal-app\assets\icons\icon.ico"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Korean"
!insertmacro MUI_LANGUAGE "English"

Section "QTerminal" SecMain
  !insertmacro NSIS_HOOK_PREINSTALL
  SetOutPath "$INSTDIR"
  File "..\..\target\release\qterminal.exe"
  File "..\..\target\release\qterminal-pty-daemon.exe"
  File "..\..\target\release\qterminal-elevated-helper.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\QTerminal"
  CreateShortcut "$SMPROGRAMS\QTerminal\QTerminal.lnk" "$INSTDIR\qterminal.exe" "" "$INSTDIR\qterminal.exe" 0
  CreateShortcut "$DESKTOP\QTerminal.lnk" "$INSTDIR\qterminal.exe" "" "$INSTDIR\qterminal.exe" 0

  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal" "DisplayName" "QTerminal ${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal" "DisplayIcon" "$INSTDIR\qterminal.exe,0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal" "Publisher" "QTerminal"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal" "NoRepair" 1
SectionEnd

Section "Uninstall"
  !insertmacro NSIS_HOOK_PREUNINSTALL
  Delete "$DESKTOP\QTerminal.lnk"
  Delete "$SMPROGRAMS\QTerminal\QTerminal.lnk"
  RMDir "$SMPROGRAMS\QTerminal"
  Delete "$INSTDIR\qterminal.exe"
  Delete "$INSTDIR\qterminal-pty-daemon.exe"
  Delete "$INSTDIR\qterminal-elevated-helper.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QTerminal"
SectionEnd
