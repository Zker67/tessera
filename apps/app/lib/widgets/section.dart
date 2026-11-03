import 'package:material_ui/material_ui.dart';

import '../theme/tokens.dart';

/// 分区：图标 + 标题 + 可选的右侧操作。不放说明文字（`.ui/README.md` 原则 2）。
class Section extends StatelessWidget {
  const Section({
    super.key,
    required this.title,
    this.icon,
    this.trailing,
    required this.child,
    this.padding = const EdgeInsets.only(bottom: 20),
  });

  final String title;
  final IconData? icon;
  final Widget? trailing;
  final Widget child;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Padding(
      padding: padding,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 16, color: t.ink2),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  child: Text(
                    title,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                      color: t.ink2,
                    ),
                  ),
                ),
                ?trailing,
              ],
            ),
          ),
          child,
        ],
      ),
    );
  }
}

/// 面板：`card` 底色、圆角 14、细边线，用于把一组内容放在一起。
class Panel extends StatelessWidget {
  const Panel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
  });

  final Widget child;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: t.card,
        borderRadius: BorderRadius.circular(TesseraTokens.radius),
        border: Border.all(color: t.line),
      ),
      child: Padding(padding: padding, child: child),
    );
  }
}

/// 属性行：图标 + 名称 + 值（详情"概况"等处）。值为空时显示"未知"。
class PropertyRow extends StatelessWidget {
  const PropertyRow({
    super.key,
    required this.icon,
    required this.label,
    this.value,
    this.valueWidget,
    this.muted = false,
  });

  final IconData icon;
  final String label;
  final String? value;
  final Widget? valueWidget;

  /// 值是推定或未知时弱化显示。
  final bool muted;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final unknown = valueWidget == null && (value == null || value!.isEmpty);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 7),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Icon(icon, size: 15, color: t.ink3),
          ),
          const SizedBox(width: 10),
          SizedBox(
            width: 96,
            child: Text(label, style: TextStyle(fontSize: 13, color: t.ink2)),
          ),
          Expanded(
            child:
                valueWidget ??
                Text(
                  unknown ? '未知' : value!,
                  style: TextStyle(
                    fontSize: 14,
                    color: unknown || muted ? t.ink3 : t.ink,
                  ),
                ),
          ),
        ],
      ),
    );
  }
}
