// 花费页与近期页共用的查询和分组。只做展示前的整理，不做金额计算：
// 合计、换算都来自服务端；拼图面积只用于绘制比例。

import '../../api/client.dart';
import '../../util/format.dart';

DateTime firstOfMonth(DateTime d) => DateTime(d.year, d.month);

/// 本月（1 日到今天）的实付，附带未来 30 天预计。近期页和花费页共用，命中同一个缓存。
SpendingQuery monthQuery(DateTime today) => SpendingQuery(
  from: isoDate(firstOfMonth(today)),
  to: isoDate(today),
  forecastDays: 30,
);

/// 近 [months] 个月（含本月）的按月实付。
SpendingQuery trendQuery(DateTime today, {int months = 6}) => SpendingQuery(
  from: isoDate(DateTime(today.year, today.month - (months - 1))),
  to: isoDate(today),
  forecastDays: 30,
);

/// 今年（1 月 1 日到今天）的实付合计。
SpendingQuery yearQuery(DateTime today) => SpendingQuery(
  from: isoDate(DateTime(today.year)),
  to: isoDate(today),
  forecastDays: 30,
);

/// 近 [count] 个月的 `YYYY-MM`，从早到晚。
List<String> recentMonths(DateTime today, {int count = 6}) => [
  for (var i = count - 1; i >= 0; i--)
    _ym(DateTime(today.year, today.month - i)),
];

String _ym(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}';

/// `YYYY-MM` → `11 月`。
String monthLabel(String ym) {
  final m = int.tryParse(ym.length >= 7 ? ym.substring(5, 7) : '');
  return m == null ? ym : '$m 月';
}

/// 按币种取出某个月的实付，键是币种。不同币种分开，不相加。
Map<String, String> monthAmounts(List<MonthTotals> byMonth, String month) {
  for (final m in byMonth) {
    if (m.month == month) {
      return {for (final t in m.totals) t.currency: t.amount};
    }
  }
  return const {};
}

/// 趋势里出现过的全部币种（保持服务端顺序）。
List<String> trendCurrencies(List<MonthTotals> byMonth) {
  final seen = <String>[];
  for (final m in byMonth) {
    for (final t in m.totals) {
      if (!seen.contains(t.currency)) seen.add(t.currency);
    }
  }
  return seen;
}

/// 拼图里的一块。
class MosaicEntry {
  const MosaicEntry({
    required this.subscriptionId,
    required this.title,
    required this.category,
    required this.amount,
    required this.currency,
    required this.legacy,
    required this.basis,
  });

  final String subscriptionId;
  final String title;
  final String? category;

  /// 月均金额（十进制字符串）。
  final String amount;
  final String currency;

  /// 按原台账月费用估算。
  final bool legacy;
  final String basis;

  /// 仅用于绘制面积。
  double get weight => decimalForLayout(amount);
}

/// 月均拼图的分组：每个币种一块拼图；无法折算、由权益包承担的单列。
class MosaicGroups {
  const MosaicGroups({
    required this.byCurrency,
    required this.unknown,
    required this.viaParent,
    this.free = const [],
  });

  /// 币种 → 色块，按月均从大到小。
  final Map<String, List<MosaicEntry>> byCurrency;
  final List<MonthlyItem> unknown;
  final List<MonthlyItem> viaParent;

  /// 月均为 0（或因退款为负）的订阅：画不出面积，单列一行，不静默消失。
  final List<MonthlyItem> free;

  bool get isEmpty =>
      byCurrency.isEmpty &&
      unknown.isEmpty &&
      viaParent.isEmpty &&
      free.isEmpty;

  bool get anyLegacy => byCurrency.values.any((l) => l.any((e) => e.legacy));

  /// 拼图里出现过的分类（图例用），按出现顺序。
  List<String?> get categories {
    final seen = <String?>[];
    for (final list in byCurrency.values) {
      for (final e in list) {
        if (!seen.contains(e.category)) seen.add(e.category);
      }
    }
    return seen;
  }
}

const _ended = {'expired', 'revoked'};

/// 整理月均折算：已到期的不进拼图；由权益包承担的单列；无法折算的单列。
/// [subs] 用来查分类和使用状态（键是订阅 ID）。
MosaicGroups buildMosaic(
  SpendingSummary s,
  Map<String, SubscriptionView> subs,
) {
  final byCurrency = <String, List<MosaicEntry>>{};
  final viaParent = <MonthlyItem>[];
  final free = <MonthlyItem>[];
  for (final item in s.monthlyItems) {
    final sub = subs[item.subscriptionId];
    if (sub != null && _ended.contains(sub.usageStatus)) continue;
    if (item.includedInParent) {
      viaParent.add(item);
      continue;
    }
    final amount = item.amount;
    if (amount == null) continue;
    if (decimalForLayout(amount) <= 0) {
      free.add(item);
      continue;
    }
    final currency = item.currency ?? unknownCurrencyKey;
    byCurrency
        .putIfAbsent(currency, () => [])
        .add(
          MosaicEntry(
            subscriptionId: item.subscriptionId,
            title: item.title.isNotEmpty ? item.title : (sub?.title ?? ''),
            category: sub?.categoryName,
            amount: amount,
            currency: currency,
            legacy: item.legacy,
            basis: item.basis,
          ),
        );
  }
  for (final list in byCurrency.values) {
    list.sort((a, b) => b.weight.compareTo(a.weight));
  }
  final unknown = [
    for (final u in s.monthlyUnknown)
      if (!_ended.contains(subs[u.subscriptionId]?.usageStatus)) u,
  ];
  // 币种顺序与服务端月均合计一致
  final order = [for (final t in s.monthlyTotals) t.currency];
  final sorted = <String, List<MosaicEntry>>{
    for (final c in order)
      if (byCurrency.containsKey(c)) c: byCurrency[c]!,
    for (final e in byCurrency.entries)
      if (!order.contains(e.key)) e.key: e.value,
  };
  return MosaicGroups(
    byCurrency: sorted,
    unknown: unknown,
    viaParent: viaParent,
    free: free,
  );
}

/// 币种的显示名：未知币种写明。
String currencyName(String currency) =>
    currency == unknownCurrencyKey ? '币种未知' : currency;
