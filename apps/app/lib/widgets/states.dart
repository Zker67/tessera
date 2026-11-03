import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../api/errors.dart';
import '../theme/tokens.dart';

/// 空状态：一行说明 + 一个动作（`.ui/components.md`）。
class EmptyState extends StatelessWidget {
  const EmptyState({
    super.key,
    required this.icon,
    required this.message,
    this.actionLabel,
    this.actionIcon,
    this.onAction,
  });

  final IconData icon;
  final String message;
  final String? actionLabel;
  final IconData? actionIcon;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 28, color: t.ink3),
            const SizedBox(height: 10),
            Text(
              message,
              textAlign: TextAlign.center,
              style: TextStyle(color: t.ink2, fontSize: 14),
            ),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 14),
              FButton(
                onPress: onAction,
                variant: FButtonVariant.outline,
                mainAxisSize: MainAxisSize.min,
                prefix: actionIcon == null ? null : Icon(actionIcon),
                child: Text(actionLabel!),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// 加载失败：说明发生了什么 + 重试。
class ErrorState extends StatelessWidget {
  const ErrorState({super.key, required this.error, required this.onRetry});

  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final message = error is ApiException
        ? (error as ApiException).message
        : '加载失败';
    return EmptyState(
      icon: FLucideIcons.circleAlert,
      message: message,
      actionLabel: '重试',
      actionIcon: FLucideIcons.refreshCw,
      onAction: onRetry,
    );
  }
}

/// 页面标题（手机页面顶部）。
class PageTitle extends StatelessWidget {
  const PageTitle(this.text, {super.key, this.trailing});

  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: Row(
        children: [
          Expanded(
            child: Text(
              text,
              style: TextStyle(
                fontSize: 22,
                fontWeight: FontWeight.w600,
                color: t.ink,
              ),
            ),
          ),
          ?trailing,
        ],
      ),
    );
  }
}
