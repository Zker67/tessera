; Windows 安装程序和卸载程序的简体中文界面。mygo build 在它自带的语言之后引入本文件
; （mygo.config.ts 的 windows.installerInclude）。NSIS 按系统语言显示，其他系统语言下是英文。
!insertmacro MUI_LANGUAGE "SimpChinese"
LangString MYGO_DESKTOP_SHORTCUT ${LANG_SIMPCHINESE} "创建桌面快捷方式"
