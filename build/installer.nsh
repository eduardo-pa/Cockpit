; Instalação só por usuário: ignora a escolha "todos os usuários", que pediria elevação.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; /allusers tem precedência sobre a página acima e pode pedir elevação: recusa.
!macro recusarAllUsers
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/allusers" $R1
  ${IfNot} ${Errors}
    MessageBox MB_OK|MB_ICONEXCLAMATION "O ${PRODUCT_NAME} é instalado apenas por usuário. Execute novamente sem /allusers." /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
  ClearErrors
!macroend

; shortcut: no desinstalador o template trata /allusers antes deste gancho; só trocando o script NSIS inteiro.
!macro customUnInit
  !insertmacro recusarAllUsers
!macroend

; Cobre o modo silencioso, que não passa pela página acima.
!macro customInit
  !insertmacro recusarAllUsers
  StrCpy $hasPerMachineInstallation "0"
  !insertmacro setInstallModePerUser
!macroend

; Substitui o padrão do electron-builder, que encerra o processo : o Cockpit do humano nunca é fechado à força.
; nsProcess: 0 = aberto, 603 = não encontrado. Qualquer outro resultado também aborta.
; shortcut: compara só o nome do .exe (vale para qualquer Cockpit.exe aberto); filtrar por caminho exigiria PowerShell.
!macro customCheckAppRunning
  ; O desinstalador silencioso passa aqui antes de o template tratar /allusers.
  !ifdef BUILD_UNINSTALLER
    !insertmacro recusarAllUsers
  !endif
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $0
  ; Na atualização automática o Cockpit dispara o instalador pouco antes de sair: espera até 30 s.
  ${if} ${isUpdated}
    StrCpy $1 0
    ${do}
      ${if} $0 != 0
      ${orIf} $1 >= 60
        ${exitDo}
      ${endIf}
      Sleep 500
      IntOp $1 $1 + 1
      ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $0
    ${loop}
  ${endIf}
  ${nsProcess::Unload}
  ${if} $0 != 603
    MessageBox MB_OK|MB_ICONEXCLAMATION "O ${PRODUCT_NAME} está aberto (ou não foi possível conferir).$\r$\nFeche-o manualmente e execute novamente. Nada foi encerrado." /SD IDOK
    SetErrorLevel 2
    Quit
  ${endIf}
!macroend
