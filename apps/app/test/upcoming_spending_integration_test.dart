// 近期与花费：连接真实服务端（临时 SQLite、随机端口），用虚构数据驱动页面的数据整理，
// 并用真实接口走一遍近期页上的"检票打孔"确认提醒。不 mock。
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' hide Page;
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/data/providers.dart';
import 'package:tessera_app/features/spending/spending_data.dart';
import 'package:tessera_app/features/upcoming/upcoming_data.dart';
import 'package:tessera_app/features/upcoming/upcoming_page.dart';
import 'package:tessera_app/util/format.dart';

import 'helpers.dart';
import 'support/real_server.dart';

void main() {
  // 同一文件里有 testWidgets：测试绑定默认拦截全部 HTTP（返回 400）。
  // 这里连接的是本地真实服务端，取消拦截。
  TestWidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = null;

  final server = RealServer(
    // 提醒调度每 300ms 跑一次，测试里才能很快看到提醒任务
    env: const {'TESSERA_SCHEDULER_INTERVAL_MS': '300'},
  );
  late TesseraApi api;
  final day = today();
  String inDays(int n) => isoDate(day.add(Duration(days: n)));
  final lastMonth = isoDate(DateTime(day.year, day.month - 1, 15));

  late String lumen; // USD，2 天后扣费，本月已付
  late String cloud; // CNY，上月已付
  late String reel; // 已到期，不进拼图
  late String pass; // 年度 Pass
  late String child; // 由 Pass 承担
  late String echo; // 价格未知，无法折算

  setUpAll(() async {
    await server.start();
    api = await server.signIn(deviceName: '近期与花费测试设备');

    final ai = (await api.createRecord(RecordType.categories, {
      'name': 'AI 工具',
    })).id;
    final storage = (await api.createRecord(RecordType.categories, {
      'name': '存储',
    })).id;
    Future<String> service(String name, String category) async =>
        (await api.createRecord(RecordType.services, {
          'name': name,
          'category_id': category,
        })).id;
    final sLumen = await service('虚构 Lumen AI', ai);
    final sCloud = await service('虚构 Cloudnest', storage);
    final sReel = await service('虚构 Reelbox', storage);
    final sPass = await service('虚构 Northwind Pass', ai);
    final sEcho = await service('虚构 Echo', ai);

    Future<String> sub(Map<String, Object?> data) async =>
        (await api.createRecord(RecordType.subscriptions, data)).id;
    lumen = await sub({
      'service_id': sLumen,
      'usage_status': 'active',
      'auto_renew': 'on',
      'billing_cycle': 'monthly',
      'next_charge_at': inDays(2),
      'current_price_amount': '20.00',
      'current_price_currency': 'USD',
    });
    cloud = await sub({
      'service_id': sCloud,
      'usage_status': 'active',
      'auto_renew': 'on',
      'billing_cycle': 'monthly',
      'next_charge_at': inDays(10),
      'current_price_amount': '68.00',
      'current_price_currency': 'CNY',
    });
    reel = await sub({
      'service_id': sReel,
      'usage_status': 'expired',
      'auto_renew': 'off',
      'billing_cycle': 'monthly',
      'current_price_amount': '25.00',
      'current_price_currency': 'CNY',
    });
    pass = await sub({
      'service_id': sPass,
      'usage_status': 'active',
      'auto_renew': 'off',
      'billing_cycle': 'yearly',
      'current_price_amount': '199.00',
      'current_price_currency': 'USD',
    });
    child = await sub({
      'service_id': sLumen,
      'plan_name': 'Pass 附带',
      'usage_status': 'active',
      'auto_renew': 'not_applicable',
      'source_type': 'bundle_pass',
      'parent_subscription_id': pass,
    });
    echo = await sub({
      'service_id': sEcho,
      'usage_status': 'active',
      'auto_renew': 'on',
    });

    await api.createRecord(RecordType.payments, {
      'subscription_id': lumen,
      'kind': 'payment',
      'amount': '20.00',
      'currency': 'USD',
      'paid_at': isoDate(day),
      'confirmation': 'user_confirmed',
    });
    await api.createRecord(RecordType.payments, {
      'subscription_id': cloud,
      'kind': 'payment',
      'amount': '68.00',
      'currency': 'CNY',
      'paid_at': lastMonth,
      'confirmation': 'user_confirmed',
    });
    await api.createRecord(RecordType.exchangeRates, {
      'base_currency': 'USD',
      'quote_currency': 'CNY',
      'rate': '7.11',
      'as_of': isoDate(day),
      'source': '手动录入（虚构）',
    });
    await api.updateSettings({'display_currency': 'CNY'});
    await api.createRecord(RecordType.reminderRules, {
      'subscription_id': lumen,
      'event_type': 'charge',
      'lead_days': 7,
      'channel': 'in_app',
    });
  });

  tearDownAll(server.stop);

  test('upcoming：2 天后的扣费成为紧急票根，附价格；按日分组', () async {
    final summary = await api.upcoming(days: 30);
    final subs = {for (final s in await api.allSubscriptions()) s.id: s};
    final event = summary.events.firstWhere(
      (e) => e.subscriptionId == lumen && e.eventType == 'charge',
    );
    expect(event.daysLeft, 2);
    final ticket = eventTicket(
      subscriptionId: lumen,
      title: event.title,
      eventType: event.eventType,
      eventAt: event.eventAt,
      daysLeft: event.daysLeft,
      view: subs[lumen],
    );
    expect(ticket.tone.name, 'urgent');
    expect(ticket.price, formatMoney('20.00', 'USD'));
    expect(ticket.category, 'AI 工具');

    final groups = groupByDay(summary.events);
    expect(groups.first.date, parseFlexDate(inDays(2)));
    expect(
      groups.expand((g) => g.events).map((e) => e.subscriptionId),
      containsAll([lumen, cloud]),
    );
  });

  test('spending：本月实付按币种，换算只作附注；月均拼图分组', () async {
    final month = await api.spending(monthQuery(day));
    expect(month.actualTotals.map((t) => t.currency), ['USD']);
    expect(month.actualTotals.single.amount, '20.00');
    expect(month.actualConverted?.currency, 'CNY');
    expect(month.actualConverted?.amount, '142.20');
    expect(month.forecastHorizonDays, 30);

    final subs = {for (final s in await api.allSubscriptions()) s.id: s};
    final g = buildMosaic(month, subs);
    final usd = g.byCurrency['USD']!.map((e) => e.subscriptionId).toList();
    expect(usd, containsAll([lumen, pass]));
    expect(g.byCurrency['CNY']!.map((e) => e.subscriptionId), [cloud]);
    expect(g.viaParent.map((i) => i.subscriptionId), [child]);
    expect(g.unknown.map((i) => i.subscriptionId), contains(echo));
    final all = [
      ...g.byCurrency.values.expand((l) => l.map((e) => e.subscriptionId)),
      ...g.viaParent.map((i) => i.subscriptionId),
      ...g.unknown.map((i) => i.subscriptionId),
    ];
    expect(all, isNot(contains(reel)), reason: '已到期不进拼图');
    expect(g.categories, containsAll(['AI 工具', '存储']));
  });

  test('spending：近 6 个月按月、按币种分开', () async {
    final trend = await api.spending(trendQuery(day));
    final months = recentMonths(day);
    final current = monthAmounts(trend.actualByMonth, months.last);
    final previous = monthAmounts(
      trend.actualByMonth,
      months[months.length - 2],
    );
    expect(current, {'USD': '20.00'});
    expect(previous, {'CNY': '68.00'});
    expect(trendCurrencies(trend.actualByMonth), containsAll(['USD', 'CNY']));
  });

  testWidgets('近期页：真实提醒 → 点"已处理"打孔 → 服务端记录已处理', (tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    late UpcomingSummary summary;
    late Map<String, SubscriptionView> subs;
    // 调度生成的全部未处理站内提醒（除了这里建的规则，还有服务端的全局默认规则）
    late Set<String> unhandled;
    // 页面用独立的客户端：它在测试时钟里发请求，不能和下面在真实时钟里校验用的 api 共享连接
    late TesseraApi uiApi;
    Future<Set<String>> unhandledIds() async => {
      for (final j in (await api.reminderJobs(
        ReminderJobQuery.unhandledInApp,
      )).items)
        j.id,
    };
    await tester.runAsync(() async {
      uiApi = await server.signIn(deviceName: '近期页组件测试');
      // 等调度把 lumen 的提醒送到站内，并且连续三轮调度不再变化
      final deadline = DateTime.now().add(const Duration(seconds: 15));
      var previous = <String>{};
      var stable = 0;
      while (true) {
        final page = await api.reminderJobs(ReminderJobQuery.unhandledInApp);
        final ids = {for (final j in page.items) j.id};
        final hasLumen = page.items.any((j) => j.subscriptionId == lumen);
        stable =
            hasLumen &&
                ids.length == previous.length &&
                ids.containsAll(previous)
            ? stable + 1
            : 0;
        previous = ids;
        if (stable >= 3) break;
        if (DateTime.now().isAfter(deadline)) {
          fail('15 秒内站内提醒没有稳定下来：\n${server.log}');
        }
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
      unhandled = previous;
      summary = await api.upcoming(days: 30);
      subs = {for (final s in await api.allSubscriptions()) s.id: s};
    });

    await tester.pumpWidget(
      ProviderScope(
        overrides: [requireApiProvider.overrideWithValue(uiApi)],
        child: themed(
          UpcomingBody(summary: summary, subs: subs, today: day, desktop: true),
        ),
      ),
    );
    // 提醒列表、本月实付由 provider 通过真实接口加载；都到达后再点，避免点击时布局还在变化
    bool loaded() =>
        find.text('已处理').evaluate().isNotEmpty &&
        find.textContaining('换算').evaluate().isNotEmpty;
    for (var i = 0; i < 40 && !loaded(); i++) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 150)),
      );
      await tester.pump(const Duration(milliseconds: 50));
    }
    expect(loaded(), isTrue);
    await tester.pumpAndSettle();

    expect(find.text('已处理'), findsNWidgets(unhandled.length));

    await tester.tap(find.text('已处理').first);
    // 打孔、收起的动画在测试时钟里走完，然后才提交；真实请求需要真实时间，交替推进两边的时钟，
    // 直到这一行从列表移除（提交成功后才会移除）
    for (
      var i = 0;
      i < 150 && find.text('已处理').evaluate().length == unhandled.length;
      i++
    ) {
      await tester.pump(const Duration(milliseconds: 16));
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 40)),
      );
    }
    await tester.pumpAndSettle();
    expect(find.text('已处理'), findsNWidgets(unhandled.length - 1));
    // 服务端：恰好少了一条未处理提醒，就是页面上打孔的那条
    final after = (await tester.runAsync(unhandledIds))!;
    expect(after, hasLength(unhandled.length - 1));
    expect(unhandled.containsAll(after), isTrue);

    // 页面客户端的空闲连接在测试时钟里有 15 秒的关闭计时，卸载页面后把它走完
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 20));
  });
}
