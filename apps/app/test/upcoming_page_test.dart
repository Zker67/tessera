// 近期页：各区块在典型 / 空数据下渲染；同日事件合并；"检票打孔"成功后收起、失败回弹。
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart' hide Page;
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/data/providers.dart';
import 'package:tessera_app/features/upcoming/punch_out.dart';
import 'package:tessera_app/features/upcoming/upcoming_data.dart';
import 'package:tessera_app/features/upcoming/upcoming_page.dart';

import 'helpers.dart';

final _today = DateTime(2026, 11, 2);

SubscriptionView _view(
  String id,
  String title,
  String category, {
  String status = 'active',
  String availability = 'available',
}) => SubscriptionView.fromJson({
  'id': id,
  'title': title,
  'version': 1,
  'usage_status': status,
  'auto_renew': 'on',
  'availability': availability,
  'current_price_amount': '20.00',
  'current_price_currency': 'USD',
  'service': {'id': 'svc_$id', 'name': title, 'category_name': category},
  'attention': <Object>[],
  'monthly_equivalent': {'amount': null, 'currency': null, 'basis': 'unknown'},
  'dates': <String, Object>{},
});

final _subs = {
  for (final v in [
    _view('sub_lumen', '虚构 Lumen', 'AI 工具'),
    _view('sub_pixa', '虚构 Pixa', 'AI 工具'),
    _view('sub_cloud', '虚构 Cloudnest', '存储'),
    _view('sub_quill', '虚构 Quill', 'AI 工具', status: 'trial'),
  ])
    v.id: v,
};

Map<String, Object?> _event(String sub, String type, String at, int days) => {
  'event_type': type,
  'subscription_id': sub,
  'target_id': sub,
  'event_at': at,
  'title': sub,
  'label': type,
  'days_left': days,
};

UpcomingSummary _summary({bool empty = false}) => UpcomingSummary.fromJson({
  'window_days': 30,
  'events': empty
      ? <Object>[]
      : [
          _event('sub_lumen', 'charge', '2026-11-05', 3),
          _event('sub_pixa', 'credit_expiry', '2026-11-09', 7),
          _event('sub_pixa', 'charge', '2026-11-09', 7),
          _event('sub_cloud', 'charge', '2026-11-12', 10),
        ],
  'review_items': empty
      ? <Object>[]
      : [
          {
            'subscription_id': 'sub_tally',
            'title': 'Tally',
            'availability': 'needs_review',
            'attention': <Object>[],
          },
          {
            'subscription_id': 'sub_echo',
            'title': 'Echo',
            'availability': 'needs_review',
            'attention': <Object>[],
          },
        ],
  'stale_balances': empty
      ? <Object>[]
      : [
          {
            'entitlement_id': 'ent_1',
            'subscription_id': 'sub_lumen',
            'name': '高级模型消息',
            'reason': 'stale',
            'latest': {'id': 'bal_1', 'value': 95, 'observed_at': '2026-09-10'},
          },
        ],
});

Page<ReminderJob> _jobs(List<Map<String, Object?>> items) => Page.fromJson({
  'items': items,
  'total': items.length,
  'has_more': false,
  'next_cursor': null,
}, ReminderJob.fromJson);

Widget _app({required bool desktop, bool empty = false}) => ProviderScope(
  overrides: [
    spendingProvider.overrideWith(
      (ref, q) async => SpendingSummary.fromJson({
        'range': {'time_zone': 'Asia/Shanghai'},
        'actual': {
          'totals': [
            {'currency': 'USD', 'amount': '46.00'},
          ],
          'by_month': <Object>[],
        },
        'monthly_equivalent': {
          'totals': <Object>[],
          'items': <Object>[],
          'unknown': <Object>[],
        },
        'forecast': {
          'totals': <Object>[],
          'items': <Object>[],
          'pending': <Object>[],
        },
      }),
    ),
    reminderJobsProvider.overrideWith(
      (ref, q) async => empty
          ? _jobs(const [])
          : q.channel == 'ntfy'
          ? _jobs([
              {
                'id': 'rj_f',
                'subscription_id': 'sub_cloud',
                'title': '虚构 Cloudnest 扣费提醒',
                'event_type': 'charge',
                'event_at': '2026-11-12',
                'channel': 'ntfy',
                'status': 'failed',
                'last_error': 'ntfy 未配置',
              },
            ])
          : _jobs([
              {
                'id': 'rj_1',
                'subscription_id': 'sub_lumen',
                'title': '虚构 Lumen 3 天后扣费',
                'event_type': 'charge',
                'event_at': '2026-11-05',
                'channel': 'in_app',
                'status': 'sent',
              },
              {
                'id': 'rj_2',
                'subscription_id': 'sub_quill',
                'title': '虚构 Quill 试用将结束',
                'event_type': 'cancel_deadline',
                'event_at': '2026-11-07',
                'channel': 'in_app',
                'status': 'sent',
              },
            ]),
    ),
  ],
  child: themed(
    UpcomingBody(
      summary: _summary(empty: empty),
      subs: _subs,
      today: _today,
      desktop: desktop,
    ),
  ),
);

void _size(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('近期页（桌面）：左栏实付 / 提醒 / 推送失败 / 需核对 / 余额待更新，右栏时间线', (tester) async {
    _size(tester, const Size(1280, 900));
    await tester.pumpWidget(_app(desktop: true));
    await tester.pumpAndSettle();

    expect(find.text('本月实付'), findsOneWidget);
    expect(find.text('提醒'), findsOneWidget);
    expect(find.text('已处理'), findsNWidgets(2));
    expect(find.text('推送失败'), findsOneWidget);
    expect(find.text('重试'), findsOneWidget);
    expect(find.text('需核对 2 个'), findsOneWidget);
    expect(find.text('余额待更新'), findsOneWidget);
    expect(find.text('高级模型消息'), findsOneWidget);
    expect(find.text('未来 30 天'), findsOneWidget);
    // 同一天的两个事件合并在一个日期戳下：三个日期戳
    expect(find.text('周四'), findsNWidgets(2)); // 11-05、11-12
    expect(find.text('周一'), findsOneWidget); // 11-09 的两个事件合并
    expect(find.text('3 天后'), findsOneWidget);
    // 共享元素过渡：时间线里每个订阅只有一张票带 Hero（Pixa 两个事件只给第一张）
    expect(find.byType(Hero), findsNWidgets(3));
  });

  testWidgets('近期页（手机）：自上而下排列，时间线在最后', (tester) async {
    _size(tester, const Size(400, 860));
    await tester.pumpWidget(_app(desktop: false));
    await tester.pumpAndSettle();
    expect(find.text('本月实付'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('未来 30 天'), 300);
    expect(find.text('未来 30 天'), findsOneWidget);
  });

  testWidgets('近期页：没有事件和提醒时显示空状态与动作', (tester) async {
    _size(tester, const Size(1280, 900));
    await tester.pumpWidget(_app(desktop: true, empty: true));
    await tester.pumpAndSettle();
    expect(find.text('未来 30 天没有已知事件'), findsOneWidget);
    expect(find.text('查看全部订阅'), findsOneWidget);
    expect(find.text('提醒'), findsNothing);
    expect(find.textContaining('需核对'), findsNothing);
  });

  test('事件票根：3 天内为紧急色调，试用为黄色，只有扣费附价格', () {
    final lumen = eventTicket(
      subscriptionId: 'sub_lumen',
      title: 'x',
      eventType: 'charge',
      eventAt: '2026-11-05',
      daysLeft: 3,
      view: _subs['sub_lumen'],
    );
    expect(lumen.tone.name, 'urgent');
    expect(lumen.price, isNotNull);
    expect(lumen.eventShort, '扣费');
    final quill = eventTicket(
      subscriptionId: 'sub_quill',
      title: 'x',
      eventType: 'cancel_deadline',
      eventAt: '2026-11-07',
      daysLeft: 5,
      view: _subs['sub_quill'],
    );
    expect(quill.tone.name, 'trial');
    expect(quill.price, isNull);
    final orphan = eventTicket(
      subscriptionId: 'sub_x',
      title: '只知道标题',
      eventType: 'expiry',
      eventAt: 'bad',
      daysLeft: null,
    );
    expect(orphan.title, '只知道标题');
    expect(orphan.eventDate, isNull);
    expect(orphan.daysLeft, isNull);
  });

  test('按日分组：同一天合并，保持顺序', () {
    final groups = groupByDay(_summary().events);
    expect(groups.map((g) => g.events.length), [1, 2, 1]);
    expect(groups[1].date, DateTime(2026, 11, 9));
  });

  group('检票打孔', () {
    Widget punch({
      required Future<bool> Function() onPunch,
      VoidCallback? onPunched,
    }) => themed(
      SizedBox(
        width: 480,
        child: PunchOut(
          ticket: Container(height: 70, color: Colors.white),
          trailing: (go, busy) =>
              FButton(onPress: busy ? null : go, child: const Text('已处理')),
          onPunch: onPunch,
          onPunched: onPunched,
        ),
      ),
    );

    double size(WidgetTester tester) => tester
        .widget<SizeTransition>(find.byType(SizeTransition))
        .sizeFactor
        .value;

    testWidgets('检票打孔：先出现圆孔，再收起整行，最后提交；成功后回调', (tester) async {
      var submitted = false;
      var removed = false;
      await tester.pumpWidget(
        punch(
          onPunch: () async {
            submitted = true;
            return true;
          },
          onPunched: () => removed = true,
        ),
      );
      await tester.tap(find.text('已处理'));
      await tester.pump(const Duration(milliseconds: 60));
      // 打孔中：还没收起，也还没提交
      expect(size(tester), 1);
      expect(submitted, isFalse);
      await tester.pumpAndSettle();
      expect(size(tester), 0);
      expect(submitted, isTrue);
      expect(removed, isTrue);
    });

    testWidgets('检票打孔：提交失败时圆孔和这一行回弹', (tester) async {
      var removed = false;
      await tester.pumpWidget(
        punch(onPunch: () async => false, onPunched: () => removed = true),
      );
      await tester.tap(find.text('已处理'));
      await tester.pumpAndSettle();
      expect(size(tester), 1);
      expect(removed, isFalse);
      final hole = tester.widget<ScaleTransition>(
        find.ancestor(
          of: find.byKey(const ValueKey('punch-hole')),
          matching: find.byType(ScaleTransition),
        ),
      );
      expect(hole.scale.value, 0);
    });

    testWidgets('检票打孔：减少动态效果时立即完成', (tester) async {
      var removed = false;
      await tester.pumpWidget(
        MediaQuery(
          data: const MediaQueryData(disableAnimations: true),
          child: punch(
            onPunch: () async => true,
            onPunched: () => removed = true,
          ),
        ),
      );
      await tester.tap(find.text('已处理'));
      // 时长为 0：两帧之内完成打孔、收起和提交
      await tester.pump();
      await tester.pump();
      expect(removed, isTrue);
      // 等按钮自身的按压计时结束
      await tester.pumpAndSettle();
    });
  });
}
