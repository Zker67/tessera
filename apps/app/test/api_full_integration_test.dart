// 全接口集成测试：真实服务端（临时数据目录、随机端口）+ App 的 TesseraApi。
// 按一个虚构用户的使用流程覆盖 apps/server 的每个 /api 接口；只用虚构数据。
//
// 命名约定：`<接口或领域>：<行为>`，失败时能直接看出是哪个接口。
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:tessera_app/api/client.dart';

import 'support/real_server.dart';

String _isoDay(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

void main() {
  final server = RealServer(
    // 提醒调度每 300ms 跑一次，测试里才能很快看到提醒任务
    env: const {'TESSERA_SCHEDULER_INTERVAL_MS': '300'},
  );
  late TesseraApi api;
  final today = DateTime.now();
  final in5 = _isoDay(today.add(const Duration(days: 5)));
  final in20 = _isoDay(today.add(const Duration(days: 20)));

  // 流程中逐步创建的记录
  late String categoryId;
  late String serviceId;
  late String accountId;
  late String subId;
  late int subVersion;
  late String entitlementId;

  setUpAll(() async {
    await server.start();
    api = await server.signIn(deviceName: '全接口测试设备');
  });

  tearDownAll(server.stop);

  test('meta：枚举、约定和实体元数据', () async {
    final meta = await api.meta();
    expect(meta.enums['usage_status'], contains('active'));
    expect(meta.entityTypes.map((e) => e['type']), contains('subscriptions'));

    final sub = await api.entityMeta(RecordType.subscriptions);
    expect(sub.type, 'subscriptions');
    expect(sub.idPrefix, 'sub_');
    expect(sub.requiredFields, contains('service_id'));
  });

  test('records：创建分类、服务（含标签）、账号', () async {
    final cat = await api.createRecord(RecordType.categories, {
      'name': '虚构开发工具',
    });
    expect(cat.result, 'created');
    categoryId = cat.id;

    final svc = await api.createRecord(RecordType.services, {
      'name': '虚构服务 Lumen AI',
      'category_id': categoryId,
      'description': '写作与编程助手（虚构）',
      'website_url': 'https://lumen.example.com',
      'tags': ['写作', '编程'],
    });
    serviceId = svc.id;

    final services = await api.services();
    final mine = services.singleWhere((s) => s.id == serviceId);
    expect(mine.tags, ['写作', '编程']..sort());
    expect(mine.categoryId, categoryId);

    final tags = await api.tags();
    expect(tags.map((t) => t.name), containsAll(['写作', '编程']));
    expect((await api.categories()).map((c) => c.id), contains(categoryId));

    final acc = await api.createRecord(RecordType.accounts, {
      'service_id': serviceId,
      'alias': '工作账号',
      'identifier_hint': 'a***@example.com',
    });
    accountId = acc.id;
    final accounts = await api.accounts(serviceId: serviceId);
    expect(accounts.single.alias, '工作账号');
  });

  test('records：创建订阅；幂等键重放返回第一次的结果', () async {
    final data = {
      'service_id': serviceId,
      'account_id': accountId,
      'plan_name': 'Pro',
      'usage_status': 'active',
      'auto_renew': 'on',
      'next_charge_at': in5,
      'billing_cycle': 'monthly',
      'current_price_amount': '20.00',
      'current_price_currency': 'USD',
    };
    final first = await api.createRecord(
      RecordType.subscriptions,
      data,
      idempotencyKey: 'full-it-sub-1',
    );
    final again = await api.createRecord(
      RecordType.subscriptions,
      data,
      idempotencyKey: 'full-it-sub-1',
    );
    expect(again.id, first.id);
    expect(again.replayed, isTrue);
    subId = first.id;
    subVersion = first.version!;

    final all = await api.allSubscriptions();
    expect(all.where((s) => s.id == subId), hasLength(1));
  });

  test('records：getRecord 与 updateRecord；旧版本号返回 version_conflict', () async {
    final raw = await api.getRecord(RecordType.subscriptions, subId);
    expect(raw['plan_name'], 'Pro');

    final updated = await api.updateRecord(
      RecordType.subscriptions,
      subId,
      version: subVersion,
      data: {'notes': '虚构备注'},
    );
    expect(updated.result, 'updated');
    expect(updated.changedFields, contains('notes'));
    final stale = subVersion;
    subVersion = updated.version!;

    try {
      await api.updateRecord(
        RecordType.subscriptions,
        subId,
        version: stale,
        data: {'notes': '会冲突'},
      );
      fail('应当返回版本冲突');
    } on ApiException catch (e) {
      expect(e.isVersionConflict, isTrue);
      expect(e.status, 409);
      expect(e.current?['notes'], '虚构备注');
      expect(e.current?['version'], subVersion);
    }
  });

  test('records：校验失败带字段错误', () async {
    try {
      await api.createRecord(RecordType.payments, {
        'subscription_id': subId,
        'amount': '1.1234567',
        'currency': 'USD',
      });
      fail('应当校验失败');
    } on ApiException catch (e) {
      expect(e.isValidation, isTrue);
      expect(e.fieldErrors.keys, contains('amount'));
    }
  });

  test('records：权益、批次、付款、用途、链接、提醒规则、汇率', () async {
    final ent = await api.createRecord(RecordType.entitlements, {
      'subscription_id': subId,
      'name': '月度额度',
      'kind': 'periodic',
      'unit': '次',
      'grant_amount': 500,
      'refresh_method': 'subscription_cycle',
    });
    entitlementId = ent.id;
    expect((await api.entitlements(subId)).single.grantAmount, 500);

    await api.createRecord(RecordType.creditBatches, {
      'entitlement_id': entitlementId,
      'label': '赠送额度',
      'granted_amount': 100,
      'remaining_amount': 40,
      'expires_at': in20,
    });
    expect(
      (await api.creditBatches(entitlementId)).single.raw['label'],
      '赠送额度',
    );

    await api.createRecord(RecordType.payments, {
      'subscription_id': subId,
      'kind': 'payment',
      'amount': '20.00',
      'currency': 'USD',
      'paid_at': _isoDay(today.subtract(const Duration(days: 25))),
      'confirmation': 'user_confirmed',
    });
    final payments = await api.payments(subId);
    expect(payments.single.amount, '20.00');
    expect(payments.single.currency, 'USD');

    await api.createRecord(RecordType.useCases, {
      'service_id': serviceId,
      'title': '润色长文',
    });
    expect((await api.useCases(serviceId)).single.raw['title'], '润色长文');

    await api.createRecord(RecordType.links, {
      'service_id': serviceId,
      'kind': 'manage',
      'label': '账单设置',
      'url': 'https://lumen.example.com/billing',
    });
    await api.createRecord(RecordType.links, {
      'service_id': serviceId,
      'subscription_id': subId,
      'kind': 'manage',
      'label': '这个订阅的账单',
      'url': 'https://lumen.example.com/billing/pro',
    });
    expect(await api.linkRecords(serviceId), hasLength(2));

    final rule = await api.createRecord(RecordType.reminderRules, {
      'subscription_id': subId,
      'event_type': 'charge',
      'lead_days': 7,
      'channel': 'in_app',
    });
    final rules = await api.reminderRules(subscriptionId: subId);
    expect(rules.map((r) => r.id), contains(rule.id));

    await api.createRecord(RecordType.exchangeRates, {
      'base_currency': 'USD',
      'quote_currency': 'CNY',
      'rate': '7.11',
      'as_of': _isoDay(today),
      'source': '手动录入（虚构）',
    });
    expect((await api.exchangeRates()).single.raw['rate'], '7.11');
  });

  test('balances：追加观测；旧观测不覆盖最新值', () async {
    final now = await api.recordBalance(
      entitlementId: entitlementId,
      value: 320,
      observedAt: _isoDay(today),
      valueKind: 'measured',
      sourceNote: '控制台截图（虚构）',
    );
    expect(now.isLatest, isTrue);
    expect(now.current?.value, 320);

    final older = await api.recordBalance(
      entitlementId: entitlementId,
      value: 450,
      observedAt: _isoDay(today.subtract(const Duration(days: 3))),
    );
    expect(older.isLatest, isFalse);
    expect(older.current?.value, 320);

    final views = await api.balances(subscriptionId: subId);
    expect(views.single.latest?.value, 320);
    expect(views.single.observationCount, 2);
    final byEnt = await api.balances(entitlementId: entitlementId);
    expect(byEnt.single.entitlement.id, entitlementId);
  });

  test('subscriptions：列表筛选、排序和详情聚合', () async {
    final page = await api.subscriptions(
      const SubscriptionQuery(q: 'Lumen', usageStatus: 'active'),
    );
    final view = page.items.singleWhere((s) => s.id == subId);
    expect(view.serviceName, '虚构服务 Lumen AI');
    expect(view.nextEvent?.eventType, 'charge');

    final detail = await api.subscriptionDetail(subId);
    expect(detail.subscription.id, subId);
    expect(detail.entitlements.single.batches, hasLength(1));
    expect(detail.payments, hasLength(1));
    expect(detail.useCases, hasLength(1));
    // 订阅专属入口覆盖服务级同类入口
    expect(detail.linkOf('manage')?.label, '这个订阅的账单');
    expect(detail.reminderRules, isNotEmpty);
    expect(detail.history, isNotEmpty);
  });

  test('links：有订阅时专属入口优先', () async {
    final service = await api.links(serviceId: serviceId);
    expect(service.links.map((l) => l.label), contains('账单设置'));
    final sub = await api.links(subscriptionId: subId);
    final manage = sub.links.where((l) => l.kind == 'manage').toList();
    expect(manage.single.label, '这个订阅的账单');
  });

  test('search/services：按用途找到服务', () async {
    final page = await api.searchServices(q: '润色');
    final hit = page.items.singleWhere((r) => r.serviceId == serviceId);
    expect(hit.serviceName, '虚构服务 Lumen AI');
    final byTag = await api.searchServices(tag: '编程');
    expect(byTag.items.map((r) => r.serviceId), contains(serviceId));
  });

  test('upcoming：5 天后的扣费出现在近期事件里', () async {
    final summary = await api.upcoming(days: 30);
    expect(summary.windowDays, 30);
    final event = summary.events.firstWhere((e) => e.subscriptionId == subId);
    expect(event.eventType, 'charge');
    expect(event.daysLeft, 5);
  });

  test('spending：按币种分开汇总，并按汇率换算', () async {
    final s = await api.spending(const SpendingQuery(displayCurrency: 'CNY'));
    final usd = s.actualTotals.singleWhere((t) => t.currency == 'USD');
    expect(usd.amount, '20.00');
    expect(s.monthlyConverted?.currency, 'CNY');
    expect(s.monthlyConverted?.amount, '142.20');

    final raw = await api.spending(const SpendingQuery(noConversion: true));
    expect(raw.monthlyConverted, isNull);
  });

  test('renewal：记录关闭续费，不声称已向服务商取消', () async {
    final current = await api.getRecord(RecordType.subscriptions, subId);
    final r = await api.setRenewal(
      subId,
      autoRenew: 'off',
      version: current['version'] as int,
      note: '已在服务商后台关闭（虚构）',
      idempotencyKey: 'full-it-renew-1',
    );
    expect(r.vendorActionPerformed, isFalse);
    expect(r.write.changedFields, contains('auto_renew'));
    final view = (await api.allSubscriptions()).singleWhere(
      (s) => s.id == subId,
    );
    expect(view.autoRenew, 'off');
  });

  test('reminder-jobs：调度生成站内提醒 → 确认；ntfy 失败 → 重试', () async {
    // 关闭续费后扣费提醒会取消；新建一个有到期日的订阅来产生提醒
    final sub = await api.createRecord(RecordType.subscriptions, {
      'service_id': serviceId,
      'plan_name': 'Team（虚构）',
      'usage_status': 'active',
      'auto_renew': 'off',
      'end_at': in5,
    });
    await api.createRecord(RecordType.reminderRules, {
      'subscription_id': sub.id,
      'event_type': 'expiry',
      'lead_days': 10,
      'channel': 'in_app',
    });
    await api.createRecord(RecordType.reminderRules, {
      'subscription_id': sub.id,
      'event_type': 'expiry',
      'lead_days': 9,
      'channel': 'ntfy',
    });

    late List<ReminderJob> jobs;
    final deadline = DateTime.now().add(const Duration(seconds: 15));
    while (true) {
      jobs = (await api.reminderJobs(ReminderJobQuery(subscriptionId: sub.id)))
          .items;
      final settled =
          jobs.any((j) => j.channel == 'in_app' && j.status == 'sent') &&
          jobs.any((j) => j.channel == 'ntfy' && j.status == 'failed');
      if (settled) break;
      if (DateTime.now().isAfter(deadline)) {
        fail('提醒任务没有在 15 秒内送达/失败：${jobs.map((j) => j.raw)}\n${server.log}');
      }
      await Future<void>.delayed(const Duration(milliseconds: 300));
    }

    final unhandled = await api.reminderJobs(ReminderJobQuery.unhandledInApp);
    final inApp = unhandled.items.firstWhere((j) => j.subscriptionId == sub.id);
    final acked = await api.acknowledgeReminderJob(inApp.id);
    expect(acked.acknowledged, isTrue);
    final after = await api.reminderJobs(ReminderJobQuery.unhandledInApp);
    expect(after.items.map((j) => j.id), isNot(contains(inApp.id)));

    final failed = jobs.firstWhere((j) => j.channel == 'ntfy');
    final retried = await api.retryReminderJob(failed.id);
    expect(retried.attempts, 0);

    // 只有失败的任务能重试
    await expectLater(
      api.retryReminderJob(acked.id),
      throwsA(
        isA<ApiException>().having((e) => e.isValidation, 'validation', isTrue),
      ),
    );
  });

  test('records：归档 → 恢复 → 删除；有依赖时拒绝删除', () async {
    final svc = await api.getRecord(RecordType.services, serviceId);
    try {
      await api.deleteRecord(
        RecordType.services,
        serviceId,
        version: svc['version'] as int,
        mode: DeleteMode.delete,
      );
      fail('有订阅的服务不应能删除');
    } on ApiException catch (e) {
      expect(e.code, 'dependency_conflict');
      expect(
        e.dependencies.map((d) => d['entity_type']),
        contains('subscriptions'),
      );
    }

    final cur = await api.getRecord(RecordType.subscriptions, subId);
    final archived = await api.deleteRecord(
      RecordType.subscriptions,
      subId,
      version: cur['version'] as int,
      mode: DeleteMode.archive,
    );
    expect(archived.result, 'archived');
    expect(
      (await api.allSubscriptions()).map((s) => s.id),
      isNot(contains(subId)),
    );
    expect(
      (await api.allSubscriptions(
        const SubscriptionQuery(includeArchived: true),
      )).map((s) => s.id),
      contains(subId),
    );

    final restored = await api.deleteRecord(
      RecordType.subscriptions,
      subId,
      version: archived.version!,
      mode: DeleteMode.restore,
    );
    expect(restored.result, 'restored');

    final tmp = await api.createRecord(RecordType.tags, {'name': '临时标签'});
    final deleted = await api.deleteRecord(
      RecordType.tags,
      tmp.id,
      version: tmp.version!,
    );
    expect(deleted.result, 'deleted');
    expect((await api.tags()).map((t) => t.id), isNot(contains(tmp.id)));
  });

  test('settings：读取与修改', () async {
    final s = await api.settings();
    expect(s.timeZone, isNotEmpty);
    expect(s.ntfyConfigured, isFalse);
    final updated = await api.updateSettings({
      'display_currency': 'CNY',
      'balance_stale_days': 21,
    });
    expect(updated.displayCurrency, 'CNY');
    expect(updated.balanceStaleDays, 21);
  });

  test('tokens：创建 MCP 令牌只返回一次明文，吊销后标记', () async {
    final created = await api.createAccessToken(
      name: '虚构 MCP 客户端',
      scope: 'read',
    );
    expect(created.token, isNotNull);
    final list = await api.accessTokens();
    final listed = list.singleWhere((t) => t.id == created.id);
    expect(listed.token, isNull);
    expect(listed.scope, 'read');
    final revoked = await api.revokeAccessToken(created.id);
    expect(revoked.revoked, isTrue);
  });

  test('app-devices：列出并吊销另一台设备', () async {
    final other = await server.signIn(deviceName: '另一台虚构手机');
    final session = await other.session();
    expect(session.authenticated, isTrue);
    final devices = await api.appDevices();
    final target = devices.singleWhere((d) => d.name == '另一台虚构手机');
    final revoked = await api.revokeAppDevice(target.id);
    expect(revoked.revokedAt, isNotNull);
    // 吊销后会话不再有效，受保护接口返回 401
    expect((await other.session()).authenticated, isFalse);
    await expectLater(
      other.settings(),
      throwsA(
        isA<ApiException>().having((e) => e.isUnauthorized, '401', isTrue),
      ),
    );
  });

  test('audit：按实体查询变更历史', () async {
    final entries = await api.auditLog(
      entityType: RecordType.subscriptions,
      entityId: subId,
    );
    expect(entries, isNotEmpty);
    expect(entries.map((e) => e.raw['action']), contains('create'));
  });

  test('export：导出全部业务数据，不含令牌', () async {
    final text = await api.exportJson();
    final data = jsonDecode(text) as Map<String, dynamic>;
    final body = data['data'] as Map<String, dynamic>? ?? data;
    expect(body.keys, containsAll(['services', 'subscriptions', 'payments']));
    expect(text, isNot(contains('tsa_')));
  });

  test('backup：在服务器数据目录生成备份', () async {
    final b = await api.backup();
    expect(b.file, isNotEmpty);
  });
}
