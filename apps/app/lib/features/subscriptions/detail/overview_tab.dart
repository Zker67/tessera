import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../l10n/labels.dart';
import '../../../theme/tokens.dart';
import '../../../util/format.dart';
import '../../../widgets/badges.dart';
import '../../../widgets/section.dart';
import 'detail_parts.dart';
import '../../../widgets/ink_tap.dart';

/// 概况：待核对、日期、计费、来源（含 Pass 父子）、原台账、备注。
class OverviewTab extends StatelessWidget {
  const OverviewTab({
    super.key,
    required this.detail,
    required this.onOpenSubscription,
  });

  final SubscriptionDetail detail;

  /// 打开另一个订阅（父订阅 / 子订阅）。
  final ValueChanged<String> onOpenSubscription;

  @override
  Widget build(BuildContext context) {
    final s = detail.subscription;
    final t = TesseraTokens.of(context);

    String? date(String field) {
      final v = s.str(field);
      if (v == null || v.isEmpty) return null;
      final info = s.dates[field];
      final zone = info?.timeZoneAssumed;
      final shown = formatFlexDate(v);
      return zone == null || info?.precision == 'date'
          ? shown
          : '$shown（按 $zone）';
    }

    String? text(String f) {
      final v = s.raw[f];
      if (v == null) return null;
      final out = v.toString();
      return out.isEmpty ? null : out;
    }

    final legacy = [
      for (final f in const [
        'legacy_monthly_fee',
        'legacy_actual_fee',
        'legacy_currency',
        'legacy_status',
        'legacy_rollover_months',
        'legacy_url',
      ])
        if (text(f) != null) f,
    ];

    final monthly = s.monthly;
    final monthlyText = monthly.amount == null
        ? '无法折算'
        : moneyOrUnknown(monthly.amount, monthly.currency);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (s.attention.isNotEmpty)
          Section(
            title: '需核对',
            icon: FLucideIcons.circleAlert,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(
                color: t.red.withValues(alpha: 0.07),
                borderRadius: BorderRadius.circular(TesseraTokens.radius),
                border: Border.all(color: t.red.withValues(alpha: 0.25)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final a in s.attention)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 5),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Icon(
                              FLucideIcons.triangleAlert,
                              size: 14,
                              color: t.red,
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              a.message,
                              style: TextStyle(
                                fontSize: 13.5,
                                color: t.ink,
                                height: 1.4,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
        Section(
          title: '日期',
          icon: FLucideIcons.calendar,
          child: Panel(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            child: Column(
              children: [
                PropertyRow(
                  icon: FLucideIcons.calendarCheck,
                  label: '开始',
                  value: date('start_at'),
                ),
                PropertyRow(
                  icon: FLucideIcons.calendarX,
                  label: '结束',
                  value:
                      date('end_at') ??
                      (s.validityKind == 'perpetual' ? '明确长期有效' : null),
                ),
                PropertyRow(
                  icon: FLucideIcons.calendarClock,
                  label: '下次扣费',
                  value: date('next_charge_at'),
                ),
                if (s.claimDeadline != null)
                  PropertyRow(
                    icon: FLucideIcons.hourglass,
                    label: '领取截止',
                    value: date('claim_deadline'),
                  ),
                if (s.activationDeadline != null)
                  PropertyRow(
                    icon: FLucideIcons.hourglass,
                    label: '激活截止',
                    value: date('activation_deadline'),
                  ),
                if (s.activatedAt != null)
                  PropertyRow(
                    icon: FLucideIcons.badgeCheck,
                    label: '已激活',
                    value: date('activated_at'),
                  ),
                if (s.cancelDeadline != null)
                  PropertyRow(
                    icon: FLucideIcons.ban,
                    label: '取消截止',
                    value: date('cancel_deadline'),
                  ),
                if (s.autoRenewCheckedAt != null)
                  PropertyRow(
                    icon: FLucideIcons.repeat,
                    label: '续费核对',
                    value: date('auto_renew_checked_at'),
                  ),
              ],
            ),
          ),
        ),
        Section(
          title: '计费',
          icon: FLucideIcons.banknote,
          child: Panel(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            child: Column(
              children: [
                PropertyRow(
                  icon: FLucideIcons.banknote,
                  label: '当前价格',
                  value: formatMoney(
                    s.currentPriceAmount,
                    s.currentPriceCurrency,
                  ),
                ),
                if (s.renewalPriceAmount != null)
                  PropertyRow(
                    icon: FLucideIcons.repeat,
                    label: '预计续费',
                    value: formatMoney(
                      s.renewalPriceAmount,
                      s.renewalPriceCurrency,
                    ),
                  ),
                if (s.listPriceAmount != null)
                  PropertyRow(
                    icon: FLucideIcons.tag,
                    label: '参考标价',
                    value: formatMoney(s.listPriceAmount, s.listPriceCurrency),
                  ),
                PropertyRow(
                  icon: FLucideIcons.repeat,
                  label: '周期',
                  value:
                      s.billingCycle == 'custom' && s.billingCycleMonths != null
                      ? '每 ${s.billingCycleMonths} 个月'
                      : (s.billingCycle == 'unknown'
                            ? null
                            : label('billing_cycle', s.billingCycle)),
                ),
                if (s.cycleAnchor != null)
                  PropertyRow(
                    icon: FLucideIcons.calendarRange,
                    label: '对齐',
                    value: label('cycle_anchor', s.cycleAnchor),
                  ),
                PropertyRow(
                  icon: FLucideIcons.sigma,
                  label: '月均',
                  muted: monthly.amount == null,
                  valueWidget: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        monthlyText,
                        style: TextStyle(
                          fontSize: 14,
                          color: monthly.amount == null ? t.ink3 : t.ink,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                      const SizedBox(height: 2),
                      Tooltip(
                        message: monthly.explanation ?? '',
                        child: Text(
                          label('monthly_basis', monthly.basis),
                          style: TextStyle(fontSize: 12, color: t.ink3),
                        ),
                      ),
                    ],
                  ),
                ),
                if (detail.cyclePreview != null &&
                    detail.cyclePreview!.dates.isNotEmpty)
                  PropertyRow(
                    icon: FLucideIcons.calendarDays,
                    label: '后续扣费',
                    valueWidget: Tooltip(
                      message: detail.cyclePreview!.note ?? '',
                      child: Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          for (final d in detail.cyclePreview!.dates.take(4))
                            StatusBadge(label: formatFlexDate(d)),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        Section(
          title: '来源',
          icon: FLucideIcons.package,
          child: Panel(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                PropertyRow(
                  icon: FLucideIcons.package,
                  label: '获得方式',
                  value: s.sourceType == 'unknown'
                      ? null
                      : label('source_type', s.sourceType),
                ),
                if (s.sourceName != null)
                  PropertyRow(
                    icon: FLucideIcons.tag,
                    label: '来源名称',
                    value: s.sourceName,
                  ),
                PropertyRow(
                  icon: FLucideIcons.userRound,
                  label: '账号',
                  value: s.account == null
                      ? '未指定'
                      : s.account!.workspaceName == null
                      ? s.account!.alias
                      : '${s.account!.alias}（${s.account!.workspaceName}）',
                  muted: s.account == null,
                ),
                if (s.parent != null) ...[
                  PropertyRow(
                    icon: FLucideIcons.layers,
                    label: '所属 Pass',
                    valueWidget: _LinkText(
                      text: s.parent!.title,
                      onTap: () => onOpenSubscription(s.parent!.id),
                    ),
                  ),
                  PropertyRow(
                    icon: FLucideIcons.link2,
                    label: '有效性',
                    value: label('parent_dependency', s.parentDependency),
                  ),
                ],
              ],
            ),
          ),
        ),
        if (detail.children.isNotEmpty)
          Section(
            title: '包含的订阅',
            icon: FLucideIcons.squareStack,
            child: Panel(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
              child: RowGroup(
                children: [
                  for (final c in detail.children)
                    DetailRow(
                      icon: FLucideIcons.ticket,
                      title: c.title,
                      subtitle: [
                        label('parent_dependency', c.parentDependency),
                        if (c.monthly.amount != null)
                          '月均 ${moneyOrUnknown(c.monthly.amount, c.monthly.currency)}',
                        if (c.endAt != null) '结束 ${formatFlexDate(c.endAt)}',
                      ].join('，'),
                      extra: AvailabilityBadge(c.availability),
                      trailing: [
                        Icon(
                          FLucideIcons.chevronRight,
                          size: 16,
                          color: t.ink3,
                        ),
                      ],
                      onTap: () => onOpenSubscription(c.id),
                    ),
                ],
              ),
            ),
          ),
        if (legacy.isNotEmpty)
          Section(
            title: '原台账',
            icon: FLucideIcons.scrollText,
            child: Panel(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              child: Column(
                children: [
                  for (final f in legacy)
                    PropertyRow(
                      icon: FLucideIcons.scrollText,
                      label: fieldLabel(f).replaceFirst('原台账：', ''),
                      value: text(f),
                    ),
                  if (text('status_basis') != null)
                    PropertyRow(
                      icon: FLucideIcons.info,
                      label: '状态依据',
                      value: text('status_basis'),
                    ),
                ],
              ),
            ),
          ),
        if ((s.notes ?? '').isNotEmpty)
          Section(
            title: '备注',
            icon: FLucideIcons.stickyNote,
            child: Panel(
              child: SelectableText(
                s.notes!,
                style: TextStyle(fontSize: 14, color: t.ink, height: 1.55),
              ),
            ),
          ),
      ],
    );
  }
}

class _LinkText extends StatelessWidget {
  const _LinkText({required this.text, required this.onTap});

  final String text;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return InkTap(
      onTap: onTap,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: Text(
              text,
              style: TextStyle(
                fontSize: 14,
                color: t.ink,
                fontWeight: FontWeight.w600,
                decoration: TextDecoration.underline,
                decorationColor: t.ink3,
              ),
            ),
          ),
          const SizedBox(width: 4),
          Icon(FLucideIcons.arrowUpRight, size: 14, color: t.ink2),
        ],
      ),
    );
  }
}

/// 用 go_router 打开另一个订阅的默认实现（手机推入；桌面由三栏处理）。
void pushSubscription(BuildContext context, String id) =>
    context.push('/subscriptions/$id');
