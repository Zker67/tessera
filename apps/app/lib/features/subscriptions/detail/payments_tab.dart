import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../l10n/labels.dart';
import '../../../theme/tokens.dart';
import '../../../util/format.dart';
import '../../../widgets/badges.dart';
import '../../../widgets/section.dart';
import 'child_editors.dart';
import 'detail_parts.dart';

/// 付款记录：类型、金额 + 币种、覆盖期、确认方式。不跨币种求和。
class PaymentsTab extends ConsumerWidget {
  const PaymentsTab({super.key, required this.detail});

  final SubscriptionDetail detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final s = detail.subscription;
    final payments = [...detail.payments]
      ..sort((a, b) => (b.paidAt ?? '').compareTo(a.paidAt ?? ''));

    void add(String kind) => showPaymentEditor(
      context,
      subscriptionId: s.id,
      payments: detail.payments,
      kind: kind,
      defaultCurrency: s.currentPriceCurrency,
      defaultAmount: kind == 'payment' ? s.currentPriceAmount : null,
    );

    return Section(
      title: '付款记录',
      icon: FLucideIcons.receipt,
      trailing: payments.isEmpty
          ? null
          : Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                AddButton(label: '付款', onPress: () => add('payment')),
                AddButton(label: '退款', onPress: () => add('refund')),
              ],
            ),
      child: payments.isEmpty
          ? InlineEmpty(
              icon: FLucideIcons.receipt,
              message: '还没有付款记录',
              actionLabel: '记录付款',
              onAction: () => add('payment'),
            )
          : Panel(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
              child: RowGroup(
                children: [
                  for (final p in payments)
                    DetailRow(
                      icon: switch (p.kind) {
                        'refund' => FLucideIcons.undo2,
                        'adjustment' => FLucideIcons.slidersHorizontal,
                        _ => FLucideIcons.receipt,
                      },
                      iconColor: p.kind == 'refund' ? t.green : null,
                      title: '',
                      titleWidget: Row(
                        children: [
                          Text(
                            '${p.kind == 'refund' ? '−' : ''}'
                            '${formatMoney(p.amount, p.currency) ?? p.amount}',
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                              color: p.kind == 'refund' ? t.green : t.ink,
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            label('payment_kind', p.kind),
                            style: TextStyle(fontSize: 12.5, color: t.ink3),
                          ),
                        ],
                      ),
                      subtitle: [
                        p.paidAt == null ? '付款日期未知' : formatFlexDate(p.paidAt),
                        if (p.coverageStart != null || p.coverageEnd != null)
                          '覆盖 ${formatFlexDate(p.coverageStart)} ~ ${formatFlexDate(p.coverageEnd)}',
                        if ((p.notes ?? '').isNotEmpty) p.notes!,
                      ].join('，'),
                      extra: StatusBadge(
                        label: label('payment_confirmation', p.confirmation),
                        icon: p.confirmation == 'pending'
                            ? FLucideIcons.circleDashed
                            : FLucideIcons.circleCheck,
                        tone: p.confirmation == 'pending'
                            ? BadgeTone.warn
                            : BadgeTone.neutral,
                      ),
                      onTap: () => showPaymentEditor(
                        context,
                        subscriptionId: s.id,
                        payments: detail.payments,
                        existing: p,
                      ),
                      trailing: [
                        IconAction(
                          icon: FLucideIcons.trash2,
                          tooltip: '删除',
                          destructive: true,
                          onPress: () => confirmDeleteChild(
                            context,
                            ref,
                            type: RecordType.payments,
                            record: p,
                            what: '付款记录',
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ),
    );
  }
}
