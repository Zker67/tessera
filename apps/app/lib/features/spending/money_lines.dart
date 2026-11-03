import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../theme/fonts.dart';
import '../../theme/tokens.dart';
import '../../util/format.dart';
import 'spending_data.dart';

/// 按币种分行的金额：每个币种一行，不相加；换算合计只作为附注。
class CurrencyLines extends StatelessWidget {
  const CurrencyLines({
    super.key,
    required this.totals,
    this.converted,
    required this.emptyText,
    this.size = 28,
  });

  final List<CurrencyTotal> totals;
  final Converted? converted;

  /// 没有任何金额时的说明（不显示 0）。
  final String emptyText;
  final double size;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    if (totals.isEmpty) {
      return Text(emptyText, style: TextStyle(fontSize: 14, color: t.ink3));
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final total in totals)
          Padding(
            padding: const EdgeInsets.only(bottom: 2),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                Text(
                  total.unknownCurrency
                      ? trimDecimal(total.amount)
                      : formatMoney(total.amount, total.currency) ?? '未知',
                  style: TextStyle(
                    fontFamily: AppFonts.number,
                    fontSize: size,
                    fontWeight: FontWeight.w600,
                    height: 1.15,
                    color: t.ink,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
                const SizedBox(width: 6),
                Text(
                  currencyName(total.currency),
                  style: TextStyle(fontSize: 12.5, color: t.ink3),
                ),
              ],
            ),
          ),
        ConvertedNote(totals: totals, converted: converted),
      ],
    );
  }
}

/// 换算附注：只在有多个币种、或币种与展示币种不同时显示。缺汇率时写明只是部分。
class ConvertedNote extends StatelessWidget {
  const ConvertedNote({super.key, required this.totals, this.converted});

  final List<CurrencyTotal> totals;
  final Converted? converted;

  @override
  Widget build(BuildContext context) {
    final c = converted;
    if (c == null) return const SizedBox.shrink();
    if (totals.length == 1 && totals.first.currency == c.currency) {
      return const SizedBox.shrink();
    }
    final t = TesseraTokens.of(context);
    final rateDate = c.latestRateDate;
    final String text;
    if (c.amount != null) {
      text = rateDate == null
          ? '≈ ${formatMoney(c.amount, c.currency)} 换算'
          : '≈ ${formatMoney(c.amount, c.currency)} 换算，汇率 $rateDate';
    } else if (c.partialAmount != null || c.missingRates.isNotEmpty) {
      final missing = c.missingRates.map(currencyName).join('、');
      // 一个币种都没换算成功（没用到任何汇率，也没有本来就是展示币种的金额）时，
      // partial_amount 只是 0，不能显示成"≈ ¥0.00"
      final hasPart =
          c.partialAmount != null &&
          (c.ratesUsed.isNotEmpty ||
              totals.any((t) => t.currency == c.currency));
      text = hasPart
          ? '部分换算 ≈ ${formatMoney(c.partialAmount, c.currency)}，缺 $missing 汇率'
          : '缺 $missing 汇率，无法换算';
    } else {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: FTooltip(
        tipBuilder: (_, _) => ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 260),
          child: Text(c.note ?? '换算仅用于展示'),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(FLucideIcons.arrowLeftRight, size: 13, color: t.ink3),
            const SizedBox(width: 5),
            Flexible(
              child: Text(
                text,
                style: TextStyle(fontSize: 12.5, color: t.ink3),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
