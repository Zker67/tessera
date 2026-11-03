import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../api/client.dart';
import '../../../data/providers.dart';
import '../../../l10n/labels.dart';
import '../../../theme/motion.dart';
import '../../../theme/tokens.dart';
import '../../../widgets/feedback.dart';
import '../subscription_actions.dart';
import '../../../widgets/ink_tap.dart';

/// 用系统浏览器打开入口地址。
Future<void> openExternal(BuildContext context, String? url) async {
  final uri = url == null ? null : Uri.tryParse(url);
  var ok = false;
  if (uri != null && uri.hasScheme) {
    try {
      ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      ok = false;
    }
  }
  if (!ok && context.mounted) {
    showFailure(
      context,
      const ApiException(code: 'unexpected', message: '无法打开这个链接'),
    );
  }
}

/// 删除一条子记录（确认后执行），成功后刷新。
Future<void> confirmDeleteChild(
  BuildContext context,
  WidgetRef ref, {
  required String type,
  required Rec record,
  required String what,
}) async {
  final ok = await showConfirm(
    context,
    title: '删除$what',
    confirmLabel: '删除',
    confirmIcon: FLucideIcons.trash2,
    destructive: true,
  );
  if (!ok || !context.mounted) return;
  final api = ref.read(requireApiProvider);
  final r = await runDelete(context, ref, () => deleteChild(api, type, record));
  if (r != null) ref.refreshTessera();
}

/// 依赖列表的说明，如"付款记录 3 条、权益 1 条"。
String dependencyText(List<Map<String, dynamic>> deps) => [
  for (final d in deps)
    '${label('entity_type', d['entity_type'] as String?)} ${d['count']} 条',
].join('、');

/// 执行删除：被引用时列出依赖（[onBlocked] 可以给出替代动作，如改为归档），其他错误按 [runWrite] 处理。
Future<T?> runDelete<T>(
  BuildContext context,
  WidgetRef ref,
  Future<T> Function() action, {
  String success = '已删除',
  Future<void> Function(String dependencies)? onBlocked,
}) async {
  try {
    final result = await action();
    if (context.mounted) showSuccess(context, success);
    return result;
  } on ApiException catch (e) {
    if (!context.mounted) return null;
    if (e.dependencies.isNotEmpty) {
      final deps = dependencyText(e.dependencies);
      if (onBlocked != null) {
        await onBlocked(deps);
      } else {
        await showConfirm(
          context,
          title: '还有关联记录',
          message: '仍被这些记录引用：$deps。先处理它们再删除。',
          confirmLabel: '知道了',
        );
      }
      return null;
    }
    return runWrite(
      context,
      () => Future<T>.error(e),
      onConflictRefresh: ref.refreshTessera,
    );
  }
}

/// 小图标按钮（带 tooltip）。
class IconAction extends StatelessWidget {
  const IconAction({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPress,
    this.destructive = false,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPress;
  final bool destructive;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Tooltip(
      message: tooltip,
      child: FButton.icon(
        onPress: onPress,
        variant: FButtonVariant.ghost,
        child: Icon(icon, color: destructive ? t.red : null),
      ),
    );
  }
}

/// 分区右上角的"添加"按钮。
class AddButton extends StatelessWidget {
  const AddButton({super.key, required this.label, required this.onPress});

  final String label;
  final VoidCallback onPress;

  @override
  Widget build(BuildContext context) => FButton(
    onPress: onPress,
    variant: FButtonVariant.ghost,
    size: FButtonSizeVariant.sm,
    mainAxisSize: MainAxisSize.min,
    prefix: const Icon(FLucideIcons.plus),
    child: Text(label),
  );
}

/// 列表行：图标 + 标题 + 副标题 + 右侧操作。整行可点（编辑）。
class DetailRow extends StatelessWidget {
  const DetailRow({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
    this.extra,
    this.trailing = const [],
    this.onTap,
    this.iconColor,
    this.titleWidget,
  });

  final IconData icon;
  final String title;
  final String? subtitle;

  /// 副标题下面的附加内容（徽标等）。
  final Widget? extra;
  final List<Widget> trailing;
  final VoidCallback? onTap;
  final Color? iconColor;
  final Widget? titleWidget;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final row = Padding(
      padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Icon(icon, size: 16, color: iconColor ?? t.ink2),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                titleWidget ??
                    Text(
                      title,
                      style: TextStyle(
                        fontSize: 14.5,
                        fontWeight: FontWeight.w500,
                        color: t.ink,
                      ),
                    ),
                if (subtitle != null && subtitle!.isNotEmpty) ...[
                  const SizedBox(height: 3),
                  Text(
                    subtitle!,
                    style: TextStyle(
                      fontSize: 12.5,
                      color: t.ink2,
                      height: 1.4,
                    ),
                  ),
                ],
                if (extra != null) ...[const SizedBox(height: 6), extra!],
              ],
            ),
          ),
          if (trailing.isNotEmpty) ...[
            const SizedBox(width: 6),
            Row(mainAxisSize: MainAxisSize.min, children: trailing),
          ],
        ],
      ),
    );
    if (onTap == null) return row;
    return InkTap(
      onTap: onTap,
      borderRadius: BorderRadius.circular(TesseraTokens.controlRadius),
      child: row,
    );
  }
}

/// 一组行，行间细分隔线。
class RowGroup extends StatelessWidget {
  const RowGroup({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var i = 0; i < children.length; i++) ...[
          if (i > 0) Divider(height: 1, color: t.line),
          children[i],
        ],
      ],
    );
  }
}

/// 分区内的空状态：一行说明 + 一个动作。
class InlineEmpty extends StatelessWidget {
  const InlineEmpty({
    super.key,
    required this.icon,
    required this.message,
    this.actionLabel,
    this.onAction,
  });

  final IconData icon;
  final String message;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 18, horizontal: 16),
      decoration: BoxDecoration(
        color: t.sunk,
        borderRadius: BorderRadius.circular(TesseraTokens.radius),
      ),
      child: Row(
        children: [
          Icon(icon, size: 18, color: t.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              style: TextStyle(fontSize: 13.5, color: t.ink2),
            ),
          ),
          if (actionLabel != null && onAction != null)
            FButton(
              onPress: onAction,
              variant: FButtonVariant.outline,
              size: FButtonSizeVariant.sm,
              mainAxisSize: MainAxisSize.min,
              prefix: const Icon(FLucideIcons.plus),
              child: Text(actionLabel!),
            ),
        ],
      ),
    );
  }
}

/// 分段切换：`sunk` 底的胶囊组，选中项为 `card` 底 + 加粗，指示块平滑滑动（`base`）。
class SegmentBar extends StatelessWidget {
  const SegmentBar({
    super.key,
    required this.items,
    required this.index,
    required this.onChanged,
  });

  final List<(IconData, String)> items;
  final int index;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    return Container(
      height: 42,
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: t.sunk,
        borderRadius: BorderRadius.circular(11),
      ),
      child: LayoutBuilder(
        builder: (context, c) {
          final w = c.maxWidth / items.length;
          return Stack(
            children: [
              AnimatedPositioned(
                duration: m.base,
                curve: Motion.standard,
                left: w * index,
                top: 0,
                bottom: 0,
                width: w,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: t.card,
                    borderRadius: BorderRadius.circular(8),
                    boxShadow: t.drop,
                  ),
                ),
              ),
              Row(
                children: [
                  for (var i = 0; i < items.length; i++)
                    Expanded(
                      child: Semantics(
                        button: true,
                        selected: i == index,
                        child: InkTap(
                          borderRadius: BorderRadius.circular(8),
                          onTap: () => onChanged(i),
                          child: Center(
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  items[i].$1,
                                  size: 14,
                                  color: i == index ? t.ink : t.ink3,
                                ),
                                const SizedBox(width: 6),
                                Flexible(
                                  child: Text(
                                    items[i].$2,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 13.5,
                                      color: i == index ? t.ink : t.ink2,
                                      fontWeight: i == index
                                          ? FontWeight.w600
                                          : FontWeight.w400,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ],
          );
        },
      ),
    );
  }
}

/// 桌面的页签（`.ui/layouts.md`：桌面详情"分段改为页签"）：图标 + 文字，下划线指示块平滑滑动（`base`）。
class TabStrip extends StatelessWidget {
  const TabStrip({
    super.key,
    required this.items,
    required this.index,
    required this.onChanged,
  });

  final List<(IconData, String)> items;
  final int index;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    return SizedBox(
      height: 42,
      child: LayoutBuilder(
        builder: (context, c) {
          final w = c.maxWidth / items.length;
          return Stack(
            children: [
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                child: Divider(height: 1, color: t.line),
              ),
              AnimatedPositioned(
                duration: m.base,
                curve: Motion.standard,
                left: w * index + 12,
                width: w - 24,
                bottom: 0,
                height: 2,
                child: ColoredBox(color: t.ink),
              ),
              Row(
                children: [
                  for (var i = 0; i < items.length; i++)
                    Expanded(
                      child: Semantics(
                        button: true,
                        selected: i == index,
                        child: InkTap(
                          onTap: () => onChanged(i),
                          child: Center(
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  items[i].$1,
                                  size: 14,
                                  color: i == index ? t.ink : t.ink3,
                                ),
                                const SizedBox(width: 6),
                                Flexible(
                                  child: Text(
                                    items[i].$2,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 13.5,
                                      color: i == index ? t.ink : t.ink2,
                                      fontWeight: i == index
                                          ? FontWeight.w600
                                          : FontWeight.w400,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ],
          );
        },
      ),
    );
  }
}
