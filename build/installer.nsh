; Inclus automatiquement par electron-builder (installeur assisté).
; Toujours installer pour l'utilisateur courant : pas de page « pour moi / pour tous »,
; pas d'élévation, et les mises à jour automatiques restent silencieuses.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Page d'accueil avec la bannière latérale (build/installerSidebar.bmp).
!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend
