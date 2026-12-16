; QTerminal NSIS Installer Hooks
; Stops running background sidecar processes (qterminal-pty-daemon.exe and
; qterminal-elevated-helper.exe) before install/uninstall overwrites or deletes
; binaries in $INSTDIR so Windows file locks never halt upgrades or removals.

!macro NSIS_HOOK_PREINSTALL
  ; Close main app first if still running so it does not respawn the daemon.
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"

  ; Stop persistent PTY daemon before overwriting it (hidden, no console flash).
  ${If} ${FileExists} "$INSTDIR\qterminal-pty-daemon.exe"
    nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /T /IM qterminal-pty-daemon.exe'
    Pop $0
    Pop $1
    Sleep 300
    !insertmacro CheckIfAppIsRunning "$INSTDIR\qterminal-pty-daemon.exe" "QTerminal PTY Daemon"
  ${EndIf}

  ; Ensure elevated helper is not locking its binary in $INSTDIR.
  ${If} ${FileExists} "$INSTDIR\qterminal-elevated-helper.exe"
    !insertmacro CheckIfAppIsRunning "$INSTDIR\qterminal-elevated-helper.exe" "QTerminal Elevated Helper"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Close main app first if still running so it does not respawn the daemon.
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"

  ; Stop persistent PTY daemon before deleting it (hidden, no console flash).
  ${If} ${FileExists} "$INSTDIR\qterminal-pty-daemon.exe"
    nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /T /IM qterminal-pty-daemon.exe'
    Pop $0
    Pop $1
    Sleep 300
    !insertmacro CheckIfAppIsRunning "$INSTDIR\qterminal-pty-daemon.exe" "QTerminal PTY Daemon"
  ${EndIf}

  ; Ensure elevated helper is not locking its binary in $INSTDIR.
  ${If} ${FileExists} "$INSTDIR\qterminal-elevated-helper.exe"
    !insertmacro CheckIfAppIsRunning "$INSTDIR\qterminal-elevated-helper.exe" "QTerminal Elevated Helper"
  ${EndIf}
!macroend
