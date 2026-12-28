!include "${BUILD_RESOURCES_DIR}\templateAssociations.nsh"

; MaxLabel visual theme for electron-builder's assisted installer.
SetFont /LANG=2052 "Microsoft YaHei UI" 9
!define MUI_TEXTCOLOR "173959"
!define MUI_BGCOLOR "FFFFFF"

!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW MaxWelcome
  !insertmacro MUI_PAGE_WELCOME
  !define MUI_LICENSEPAGE_CHECKBOX
!macroend

; Leave the directory validation PRE callback and the standard finish-page
; launch action in place. Only attach to the visual lifecycle.
!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW MaxProgress
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE MaxProgressEnd
  Var MaxDefaultsLink
  Var MaxDefaultsTarget
  !define MUI_FINISHPAGE_LINK "$MaxDefaultsLink"
  !define MUI_FINISHPAGE_LINK_LOCATION "$MaxDefaultsTarget"
  Var MaxFinishTitle
  Var MaxFinishMessage
  !define MUI_FINISHPAGE_TITLE "$MaxFinishTitle"
  !define MUI_FINISHPAGE_TEXT "$MaxFinishMessage"
!macroend

!ifndef BUILD_UNINSTALLER
  !define MUI_CUSTOMFUNCTION_GUIINIT MaxInit
  !macro customHeader
    Var MaxArtwork
    Function MaxInit
      StrCpy $MaxDefaultsLink "Set default apps for .msdx and .lsdx"
      StrCpy $MaxFinishTitle "$(MUI_TEXT_FINISH_INFO_TITLE)"
      StrCpy $MaxFinishMessage "$(MUI_TEXT_FINISH_INFO_TEXT)"
      ${If} $LANGUAGE == 2052
        StrCpy $MaxDefaultsLink "设置 .msdx 和 .lsdx 的默认打开程序"
        StrCpy $MaxFinishTitle "MaxLabel 已安装完成"
        StrCpy $MaxFinishMessage "已注册 .msdx 和 .lsdx 模板。如果双击仍打开其他软件，请点击下方链接，在默认应用中选择 MaxLabel。$\r$\n$\r$\n点击“完成”退出安装向导。"
      ${EndIf}
      SetCtlColors $mui.Header.Text 103C64 FFFFFF
      SetCtlColors $mui.Header.SubText 48647C FFFFFF
    FunctionEnd

    Function MaxWelcome
      SetCtlColors $mui.WelcomePage.Title 0B4272 FFFFFF
      SetCtlColors $mui.WelcomePage.Text 3F5871 FFFFFF
      ${If} $LANGUAGE == 2052
        SendMessage $mui.WelcomePage.Title ${WM_SETTEXT} 0 "STR:欢迎安装 MaxLabel"
        SendMessage $mui.WelcomePage.Text ${WM_SETTEXT} 0 "STR:设计标签，连接数据，批量打印。$\r$\n$\r$\n在画布上添加文字、条码和图片，也可以导入表格，为每一行数据生成一张标签。$\r$\n$\r$\n点击“下一步”阅读许可协议。"
      ${EndIf}
    FunctionEnd

    Function MaxProgress
      ; Size the artwork from the actual dialog client area at the current DPI.
      ; The native status text and progress bar remain live above it.
      System::Store S
      StrCpy $0 $mui.InstFilesPage
      InitPluginsDir
      File /oname=$PLUGINSDIR\max-progress.bmp "${BUILD_RESOURCES_DIR}\installerProgress.bmp"
      System::Call 'user32::GetClientRect(p r0, @r1)'
      System::Call '*$1(i,i,i.r1,i.r2)'
      IntOp $3 $1 * 126
      IntOp $3 $3 / 450
      IntOp $4 $2 - $3
      IntOp $4 $4 - 8
      IntOp $5 $2 / 3
      ${If} $4 >= $5
        System::Call 'user32::LoadImageW(p 0, w "$PLUGINSDIR\max-progress.bmp", i 0, i r1, i r3, i 0x10) p.r6'
        ${If} $6 != 0
          StrCpy $MaxArtwork $6
          System::Call 'user32::CreateWindowExW(i 0, w "STATIC", p 0, i 0x5000000E, i 0, i r4, i r1, i r3, p r0, p 0, p 0, p 0) p.r7'
          SendMessage $7 ${STM_SETIMAGE} 0 $6
        ${EndIf}
      ${EndIf}
      System::Store L
    FunctionEnd

    Function MaxProgressEnd
      ${If} $MaxArtwork != 0
        ${NSD_FreeImage} $MaxArtwork
        StrCpy $MaxArtwork 0
      ${EndIf}
    FunctionEnd
  !macroend

  ; 随 MaxLabel 静默安装 Virbox 用户工具（精锐 5 加密狗运行环境）。
  ; 官方文档：静默安装必须用大写 /S；每用户安装不是管理员，用 runas 提权并等待返回码。
  !macro customInstall
    !insertmacro MaxRegisterTemplates
    InitPluginsDir
    File /oname=$PLUGINSDIR\virbox.exe "${BUILD_RESOURCES_DIR}\virbox.exe"
    DetailPrint "正在安装 Virbox 用户工具..."
    Push $0
    Push $1
    Push $2
    StrCpy $0 "-1"
    ${If} ${UAC_IsAdmin}
      ExecWait '"$PLUGINSDIR\virbox.exe" /S /senseshield_hide_taskbar_icon /not_create_desktop_shortcuts /not_create_startmenu_shortcuts' $0
    ${Else}
      ${StdUtils.ExecShellWaitEx} $1 $2 "$PLUGINSDIR\virbox.exe" "runas" "/S /senseshield_hide_taskbar_icon /not_create_desktop_shortcuts /not_create_startmenu_shortcuts"
      ${If} $1 == "ok"
        ${StdUtils.WaitForProcEx} $0 $2
      ${EndIf}
    ${EndIf}
    Delete "$PLUGINSDIR\virbox.exe"
    ${If} $0 != "0"
    ${AndIf} $0 != "3"
      MessageBox MB_ICONEXCLAMATION|MB_OK "Virbox 用户工具安装未完成（返回码：$0）。请以管理员身份重新运行安装程序。"
    ${EndIf}
    Pop $2
    Pop $1
    Pop $0
  !macroend
!endif
