import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../l10n/labels.dart';
import '../../../theme/motion.dart';
import '../../../theme/tokens.dart';
import '../../../util/format.dart';
import '../../../widgets/badges.dart';
import '../../../widgets/section.dart';
import 'child_editors.dart';
import 'detail_parts.dart';

/// 权益与余额：每条权益一张卡片（余额表达 + 刷新 / 滚存规则 + 批次）。
class EntitlementsTab extends ConsumerWidget {
  const EntitlementsTab({super.key, required this.detail});

  final SubscriptionDetail detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = detail.subscription;
    final add = AddButton(
      label: '权益',
      onPress: () => showEntitlementEditor(context, subscriptionId: s.id),
    );
    return Section(
      title: '权益与余额',
      icon: FLucideIcons.coins,
      trailing: detail.entitlements.isEmpty ? null : add,
      child: detail.entitlements.isEmpty
          ? InlineEmpty(
              icon: FLucideIcons.coins,
              message: '还没有记录权益',
              actionLabel: '添加权益',
              onAction: () =>
                  showEntitlementEditor(context, subscriptionId: s.id),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final b in detail.entitlements)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: EntitlementCard(view: b),
                  ),
              ],
            ),
    );
  }
}

IconData entitlementIcon(String kind) => switch (kind) {
  'consumable' => FLucideIcons.coins,
  'periodic' => FLucideIcons.refreshCw,
  'capacity' => FLucideIcons.usersRound,
  'feature' => FLucideIcons.sparkles,
  'unlimited' => FLucideIcons.infinity,
  _ => FLucideIcons.circleHelp,
};

class EntitlementCard extends ConsumerWidget {
  const EntitlementCard({super.key, required this.view});

  final BalanceView view;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final e = view.entitlement;
    final rules = <(IconData, String)>[
      if (e.refreshMethod != 'unknown')
        (
          FLucideIcons.refreshCw,
          [
            label('refresh_method', e.refreshMethod),
            if (e.nextRefreshAt != null)
              '下次 ${formatFlexDate(e.nextRefreshAt)}',
          ].join('，'),
        ),
      if (e.grantAmount != null)
        (
          FLucideIcons.gift,
          '每期发放 ${formatNumber(e.grantAmount)}${e.unit == null ? '' : ' ${e.unit}'}',
        ),
      if (e.rollover != 'unknown')
        (FLucideIcons.archiveRestore, _rolloverText(e)),
      if ((e.validityCondition ?? '').isNotEmpty)
        (FLucideIcons.shieldCheck, e.validityCondition!),
      if ((e.deductionOrder ?? '').isNotEmpty)
        (FLucideIcons.listOrdered, e.deductionOrder!),
    ];

    return Panel(
      padding: const EdgeInsets.fromLTRB(16, 12, 8, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(entitlementIcon(e.kind), size: 16, color: t.ink2),
              const SizedBox(width: 10),
              Expanded(
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: e.name,
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                          color: t.ink,
                        ),
                      ),
                      TextSpan(
                        text: '  ${label('entitlement_kind', e.kind)}',
                        style: TextStyle(fontSize: 12.5, color: t.ink3),
                      ),
                    ],
                  ),
                ),
              ),
              if (!e.unlimited)
                IconAction(
                  icon: FLucideIcons.pencilLine,
                  tooltip: '记录余额',
                  onPress: () => showBalanceEditor(context, entitlement: e),
                ),
              IconAction(
                icon: FLucideIcons.settings2,
                tooltip: '编辑权益',
                onPress: () => showEntitlementEditor(
                  context,
                  subscriptionId: e.subscriptionId,
                  existing: e,
                ),
              ),
              IconAction(
                icon: FLucideIcons.trash2,
                tooltip: '删除权益',
                destructive: true,
                onPress: () => confirmDeleteChild(
                  context,
                  ref,
                  type: RecordType.entitlements,
                  record: e,
                  what: '权益',
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: BalanceMeter(view: view),
          ),
          if (rules.isNotEmpty) ...[
            const SizedBox(height: 12),
            Wrap(
              spacing: 14,
              runSpacing: 6,
              children: [
                for (final r in rules)
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(r.$1, size: 13, color: t.ink3),
                      const SizedBox(width: 5),
                      Flexible(
                        child: Text(
                          r.$2,
                          style: TextStyle(fontSize: 12.5, color: t.ink2),
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ],
          if (view.batches.isNotEmpty || e.kind != 'unlimited') ...[
            const SizedBox(height: 10),
            _Batches(view: view),
          ],
        ],
      ),
    );
  }
}

String _rolloverText(Entitlement e) {
  if (e.rollover != 'supported') return label('rollover', e.rollover);
  final parts = <String>['支持滚存'];
  switch (e.rolloverTermKind) {
    case 'fixed_duration':
      if (e.rolloverMonths != null) parts.add('${e.rolloverMonths} 个月');
    case 'fixed_deadline':
      if (e.rolloverDeadline != null) {
        parts.add('至 ${formatFlexDate(e.rolloverDeadline)}');
      }
    case 'no_expiry':
      parts.add('不过期');
  }
  if (e.rolloverCap != null) parts.add('上限 ${formatNumber(e.rolloverCap)}');
  return parts.join('，');
}

/// 余额表达（`.ui/components.md`「余额表达」）：
/// 有余额和发放量 → 余额条 + 数字（超额变绿）；未知 → 虚线空条 + "未知"；
/// 不限量 → 无穷图标；有批次 → 按批次分段，即将失效的标红；过期观测 → "待更新"。
class BalanceMeter extends StatelessWidget {
  const BalanceMeter({super.key, required this.view});

  final BalanceView view;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final e = view.entitlement;
    final unit = e.unit == null ? '' : ' ${e.unit}';

    if (e.unlimited) {
      return Row(
        children: [
          Icon(FLucideIcons.infinity, size: 22, color: t.green),
          const SizedBox(width: 8),
          Text(
            '不限量',
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w600,
              color: t.ink,
            ),
          ),
        ],
      );
    }

    final value = view.latest?.value;
    final grant = e.grantAmount;
    final over = value != null && grant != null && value > grant;
    final stale = view.stale
        ? Tooltip(
            message: view.staleReason ?? '余额需要核对',
            child: const StatusBadge(
              label: '待更新',
              icon: FLucideIcons.clockAlert,
              tone: BadgeTone.warn,
            ),
          )
        : null;

    final number = Row(
      crossAxisAlignment: CrossAxisAlignment.baseline,
      textBaseline: TextBaseline.alphabetic,
      children: [
        Text(
          value == null ? '未知' : formatNumber(value),
          style: TextStyle(
            fontFamily: value == null ? null : TesseraTokens.numberFont,
            fontSize: value == null ? 16 : 24,
            fontWeight: FontWeight.w700,
            color: value == null ? t.ink3 : (over ? t.green : t.ink),
            fontFeatures: const [FontFeature.tabularFigures()],
          ),
        ),
        if (value != null)
          Text(
            grant == null ? unit : ' / ${formatNumber(grant)}$unit',
            style: TextStyle(fontSize: 13, color: t.ink2),
          ),
        if (over) ...[
          const SizedBox(width: 8),
          const StatusBadge(
            label: '超出发放量',
            icon: FLucideIcons.trendingUp,
            tone: BadgeTone.good,
          ),
        ],
        const Spacer(),
        ?stale,
      ],
    );

    final segments = _segments();
    final Widget bar;
    if (segments != null) {
      bar = _SegmentedBar(segments: segments);
    } else if (value == null) {
      bar = const _DashedBar();
    } else if (grant != null && grant > 0) {
      bar = _Bar(
        fraction: (value / grant).clamp(0, 1).toDouble(),
        color: over ? t.green : t.ink,
      );
    } else {
      bar = const SizedBox.shrink();
    }

    final latest = view.latest;
    final caption = latest == null
        ? '还没有余额记录'
        : [
            if (latest.observedAt != null)
              '${formatFlexDate(latest.observedAt)} 记录',
            label('value_kind', latest.valueKind),
            if ((latest.sourceNote ?? '').isNotEmpty) latest.sourceNote!,
          ].join('，');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        number,
        const SizedBox(height: 8),
        bar,
        const SizedBox(height: 6),
        Text(
          latest?.statement ?? caption,
          style: TextStyle(fontSize: 12, color: t.ink3, height: 1.4),
        ),
        if (latest?.statement != null)
          Text(
            caption,
            style: TextStyle(fontSize: 12, color: t.ink3, height: 1.4),
          ),
      ],
    );
  }

  /// 有剩余量的批次 → 分段；否则 null。
  List<_Segment>? _segments() {
    final known = [
      for (final b in view.batches)
        if ((b.remainingAmount ?? 0) > 0) b,
    ];
    if (known.isEmpty) return null;
    return [
      for (final b in known)
        _Segment(
          amount: b.remainingAmount!,
          expiry: batchExpiry(b.expiresAt),
          label: b.label,
          expiresAt: b.expiresAt,
        ),
    ];
  }
}

class _Segment {
  const _Segment({
    required this.amount,
    required this.expiry,
    this.label,
    this.expiresAt,
  });

  final double amount;
  final BatchExpiry expiry;
  bool get expiring => expiry == BatchExpiry.soon;
  final String? label;
  final String? expiresAt;
}

class _Bar extends StatelessWidget {
  const _Bar({required this.fraction, required this.color});

  final double fraction;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(99),
      child: SizedBox(
        height: 8,
        child: Stack(
          children: [
            Positioned.fill(child: ColoredBox(color: t.sunk)),
            TweenAnimationBuilder<double>(
              tween: Tween(end: fraction),
              duration: m.slow,
              curve: Motion.emphasized,
              builder: (context, f, _) => FractionallySizedBox(
                widthFactor: f,
                heightFactor: 1,
                alignment: Alignment.centerLeft,
                child: ColoredBox(color: color),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DashedBar extends StatelessWidget {
  const _DashedBar();

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return SizedBox(
      height: 8,
      child: CustomPaint(
        painter: _DashedPainter(t.ink3.withValues(alpha: 0.6)),
      ),
    );
  }
}

class _DashedPainter extends CustomPainter {
  _DashedPainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final r = RRect.fromRectAndRadius(
      (Offset.zero & size).deflate(0.5),
      Radius.circular(size.height / 2),
    );
    final path = Path()..addRRect(r);
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1;
    for (final metric in path.computeMetrics()) {
      var d = 0.0;
      while (d < metric.length) {
        canvas.drawPath(metric.extractPath(d, d + 4), paint);
        d += 7;
      }
    }
  }

  @override
  bool shouldRepaint(_DashedPainter old) => old.color != color;
}

class _SegmentedBar extends StatelessWidget {
  const _SegmentedBar({required this.segments});

  final List<_Segment> segments;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final total = segments.fold<double>(0, (a, s) => a + s.amount);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: 8,
          child: Row(
            children: [
              for (var i = 0; i < segments.length; i++) ...[
                if (i > 0) const SizedBox(width: 2),
                Expanded(
                  flex: (segments[i].amount / total * 1000).round().clamp(
                    1,
                    1000,
                  ),
                  child: Tooltip(
                    message: [
                      segments[i].label ?? '批次',
                      formatNumber(segments[i].amount),
                      if (segments[i].expiresAt != null)
                        '${formatFlexDate(segments[i].expiresAt)} 失效',
                    ].join('，'),
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        color: switch (segments[i].expiry) {
                          BatchExpiry.soon => t.red,
                          BatchExpiry.expired => t.ink3.withValues(alpha: 0.45),
                          _ => t.ink.withValues(alpha: 0.75 - 0.12 * (i % 3)),
                        },
                        borderRadius: BorderRadius.circular(99),
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        for (final s in segments.where((s) => s.expiry == BatchExpiry.expired))
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(
              children: [
                Icon(FLucideIcons.timerOff, size: 13, color: t.ink3),
                const SizedBox(width: 5),
                Expanded(
                  child: Text(
                    '${s.label ?? '批次'} ${formatNumber(s.amount)} 已于 ${formatFlexDate(s.expiresAt)} 失效',
                    style: TextStyle(fontSize: 12.5, color: t.ink3),
                  ),
                ),
              ],
            ),
          ),
        for (final s in segments.where((s) => s.expiring))
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(
              children: [
                Icon(FLucideIcons.timer, size: 13, color: t.red),
                const SizedBox(width: 5),
                Expanded(
                  child: Text(
                    '${s.label ?? '批次'} ${formatNumber(s.amount)} 将于 ${formatFlexDate(s.expiresAt)} 失效',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: t.red,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _Batches extends ConsumerWidget {
  const _Batches({required this.view});

  final BalanceView view;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final e = view.entitlement;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Icon(FLucideIcons.layers, size: 13, color: t.ink3),
            const SizedBox(width: 6),
            Text(
              view.batches.isEmpty ? '额度批次' : '额度批次 ${view.batches.length}',
              style: TextStyle(
                fontSize: 12.5,
                color: t.ink2,
                fontWeight: FontWeight.w500,
              ),
            ),
            if (view.batchCoverage != 'none' &&
                view.batchCoverage != 'complete') ...[
              const SizedBox(width: 8),
              StatusBadge(
                label: label('batch_coverage', view.batchCoverage),
                tone: view.batchCoverage == 'inconsistent'
                    ? BadgeTone.danger
                    : BadgeTone.muted,
              ),
            ],
            const Spacer(),
            AddButton(
              label: '批次',
              onPress: () => showBatchEditor(context, entitlementId: e.id),
            ),
          ],
        ),
        for (final b in view.batches)
          DetailRow(
            icon: switch (batchExpiry(b.expiresAt)) {
              BatchExpiry.soon => FLucideIcons.timer,
              BatchExpiry.expired => FLucideIcons.timerOff,
              _ => FLucideIcons.package,
            },
            iconColor: switch (batchExpiry(b.expiresAt)) {
              BatchExpiry.soon => t.red,
              BatchExpiry.expired => t.ink3,
              _ => null,
            },
            title: b.label ?? '未命名批次',
            subtitle: [
              '剩余 ${formatNumber(b.remainingAmount)}'
                  '${b.grantedAmount == null ? '' : ' / ${formatNumber(b.grantedAmount)}'}',
              if (b.grantedAt != null) '${formatFlexDate(b.grantedAt)} 发放',
              b.expiresAt == null
                  ? '失效日期未知'
                  : batchExpiry(b.expiresAt) == BatchExpiry.expired
                  ? '已于 ${formatFlexDate(b.expiresAt)} 失效'
                  : '${formatFlexDate(b.expiresAt)} 失效',
            ].join('，'),
            onTap: () =>
                showBatchEditor(context, entitlementId: e.id, existing: b),
            trailing: [
              IconAction(
                icon: FLucideIcons.trash2,
                tooltip: '删除批次',
                destructive: true,
                onPress: () => confirmDeleteChild(
                  context,
                  ref,
                  type: RecordType.creditBatches,
                  record: b,
                  what: '批次',
                ),
              ),
            ],
          ),
      ],
    );
  }
}

/// 批次失效的远近：只有 [expiringWindowDays] 天内即将失效的才标红；已过失效日的单独表达。
enum BatchExpiry { unknown, expired, soon, later }

const expiringWindowDays = 30;

BatchExpiry batchExpiry(String? expiresAt) {
  final days = daysFromToday(expiresAt);
  if (days == null) return BatchExpiry.unknown;
  if (days < 0) return BatchExpiry.expired;
  if (days <= expiringWindowDays) return BatchExpiry.soon;
  return BatchExpiry.later;
}
