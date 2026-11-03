import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../l10n/labels.dart';
import '../theme/tokens.dart';

/// 徽标的语气：决定颜色。
enum BadgeTone { neutral, good, warn, danger, muted }

/// 胶囊徽标：图标 + 文字（`.ui/components.md`「徽标」）。
class StatusBadge extends StatelessWidget {
  const StatusBadge({
    super.key,
    required this.label,
    this.icon,
    this.tone = BadgeTone.neutral,
  });

  final String label;
  final IconData? icon;
  final BadgeTone tone;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final (fg, bg) = switch (tone) {
      BadgeTone.good => (t.green, t.green.withValues(alpha: 0.12)),
      BadgeTone.warn => (t.yellowInk, t.yellow.withValues(alpha: 0.55)),
      BadgeTone.danger => (t.red, t.red.withValues(alpha: 0.12)),
      BadgeTone.muted => (t.ink3, t.sunk),
      BadgeTone.neutral => (t.ink2, t.sunk),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 12, color: fg),
            const SizedBox(width: 4),
          ],
          Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: fg,
            ),
          ),
        ],
      ),
    );
  }
}

/// 可用性徽标（服务端推导的 `availability`）。
class AvailabilityBadge extends StatelessWidget {
  const AvailabilityBadge(this.availability, {super.key});

  final String availability;

  @override
  Widget build(BuildContext context) {
    final (tone, icon) = switch (availability) {
      'available' => (BadgeTone.good, FLucideIcons.circleCheck),
      'unavailable' => (BadgeTone.muted, FLucideIcons.circleX),
      'pending' => (BadgeTone.warn, FLucideIcons.hourglass),
      'needs_review' => (BadgeTone.danger, FLucideIcons.circleAlert),
      _ => (BadgeTone.neutral, FLucideIcons.circleHelp),
    };
    return StatusBadge(
      label: label('availability', availability),
      icon: icon,
      tone: tone,
    );
  }
}

/// 使用状态徽标。
class UsageBadge extends StatelessWidget {
  const UsageBadge(this.usageStatus, {super.key});

  final String usageStatus;

  @override
  Widget build(BuildContext context) {
    final (tone, icon) = switch (usageStatus) {
      'active' => (BadgeTone.neutral, FLucideIcons.activity),
      'trial' => (BadgeTone.warn, FLucideIcons.flaskConical),
      'pending_claim' ||
      'pending_activation' => (BadgeTone.warn, FLucideIcons.hourglass),
      'paused' => (BadgeTone.muted, FLucideIcons.pause),
      'expired' || 'revoked' => (BadgeTone.muted, FLucideIcons.archive),
      _ => (BadgeTone.neutral, FLucideIcons.circleHelp),
    };
    return StatusBadge(
      label: label('usage_status', usageStatus),
      icon: icon,
      tone: tone,
    );
  }
}

/// 续费状态徽标。"关闭"只表示本系统记录，不代表已向服务商取消。
class RenewBadge extends StatelessWidget {
  const RenewBadge(this.autoRenew, {super.key});

  final String autoRenew;

  @override
  Widget build(BuildContext context) {
    final (tone, icon) = switch (autoRenew) {
      'on' => (BadgeTone.neutral, FLucideIcons.repeat),
      'off' => (BadgeTone.muted, FLucideIcons.repeat1),
      'not_applicable' => (BadgeTone.muted, FLucideIcons.minus),
      _ => (BadgeTone.warn, FLucideIcons.circleHelp),
    };
    return StatusBadge(
      label: label('auto_renew', autoRenew),
      icon: icon,
      tone: tone,
    );
  }
}
