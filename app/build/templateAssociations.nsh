; Keep the previous class across upgrades. Windows owns the user's explicit choice.
!define MAX_CAPS "Software\MaxLabel\Capabilities"
!macro MaxAssociate EXT CLASS DESCRIPTION
  ReadRegStr $0 SHELL_CONTEXT "Software\Classes\.${EXT}" ""
  ${If} $0 != "${CLASS}"
    WriteRegStr SHELL_CONTEXT "Software\MaxLabel\PreviousClasses" "${EXT}" "$0"
  ${EndIf}
  WriteRegStr SHELL_CONTEXT "Software\Classes\${CLASS}" "" "${DESCRIPTION}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${CLASS}\DefaultIcon" "" '"$INSTDIR\resources\msdx.ico",0'
  WriteRegStr SHELL_CONTEXT "Software\Classes\${CLASS}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${CLASS}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}" "" "${CLASS}"
  WriteRegStr SHELL_CONTEXT "${MAX_CAPS}\FileAssociations" ".${EXT}" "${CLASS}"
!macroend

!macro MaxRegisterTemplates
  Push $0
  File /oname=$INSTDIR\resources\msdx.ico "${BUILD_RESOURCES_DIR}\msdx.ico"
  !insertmacro MaxAssociate msdx MaxLabel.Template "MaxLabel 标签模板"
  !insertmacro MaxAssociate lsdx MaxLabel.LegacyTemplate "LabelShop 标签模板"
  WriteRegStr SHELL_CONTEXT "${MAX_CAPS}" "ApplicationName" "MaxLabel"
  WriteRegStr SHELL_CONTEXT "${MAX_CAPS}" "ApplicationDescription" "MaxLabel 标签设计与打印"
  WriteRegStr SHELL_CONTEXT "${MAX_CAPS}" "ApplicationIcon" '"$appExe",0'
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "MaxLabel" "${MAX_CAPS}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  StrCpy $MaxDefaultsTarget "ms-settings:defaultapps"
  ${If} ${AtLeastBuild} 22621
    ${If} $installMode == "all"
      StrCpy $MaxDefaultsTarget "ms-settings:defaultapps?registeredAppMachine=MaxLabel"
    ${Else}
      StrCpy $MaxDefaultsTarget "ms-settings:defaultapps?registeredAppUser=MaxLabel"
    ${EndIf}
  ${ElseIfNot} ${AtLeastBuild} 10240
    StrCpy $MaxDefaultsTarget "shell:ControlPanelFolder"
  ${EndIf}
  Pop $0
!macroend

!macro MaxRestore EXT CLASS
  ReadRegStr $0 SHELL_CONTEXT "Software\Classes\.${EXT}" ""
  ${If} $0 == "${CLASS}"
    ReadRegStr $0 SHELL_CONTEXT "Software\MaxLabel\PreviousClasses" "${EXT}"
    ${If} $0 == ""
      DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}" ""
    ${Else}
      WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}" "" "$0"
    ${EndIf}
  ${EndIf}
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${CLASS}"
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids"
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.${EXT}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${CLASS}"
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    Push $0
    !insertmacro MaxRestore msdx MaxLabel.Template
    !insertmacro MaxRestore lsdx MaxLabel.LegacyTemplate
    DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "MaxLabel"
    DeleteRegKey SHELL_CONTEXT "${MAX_CAPS}"
    DeleteRegKey SHELL_CONTEXT "Software\MaxLabel\PreviousClasses"
    DeleteRegKey /ifempty SHELL_CONTEXT "Software\MaxLabel"
    Pop $0
  ${EndIf}
!macroend
