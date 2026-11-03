import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../theme/fonts.dart';
import '../../theme/motion.dart';
import '../../theme/tokens.dart';
import '../../util/format.dart';
import 'spending_data.dart';

/// 近几个月的实付：每个币种一张小柱状图，各自的刻度，不把不同币种画在同一根轴上。
class TrendCharts extends StatelessWidget {
  const TrendCharts({
    super.key,
    required this.byMonth,
    required this.months,
    this.horizontal = false,
  });

  final List<MonthTotals> byMonth;

  /// `YYYY-MM`，从早到晚。
  final List<String> months;

  /// 桌面上多个币种并排。
  final bool horizontal;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final currencies = trendCurrencies(byMonth);
    if (currencies.isEmpty) {
      return Text(
        '近 ${months.length} 个月没有记录付款',
        style: TextStyle(fontSize: 14, color: t.ink3),
      );
    }
    final charts = [
      for (final c in currencies)
        CurrencyTrend(
          currency: c,
          months: months,
          amounts: {for (final m in months) m: monthAmounts(byMonth, m)[c]},
        ),
    ];
    if (horizontal) {
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var i = 0; i < charts.length; i++) ...[
            if (i > 0) const SizedBox(width: 20),
            Expanded(child: charts[i]),
          ],
        ],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var i = 0; i < charts.length; i++) ...[
          if (i > 0) const SizedBox(height: 18),
          charts[i],
        ],
      ],
    );
  }
}

/// 一个币种的按月柱状图。本月一列用墨色，其余用弱化色；没有付款的月份只画基线。
class CurrencyTrend extends StatelessWidget {
  const CurrencyTrend({
    super.key,
    required this.currency,
    required this.months,
    required this.amounts,
    this.barArea = 96,
  });

  final String currency;
  final List<String> months;

  /// 月份 → 金额字符串；没有付款为 null。
  final Map<String, String?> amounts;
  final double barArea;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    var max = 0.0;
    for (final a in amounts.values) {
      final v = decimalForLayout(a);
      if (v > max) max = v;
    }
    String money(String a) => currency == unknownCurrencyKey
        ? trimDecimal(a)
        : (formatMoney(a, currency) ?? '未知');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Row(
          children: [
            Icon(FLucideIcons.chartColumn, size: 14, color: t.ink3),
            const SizedBox(width: 6),
            Text(
              currencyName(currency),
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: t.ink2,
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            for (var i = 0; i < months.length; i++)
              Expanded(
                child: _Bar(
                  label: monthLabel(months[i]),
                  amount: amounts[months[i]],
                  text: amounts[months[i]] == null
                      ? null
                      : money(amounts[months[i]]!),
                  fraction: max <= 0
                      ? 0
                      : decimalForLayout(amounts[months[i]]) / max,
                  current: i == months.length - 1,
                  area: barArea,
                  duration: m.base,
                ),
              ),
          ],
        ),
      ],
    );
  }
}

class _Bar extends StatelessWidget {
  const _Bar({
    required this.label,
    required this.amount,
    required this.text,
    required this.fraction,
    required this.current,
    required this.area,
    required this.duration,
  });

  final String label;
  final String? amount;
  final String? text;
  final double fraction;
  final bool current;
  final double area;
  final Duration duration;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final has = amount != null && fraction > 0;
    final bar = Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
          height: area + 18,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              if (has)
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    text!,
                    style: TextStyle(
                      fontFamily: AppFonts.number,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: current ? t.ink : t.ink3,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
              const SizedBox(height: 3),
              AnimatedContainer(
                duration: duration,
                curve: Motion.standard,
                height: has ? (area * fraction).clamp(3, area) : 2,
                margin: const EdgeInsets.symmetric(horizontal: 6),
                decoration: BoxDecoration(
                  color: !has
                      ? t.line
                      : current
                      ? t.ink
                      : t.ink3.withValues(alpha: 0.55),
                  borderRadius: BorderRadius.vertical(
                    top: Radius.circular(has ? 3 : 1),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 6),
        Text(
          label,
          style: TextStyle(
            fontSize: 12,
            color: current ? t.ink : t.ink3,
            fontWeight: current ? FontWeight.w600 : FontWeight.w400,
          ),
        ),
      ],
    );
    return Semantics(
      label: '$label ${text ?? '没有付款'}',
      child: ExcludeSemantics(child: bar),
    );
  }
}
