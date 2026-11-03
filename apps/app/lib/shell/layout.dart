import 'package:material_ui/material_ui.dart';

/// 宽度 < 720 用手机布局，≥ 720 用桌面布局（`.ui/layouts.md`「自适应规则」）。
const double desktopBreakpoint = 720;

bool isDesktopLayout(BuildContext context) =>
    MediaQuery.sizeOf(context).width >= desktopBreakpoint;
