import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/fonts.dart';
import '../../theme/tokens.dart';
import '../../util/format.dart';
import '../../widgets/async_view.dart';
import '../../widgets/category_seal.dart';
import '../../widgets/section.dart';
import '../upcoming/open_subscription.dart';
import 'money_lines.dart';
import 'spend_mosaic.dart';
import 'spending_data.dart';
import 'trend_chart.dart';
import '../../widgets/ink_tap.dart';

/// 花费：实付与预计分开；月均拼图（按币种）；近 6 个月趋势；今年合计。
class SpendingPage extends ConsumerWidget {
  const SpendingPage({super.key, this.today});

  /// 测试用的"今天"。
  final DateTime? today;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final day = today ?? todayDate();
    final monthQ = monthQuery(day);
    final async = ref.watch(spendingProvider(monthQ));
    final trend = ref.watch(spendingProvider(trendQuery(day))).value;
    final year = ref.watch(spendingProvider(yearQuery(day))).value;
    final subs = ref
        .watch(allSubscriptionsProvider(const SubscriptionQuery()))
        .value;
    final desktop = isDesktopLayout(context);

    Future<void> refresh() async {
      ref.refreshTessera();
      await ref.read(spendingProvider(monthQ).future);
    }

    return PageFrame(
      child: AsyncView<SpendingSummary>(
        value: async,
        onRetry: () => ref.invalidate(spendingProvider(monthQ)),
        skeleton: () => SpendingBody(
          month: skeletonSpending(),
          trend: skeletonSpending(),
          year: skeletonSpending(),
          subs: const {},
          months: recentMonths(day),
          desktop: desktop,
          onOpen: (_) {},
        ),
        data: (month) => RefreshIndicator(
          onRefresh: refresh,
          child: SpendingBody(
            month: month,
            trend: trend,
            year: year,
            subs: {for (final s in subs ?? <SubscriptionView>[]) s.id: s},
            months: recentMonths(day),
            desktop: desktop,
            onOpen: (id) => openSubscription(context, id),
          ),
        ),
      ),
    );
  }
}

/// 本机"今天"（只有日期）。
DateTime todayDate() => today();

/// 花费页内容。数据都已就绪（趋势、今年可以为 null，表示还在加载）。
class SpendingBody extends StatelessWidget {
  const SpendingBody({
    super.key,
    required this.month,
    required this.trend,
    required this.year,
    required this.subs,
    required this.months,
    required this.desktop,
    required this.onOpen,
  });

  final SpendingSummary month;
  final SpendingSummary? trend;
  final SpendingSummary? year;
  final Map<String, SubscriptionView> subs;
  final List<String> months;
  final bool desktop;
  final void Function(String subscriptionId) onOpen;

  @override
  Widget build(BuildContext context) {
    final groups = buildMosaic(month, subs);
    final summary = <Widget>[
      _SummaryPanel(
        icon: FLucideIcons.receipt,
        title: '本月实付',
        totals: month.actualTotals,
        converted: month.actualConverted,
        empty: '本月没有记录付款',
        footnote: month.pendingPayments.isEmpty
            ? null
            : '${month.pendingPayments.length} 笔待核对付款未计入',
      ),
      _SummaryPanel(
        icon: FLucideIcons.calendarClock,
        title: '未来 30 天预计',
        totals: month.forecastTotals,
        converted: month.forecastConverted,
        empty: '30 天内没有预计扣费',
        footnote: month.forecastPending.isEmpty
            ? null
            : '${month.forecastPending.length} 项日期或价格未知',
      ),
      if (desktop)
        _SummaryPanel(
          icon: FLucideIcons.sigma,
          title: '今年实付',
          totals: year?.actualTotals ?? const [],
          converted: year?.actualConverted,
          empty: year == null ? '…' : '今年没有记录付款',
        ),
    ];

    final mosaic = Section(
      title: '月均拼图',
      icon: FLucideIcons.layoutGrid,
      child: _MosaicBlock(
        groups: groups,
        month: month,
        desktop: desktop,
        onOpen: onOpen,
      ),
    );

    final trendSection = Section(
      title: '近 ${months.length} 个月',
      icon: FLucideIcons.chartColumn,
      child: Panel(
        child: trend == null
            ? const SizedBox(height: 120)
            : TrendCharts(
                byMonth: trend!.actualByMonth,
                months: months,
                horizontal: desktop,
              ),
      ),
    );

    if (desktop) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(24, 20, 24, 32),
        children: [
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (var i = 0; i < summary.length; i++) ...[
                  if (i > 0) const SizedBox(width: 14),
                  Expanded(child: summary[i]),
                ],
              ],
            ),
          ),
          const SizedBox(height: 22),
          mosaic,
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: trendSection),
              const SizedBox(width: 20),
              SizedBox(
                width: 360,
                child: Section(
                  title: '30 天内预计扣费',
                  icon: FLucideIcons.calendarRange,
                  child: Panel(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: _ForecastList(
                      items: month.forecastItems,
                      subs: subs,
                      onOpen: onOpen,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 96),
      children: [
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(child: summary[0]),
              const SizedBox(width: 10),
              Expanded(child: summary[1]),
            ],
          ),
        ),
        const SizedBox(height: 20),
        mosaic,
        trendSection,
        Section(
          title: '今年实付',
          icon: FLucideIcons.sigma,
          child: Panel(
            child: year == null
                ? const SizedBox(height: 36)
                : CurrencyLines(
                    totals: year!.actualTotals,
                    converted: year!.actualConverted,
                    emptyText: '今年没有记录付款',
                    size: 24,
                  ),
          ),
        ),
      ],
    );
  }
}

class _SummaryPanel extends StatelessWidget {
  const _SummaryPanel({
    required this.icon,
    required this.title,
    required this.totals,
    required this.converted,
    required this.empty,
    this.footnote,
  });

  final IconData icon;
  final String title;
  final List<CurrencyTotal> totals;
  final Converted? converted;
  final String empty;
  final String? footnote;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final desktop = isDesktopLayout(context);
    return Panel(
      padding: EdgeInsets.all(desktop ? 16 : 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Icon(icon, size: 15, color: t.ink2),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  title,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: t.ink2,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: CurrencyLines(
              totals: totals,
              converted: converted,
              emptyText: empty,
              size: desktop ? 28 : 22,
            ),
          ),
          if (footnote != null) ...[
            const SizedBox(height: 6),
            Row(
              children: [
                Icon(FLucideIcons.circleDashed, size: 12, color: t.ink3),
                const SizedBox(width: 5),
                Flexible(
                  child: Text(
                    footnote!,
                    style: TextStyle(fontSize: 12, color: t.ink3),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _MosaicBlock extends StatelessWidget {
  const _MosaicBlock({
    required this.groups,
    required this.month,
    required this.desktop,
    required this.onOpen,
  });

  final MosaicGroups groups;
  final SpendingSummary month;
  final bool desktop;
  final void Function(String) onOpen;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    if (groups.isEmpty) {
      return Panel(
        child: Row(
          children: [
            Icon(FLucideIcons.layoutGrid, size: 16, color: t.ink3),
            const SizedBox(width: 8),
            Text('还没有可折算月均的订阅', style: TextStyle(color: t.ink3)),
          ],
        ),
      );
    }
    final monthlyTotal = {
      for (final x in month.monthlyTotals) x.currency: x.amount,
    };
    final blocks = [
      for (final e in groups.byCurrency.entries)
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  Text(
                    currencyName(e.key),
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: t.ink2,
                    ),
                  ),
                  const Spacer(),
                  if (monthlyTotal[e.key] != null)
                    Text(
                      '${e.key == unknownCurrencyKey ? trimDecimal(monthlyTotal[e.key]!) : formatMoney(monthlyTotal[e.key], e.key)} /月',
                      style: TextStyle(
                        fontFamily: AppFonts.number,
                        fontSize: 18,
                        fontWeight: FontWeight.w600,
                        color: t.ink,
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                ],
              ),
            ),
            SpendMosaic(
              currency: e.key,
              entries: e.value,
              height: desktop ? 300 : 200,
              onOpen: onOpen,
            ),
          ],
        ),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (desktop && blocks.length > 1)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var i = 0; i < blocks.length; i++) ...[
                if (i > 0) const SizedBox(width: 18),
                Expanded(child: blocks[i]),
              ],
            ],
          )
        else
          for (var i = 0; i < blocks.length; i++) ...[
            if (i > 0) const SizedBox(height: 16),
            blocks[i],
          ],
        const SizedBox(height: 12),
        _Legend(groups: groups),
        ConvertedNote(
          totals: month.monthlyTotals,
          converted: month.monthlyConverted,
        ),
        if (groups.unknown.isNotEmpty)
          _ItemRow(
            icon: FLucideIcons.circleHelp,
            label: '无法折算 ${groups.unknown.length} 个',
            items: groups.unknown,
            onOpen: onOpen,
          ),
        if (groups.viaParent.isNotEmpty)
          _ItemRow(
            icon: FLucideIcons.layers,
            label: '由权益包承担 ${groups.viaParent.length} 个',
            items: groups.viaParent,
            onOpen: onOpen,
          ),
        if (groups.free.isNotEmpty)
          _ItemRow(
            icon: FLucideIcons.gift,
            label: '免费 ${groups.free.length} 个',
            items: groups.free,
            onOpen: onOpen,
          ),
      ],
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend({required this.groups});

  final MosaicGroups groups;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final style = TextStyle(fontSize: 12.5, color: t.ink2);
    return Wrap(
      spacing: 14,
      runSpacing: 8,
      children: [
        for (final c in groups.categories)
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              CategorySeal(category: c, size: 12),
              const SizedBox(width: 6),
              Text(c ?? '未分类', style: style),
            ],
          ),
        if (groups.anyLegacy)
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const HatchSeal(size: 12),
              const SizedBox(width: 6),
              Text('原台账估算', style: style),
            ],
          ),
      ],
    );
  }
}

/// "无法折算""由权益包承担"这类单列的一行。
class _ItemRow extends ConsumerWidget {
  const _ItemRow({
    required this.icon,
    required this.label,
    required this.items,
    required this.onOpen,
  });

  final IconData icon;
  final String label;
  final List<MonthlyItem> items;
  final void Function(String) onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final subs = ref
        .watch(allSubscriptionsProvider(const SubscriptionQuery()))
        .value;
    final byId = {for (final s in subs ?? <SubscriptionView>[]) s.id: s};
    final touch = !isDesktopLayout(context);
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        runSpacing: 8,
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 14, color: t.ink2),
              const SizedBox(width: 6),
              Text(label, style: TextStyle(fontSize: 13, color: t.ink2)),
            ],
          ),
          for (final item in items)
            _SealChip(
              title: item.title.isNotEmpty
                  ? item.title
                  : (byId[item.subscriptionId]?.title ?? ''),
              category: byId[item.subscriptionId]?.categoryName,
              minHeight: touch ? 44 : 32,
              onTap: () => onOpen(item.subscriptionId),
            ),
        ],
      ),
    );
  }
}

class _SealChip extends StatelessWidget {
  const _SealChip({
    required this.title,
    required this.category,
    required this.minHeight,
    required this.onTap,
  });

  final String title;
  final String? category;
  final double minHeight;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Material(
      color: t.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(TesseraTokens.controlRadius),
        side: BorderSide(color: t.line),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(TesseraTokens.controlRadius),
        onTap: onTap,
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: minHeight),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                CategorySeal(category: category, size: 14),
                const SizedBox(width: 8),
                Text(title, style: TextStyle(fontSize: 13, color: t.ink)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ForecastList extends StatelessWidget {
  const _ForecastList({
    required this.items,
    required this.subs,
    required this.onOpen,
  });

  final List<ForecastItem> items;
  final Map<String, SubscriptionView> subs;
  final void Function(String) onOpen;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    if (items.isEmpty) {
      return Padding(
        padding: const EdgeInsets.all(14),
        child: Text('30 天内没有预计扣费', style: TextStyle(color: t.ink3)),
      );
    }
    final sorted = [...items]
      ..sort((a, b) => a.nextChargeAt.compareTo(b.nextChargeAt));
    return Column(
      children: [
        for (final f in sorted)
          InkTap(
            onTap: () => onOpen(f.subscriptionId),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
              child: Row(
                children: [
                  SizedBox(
                    width: 46,
                    child: Text(
                      () {
                        final d = parseFlexDate(f.nextChargeAt);
                        return d == null ? '?' : monthDay(d);
                      }(),
                      style: TextStyle(
                        fontFamily: AppFonts.number,
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                        color: t.ink2,
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                  ),
                  CategorySeal(
                    category: subs[f.subscriptionId]?.categoryName,
                    size: 12,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      f.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 13.5, color: t.ink),
                    ),
                  ),
                  Text(
                    formatMoney(f.amount, f.currency) ?? '未知',
                    style: TextStyle(
                      fontFamily: AppFonts.number,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: t.ink,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// 骨架屏用的假数据：结构与真实返回一致。
SpendingSummary skeletonSpending() => SpendingSummary.fromJson({
  'range': {'from': null, 'to': null, 'time_zone': 'Asia/Shanghai'},
  'actual': {
    'totals': [
      {'currency': 'USD', 'amount': '46.00'},
      {'currency': 'CNY', 'amount': '118.00'},
    ],
    'by_month': [
      for (final m in ['01', '02', '03', '04', '05', '06'])
        {
          'month': '2026-$m',
          'totals': [
            {'currency': 'USD', 'amount': '60.00'},
          ],
        },
    ],
  },
  'monthly_equivalent': {
    'totals': [
      {'currency': 'USD', 'amount': '80.00'},
    ],
    'items': [
      for (var i = 0; i < 5; i++)
        {
          'subscription_id': 'sk_$i',
          'title': '订阅名称',
          'amount': '${30 - i * 5}.00',
          'currency': 'USD',
          'basis': 'current_price',
        },
    ],
    'unknown': <Object>[],
  },
  'forecast': {
    'horizon_days': 30,
    'totals': [
      {'currency': 'USD', 'amount': '30.00'},
    ],
    'items': <Object>[],
    'pending': <Object>[],
  },
});
