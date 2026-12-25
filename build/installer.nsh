; K-04: register the leaf:// URL scheme in the Windows NSIS installer.
;
; electron-builder's top-level `protocols` writes macOS Info.plist / Linux
; desktop entries; Windows needs this customInstall hook to write the registry.
; SHELL_CONTEXT follows per-user / per-machine install mode (this repo uses
; nsis.perMachine=false, so the default is HKCU).
!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\leaf" "" "URL:Leaf Protocol"
  WriteRegStr SHELL_CONTEXT "Software\Classes\leaf" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\leaf\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\leaf\shell\open\command" "" `"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"`
!macroend

!macro customUnInstall
  DeleteRegKey SHELL_CONTEXT "Software\Classes\leaf"
!macroend
