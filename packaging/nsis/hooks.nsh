; QTerminal NSIS Installer Hooks
; Stops running main and sidecar processes (qterminal.exe, qterminal-pty-daemon.exe,
; and qterminal-elevated-helper.exe) before install/uninstall overwrites or deletes
; binaries in $INSTDIR so Windows file locks never halt upgrades or removals.

!include "LogicLib.nsh"

!macro _QTERMINAL_STOP_RUNNING_PROCESSES
  ; Close main app first if still running so it does not respawn the daemon.
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /T /IM qterminal.exe'
  Pop $0
  Pop $1

  ; Stop persistent PTY daemon before overwriting/deleting it (hidden, no console flash).
  ${If} ${FileExists} "$INSTDIR\qterminal-pty-daemon.exe"
    nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /T /IM qterminal-pty-daemon.exe'
    Pop $0
    Pop $1
  ${EndIf}

  ; Ensure elevated helper is not locking its binary in $INSTDIR.
  ${If} ${FileExists} "$INSTDIR\qterminal-elevated-helper.exe"
    nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /T /IM qterminal-elevated-helper.exe'
    Pop $0
    Pop $1
  ${EndIf}

  Sleep 300
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro _QTERMINAL_STOP_RUNNING_PROCESSES
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro _QTERMINAL_STOP_RUNNING_PROCESSES
!macroend
