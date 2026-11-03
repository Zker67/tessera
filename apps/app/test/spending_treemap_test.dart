// 月均拼图的布局算法：面积比例、铺满、不重叠；以及拼图分组不跨币种。
import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/features/spending/spending_data.dart';
import 'package:tessera_app/features/spending/treemap.dart';

const _eps = 1e-6;

void _expectValidLayout(List<double> values, Rect bounds) {
  final rects = squarify(values, bounds);
  expect(rects, hasLength(values.length));
  final total = values.where((v) => v > 0).fold<double>(0, (a, b) => a + b);
  final area = bounds.width * bounds.height;

  var covered = 0.0;
  for (var i = 0; i < values.length; i++) {
    final r = rects[i];
    if (values[i] <= 0) {
      expect(r, Rect.zero, reason: '非正数不占面积');
      continue;
    }
    // 面积与金额成比例
    expect(r.width * r.height, closeTo(area * values[i] / total, area * 1e-6));
    // 在边界内
    expect(r.left, greaterThanOrEqualTo(bounds.left - _eps));
    expect(r.top, greaterThanOrEqualTo(bounds.top - _eps));
    expect(r.right, lessThanOrEqualTo(bounds.right + _eps));
    expect(r.bottom, lessThanOrEqualTo(bounds.bottom + _eps));
    covered += r.width * r.height;
  }
  // 铺满
  expect(covered, closeTo(area, area * 1e-6));
  // 两两不重叠
  for (var i = 0; i < rects.length; i++) {
    for (var j = i + 1; j < rects.length; j++) {
      final a = rects[i];
      final b = rects[j];
      if (a.isEmpty || b.isEmpty) continue;
      final ix = math.min(a.right, b.right) - math.max(a.left, b.left);
      final iy = math.min(a.bottom, b.bottom) - math.max(a.top, b.top);
      expect(ix <= _eps || iy <= _eps, isTrue, reason: '$i 与 $j 重叠：$a / $b');
    }
  }
}

void main() {
  group('treemap', () {
    test('treemap：面积按比例、铺满边界、不重叠（宽矩形）', () {
      _expectValidLayout([
        30,
        20,
        16.58,
        12.99,
        10,
        8,
        0.5,
      ], const Rect.fromLTWH(0, 0, 440, 300));
    });

    test('treemap：高矩形和带偏移的边界同样成立', () {
      _expectValidLayout([
        68,
        15,
        10.25,
      ], const Rect.fromLTWH(12, 40, 160, 380));
    });

    test('treemap：结果与输入同序，非正数得到 Rect.zero', () {
      final rects = squarify([
        0,
        10,
        -3,
        5,
      ], const Rect.fromLTWH(0, 0, 100, 100));
      expect(rects[0], Rect.zero);
      expect(rects[2], Rect.zero);
      expect(rects[1].width * rects[1].height, closeTo(10000 * 10 / 15, 1e-6));
    });

    test('treemap：单个值铺满整块；全是 0 时都为空', () {
      const b = Rect.fromLTWH(0, 0, 200, 120);
      expect(squarify([42], b).single, b);
      expect(squarify([0, 0], b), everyElement(Rect.zero));
      expect(squarify([], b), isEmpty);
    });

    test('treemap：色块接近正方形（最差长宽比不超过 4）', () {
      final rects = squarify([
        1,
        1,
        1,
        1,
        1,
        1,
        1,
        1,
        1,
      ], const Rect.fromLTWH(0, 0, 300, 300));
      for (final r in rects) {
        final ratio = math.max(r.width / r.height, r.height / r.width);
        expect(ratio, lessThan(4));
      }
    });
  });

  group('月均分组', () {
    MonthlyItem item(
      String id,
      String? amount,
      String? currency,
      String basis,
    ) => MonthlyItem.fromJson({
      'subscription_id': id,
      'title': '虚构 $id',
      'amount': amount,
      'currency': currency,
      'basis': basis,
    });

    SpendingSummary summary(
      List<MonthlyItem> items,
      List<MonthlyItem> unknown,
    ) => SpendingSummary.fromJson({
      'range': {'time_zone': 'Asia/Shanghai'},
      'actual': {'totals': <Object>[], 'by_month': <Object>[]},
      'monthly_equivalent': {
        'totals': [
          {'currency': 'USD', 'amount': '30.00'},
          {'currency': 'CNY', 'amount': '68.00'},
        ],
        'items': [for (final i in items) _raw(i)],
        'unknown': [for (final i in unknown) _raw(i)],
      },
      'forecast': {
        'totals': <Object>[],
        'items': <Object>[],
        'pending': <Object>[],
      },
    });

    test('拼图：不同币种分开成块，不相加；按金额从大到小', () {
      final s = summary([
        item('a', '20.00', 'USD', 'current_price'),
        item('b', '68.00', 'CNY', 'payment_coverage'),
        item('c', '10.00', 'USD', 'current_price'),
      ], const []);
      final g = buildMosaic(s, const {});
      expect(g.byCurrency.keys, ['USD', 'CNY']);
      expect(g.byCurrency['USD']!.map((e) => e.subscriptionId), ['a', 'c']);
      expect(g.byCurrency['CNY']!.single.amount, '68.00');
    });

    test('拼图：由权益包承担、无法折算单列；原台账估算带标记；币种未知单独成块', () {
      final s = summary(
        [
          item('pass', '0.00', null, 'included_in_parent'),
          item('legacy', '8.00', 'USD', 'legacy'),
          item('nocur', '5.00', null, 'current_price'),
        ],
        [item('unk', null, null, 'unknown')],
      );
      final g = buildMosaic(s, const {});
      expect(g.viaParent.single.subscriptionId, 'pass');
      expect(g.unknown.single.subscriptionId, 'unk');
      expect(g.byCurrency['USD']!.single.legacy, isTrue);
      expect(g.anyLegacy, isTrue);
      expect(g.byCurrency[unknownCurrencyKey]!.single.subscriptionId, 'nocur');
      expect(currencyName(unknownCurrencyKey), '币种未知');
    });

    test('拼图：月均为 0 的订阅单列"免费"，不静默消失', () {
      final s = summary([
        item('paid', '20.00', 'USD', 'current_price'),
        item('free', '0.00', 'USD', 'current_price'),
      ], const []);
      final g = buildMosaic(s, const {});
      expect(g.byCurrency['USD']!.map((e) => e.subscriptionId), ['paid']);
      expect(g.free.single.subscriptionId, 'free');
      expect(g.viaParent, isEmpty);
    });
  });

  test('趋势：按月取出各币种金额，币种不合并', () {
    final byMonth = [
      MonthTotals.fromJson({
        'month': '2026-10',
        'totals': [
          {'currency': 'USD', 'amount': '20.00'},
          {'currency': 'CNY', 'amount': '68.00'},
        ],
      }),
      MonthTotals.fromJson({
        'month': '2026-11',
        'totals': [
          {'currency': 'CNY', 'amount': '15.00'},
        ],
      }),
    ];
    expect(trendCurrencies(byMonth), ['USD', 'CNY']);
    expect(monthAmounts(byMonth, '2026-10'), {'USD': '20.00', 'CNY': '68.00'});
    expect(monthAmounts(byMonth, '2026-09'), isEmpty);
    expect(recentMonths(DateTime(2026, 2, 10), count: 3), [
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(monthLabel('2026-11'), '11 月');
  });
}

Map<String, Object?> _raw(MonthlyItem i) => {
  'subscription_id': i.subscriptionId,
  'title': i.title,
  'amount': i.amount,
  'currency': i.currency,
  'basis': i.basis,
};
