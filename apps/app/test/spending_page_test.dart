// 花费页：拼图按币种分块渲染、无法折算 / 由权益包承担单列、首次入场动效与减少动态效果。
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/data/providers.dart';
import 'package:tessera_app/features/spending/spend_mosaic.dart';
import 'package:tessera_app/features/spending/spending_page.dart';

import 'helpers.dart';

SubscriptionView _view(String id, String title, String category) =>
    SubscriptionView.fromJson({
      'id': id,
      'title': title,
      'version': 1,
      'usage_status': 'active',
      'auto_renew': 'on',
      'service': {'id': 'svc_$id', 'name': title, 'category_name': category},
      'attention': <Object>[],
      'monthly_equivalent': {
        'amount': null,
        'currency': null,
        'basis': 'unknown',
      },
      'dates': <String, Object>{},
    });

final _subs = [
  _view('sub_lumen', '虚构 Lumen', 'AI 工具'),
  _view('sub_cloud', '虚构 Cloudnest', '存储'),
  _view('sub_tally', '虚构 Tally', '效率'),
  _view('sub_quill', '虚构 Quill', 'AI 工具'),
  _view('sub_code', '虚构 Codewell', '开发'),
];

SpendingSummary _summary() => SpendingSummary.fromJson({
  'range': {'time_zone': 'Asia/Shanghai'},
  'actual': {
    'totals': [
      {'currency': 'USD', 'amount': '46.00'},
      {'currency': 'CNY', 'amount': '118.00'},
    ],
    'by_month': [
      {
        'month': '2026-10',
        'totals': [
          {'currency': 'USD', 'amount': '112.98'},
        ],
      },
      {
        'month': '2026-11',
        'totals': [
          {'currency': 'USD', 'amount': '46.00'},
          {'currency': 'CNY', 'amount': '118.00'},
        ],
      },
    ],
    'converted': {
      'currency': 'CNY',
      'amount': '445.06',
      'missing_rates': <Object>[],
      'note': '换算仅用于展示',
    },
    'pending_payments': <Object>[],
  },
  'monthly_equivalent': {
    'totals': [
      {'currency': 'USD', 'amount': '28.00'},
      {'currency': 'CNY', 'amount': '68.00'},
    ],
    'items': [
      {
        'subscription_id': 'sub_lumen',
        'title': '虚构 Lumen',
        'amount': '20.00',
        'currency': 'USD',
        'basis': 'payment_coverage',
      },
      {
        'subscription_id': 'sub_tally',
        'title': '虚构 Tally',
        'amount': '8.00',
        'currency': 'USD',
        'basis': 'legacy',
      },
      {
        'subscription_id': 'sub_cloud',
        'title': '虚构 Cloudnest',
        'amount': '68.00',
        'currency': 'CNY',
        'basis': 'payment_coverage',
      },
      {
        'subscription_id': 'sub_code',
        'title': '虚构 Codewell',
        'amount': '0.00',
        'currency': null,
        'basis': 'included_in_parent',
      },
    ],
    'unknown': [
      {
        'subscription_id': 'sub_quill',
        'title': '虚构 Quill',
        'amount': null,
        'currency': null,
        'basis': 'unknown',
      },
    ],
  },
  'forecast': {
    'horizon_days': 30,
    'totals': [
      {'currency': 'USD', 'amount': '20.00'},
    ],
    'items': [
      {
        'subscription_id': 'sub_lumen',
        'title': '虚构 Lumen',
        'next_charge_at': '2026-11-05',
        'amount': '20.00',
        'currency': 'USD',
        'basis': 'current_price',
      },
    ],
    'pending': <Object>[],
  },
});

Widget _body({required bool desktop, bool reduced = false}) {
  final s = _summary();
  final child = ProviderScope(
    overrides: [
      allSubscriptionsProvider(const SubscriptionQuery())
          .overrideWith((ref) async => _subs),
    ],
    child: themed(
      SpendingBody(
        month: s,
        trend: s,
        year: s,
        subs: {for (final v in _subs) v.id: v},
        months: const [
          '2026-06',
          '2026-07',
          '2026-08',
          '2026-09',
          '2026-10',
          '2026-11',
        ],
        desktop: desktop,
        onOpen: (_) {},
      ),
    ),
  );
  if (!reduced) return child;
  return MediaQuery(
    data: const MediaQueryData(disableAnimations: true, size: Size(1280, 900)),
    child: child,
  );
}

void _size(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

void main() {
  setUp(MosaicIntro.reset);

  testWidgets('花费页（桌面）：两个币种各一块拼图，并排；单列无法折算与由权益包承担', (tester) async {
    _size(tester, const Size(1280, 900));
    await tester.pumpWidget(_body(desktop: true));
    await tester.pumpAndSettle();

    final mosaics = tester.widgetList<SpendMosaic>(find.byType(SpendMosaic));
    expect(mosaics.map((m) => m.currency), ['USD', 'CNY']);
    expect(mosaics.first.entries.map((e) => e.subscriptionId), [
      'sub_lumen',
      'sub_tally',
    ]);
    expect(find.text('无法折算 1 个'), findsOneWidget);
    expect(find.text('由权益包承担 1 个'), findsOneWidget);
    expect(find.text('原台账估算'), findsOneWidget);
    expect(find.text('本月实付'), findsOneWidget);
    expect(find.text('今年实付'), findsOneWidget);
    expect(find.text('30 天内预计扣费'), findsOneWidget);
    // 换算只作附注
    expect(find.textContaining('换算'), findsWidgets);
  });

  testWidgets('花费页（手机）：摘要两栏、拼图纵向排列、今年合计在最后', (tester) async {
    _size(tester, const Size(400, 900));
    await tester.pumpWidget(_body(desktop: false));
    await tester.pumpAndSettle();
    expect(find.byType(SpendMosaic), findsNWidgets(2));
    expect(find.text('未来 30 天预计'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('今年实付'), 200);
    expect(find.text('今年实付'), findsOneWidget);
    // 滚动经过色块时会启动 tooltip 的长按计时，等它结束
    await tester.pump(const Duration(seconds: 2));
  });

  testWidgets('拼图：首次出现有依次放大的入场，再次出现不重播', (tester) async {
    _size(tester, const Size(1280, 900));
    await tester.pumpWidget(_body(desktop: true));
    await tester.pump();
    final intro = find.byKey(mosaicIntroKey);
    expect(intro, findsWidgets);
    await tester.pumpAndSettle();

    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(_body(desktop: true));
    await tester.pump();
    expect(find.byKey(mosaicIntroKey), findsNothing);
  });

  testWidgets('拼图：减少动态效果时没有入场动画', (tester) async {
    _size(tester, const Size(1280, 900));
    await tester.pumpWidget(_body(desktop: true, reduced: true));
    await tester.pump();
    expect(find.byKey(mosaicIntroKey), findsNothing);
  });

  testWidgets('花费页（暗色）：拼图同样渲染', (tester) async {
    _size(tester, const Size(1280, 900));
    final s = _summary();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          allSubscriptionsProvider(const SubscriptionQuery())
              .overrideWith((ref) async => _subs),
        ],
        child: themed(
          SpendingBody(
            month: s,
            trend: s,
            year: s,
            subs: {for (final v in _subs) v.id: v},
            months: const ['2026-10', '2026-11'],
            desktop: true,
            onOpen: (_) {},
          ),
          brightness: Brightness.dark,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(SpendMosaic), findsNWidgets(2));
    expect(tester.takeException(), isNull);
  });
}
