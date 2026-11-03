import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';
import 'package:tessera_app/theme/theme.dart';

/// 用 Tessera 主题包住待测组件（亮或暗）。
Widget themed(
  Widget child, {
  Brightness brightness = Brightness.light,
  bool touch = false,
}) {
  final forui = foruiTheme(brightness: brightness, touch: touch);
  // 与 app.dart 完全一致：FTheme 包住整个 Navigator，Material 只来自根部那层透明垫底，
  // 不用 Scaffold（它自带 Material，会掩盖真实 App 里缺 Material 祖先的问题）。
  return MaterialApp(
    theme: materialTheme(forui, brightness),
    builder: (context, navigator) => FTheme(
      data: forui,
      child: Material(
        type: MaterialType.transparency,
        child: FToaster(child: navigator!),
      ),
    ),
    home: ColoredBox(
      color: forui.colors.background,
      child: Padding(padding: const EdgeInsets.all(16), child: child),
    ),
  );
}
