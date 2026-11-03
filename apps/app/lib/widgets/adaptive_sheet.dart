import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../shell/layout.dart';
import '../theme/motion.dart';
import '../theme/tokens.dart';

/// 自适应弹出（`.ui/components.md`「新建与编辑」「动效」）：
/// - 手机：底部面板，`slow` 时长带弹性滑入，可下拉关闭；
/// - 桌面：居中对话框，缩放 0.96 → 1 并淡入（`base`）。
///
/// [builder] 是可滚动的主体内容；[actions] 是底部按钮（手机上撑满宽度，桌面右对齐）。
/// 用 `Navigator.of(context).pop(result)` 关闭并返回结果。
Future<T?> showAdaptiveSheet<T>({
  required BuildContext context,
  required String title,
  IconData? icon,
  required WidgetBuilder builder,
  List<Widget> Function(BuildContext context)? actions,
  double desktopWidth = 520,
  bool dismissible = true,
}) {
  final m = Motion.of(context);
  Widget body(BuildContext ctx, {required bool desktop}) => _SheetBody(
    title: title,
    icon: icon,
    desktop: desktop,
    builder: builder,
    actions: actions,
  );

  if (!isDesktopLayout(context)) {
    final t = TesseraTokens.of(context);
    return showModalBottomSheet<T>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      isDismissible: dismissible,
      enableDrag: dismissible,
      showDragHandle: true,
      backgroundColor: t.card,
      barrierColor: const Color(0x66000000),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(TesseraTokens.heroRadius),
        ),
      ),
      sheetAnimationStyle: AnimationStyle(
        duration: m.slow,
        reverseDuration: m.base,
        curve: Motion.emphasized,
      ),
      builder: (ctx) => body(ctx, desktop: false),
    );
  }

  return showGeneralDialog<T>(
    context: context,
    barrierDismissible: dismissible,
    barrierLabel: '关闭',
    barrierColor: const Color(0x66000000),
    transitionDuration: m.base,
    pageBuilder: (ctx, _, _) => Center(
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: desktopWidth,
          maxHeight: MediaQuery.sizeOf(ctx).height * 0.86,
        ),
        child: Material(
          color: TesseraTokens.of(ctx).card,
          elevation: 12,
          shadowColor: const Color(0x55000000),
          borderRadius: BorderRadius.circular(TesseraTokens.heroRadius),
          clipBehavior: Clip.antiAlias,
          child: body(ctx, desktop: true),
        ),
      ),
    ),
    transitionBuilder: (ctx, animation, _, child) {
      final curved = CurvedAnimation(parent: animation, curve: Motion.standard);
      return FadeTransition(
        opacity: curved,
        child: ScaleTransition(
          scale: Tween(begin: 0.96, end: 1.0).animate(curved),
          child: child,
        ),
      );
    },
  );
}

class _SheetBody extends StatelessWidget {
  const _SheetBody({
    required this.title,
    required this.icon,
    required this.desktop,
    required this.builder,
    required this.actions,
  });

  final String title;
  final IconData? icon;
  final bool desktop;
  final WidgetBuilder builder;
  final List<Widget> Function(BuildContext context)? actions;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final buttons = actions?.call(context) ?? const <Widget>[];
    return Padding(
      // 手机键盘弹出时整体上移
      padding: EdgeInsets.only(
        bottom: desktop ? 0 : MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: EdgeInsets.fromLTRB(20, desktop ? 18 : 0, 12, 8),
            child: Row(
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 18, color: t.ink),
                  const SizedBox(width: 10),
                ],
                Expanded(
                  child: Text(
                    title,
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w600,
                      color: t.ink,
                    ),
                  ),
                ),
                if (desktop)
                  FButton.icon(
                    onPress: () => Navigator.of(context).maybePop(),
                    variant: FButtonVariant.ghost,
                    child: const Icon(FLucideIcons.x),
                  ),
              ],
            ),
          ),
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(20, 4, 20, 16),
              child: builder(context),
            ),
          ),
          if (buttons.isNotEmpty)
            Container(
              padding: EdgeInsets.fromLTRB(
                20,
                12,
                20,
                desktop ? 16 : 12 + MediaQuery.paddingOf(context).bottom,
              ),
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: t.line)),
              ),
              child: desktop
                  ? Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        for (var i = 0; i < buttons.length; i++) ...[
                          if (i > 0) const SizedBox(width: 10),
                          buttons[i],
                        ],
                      ],
                    )
                  : Row(
                      children: [
                        for (var i = 0; i < buttons.length; i++) ...[
                          if (i > 0) const SizedBox(width: 10),
                          Expanded(child: buttons[i]),
                        ],
                      ],
                    ),
            ),
        ],
      ),
    );
  }
}
