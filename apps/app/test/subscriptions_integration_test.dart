// 订阅线集成测试：真实服务端（临时 SQLite + 随机端口）+ 界面实际调用的写函数（subscription_actions.dart）。
// 流程：新建订阅（连同新服务、新账号）→ 编辑 → 版本冲突（不覆盖别人的修改） → 记录余额 → 记付款
// → 加入口 → 关闭续费 → 归档 → 恢复 → 删除。只用虚构数据。
import 'package:flutter_test/flutter_test.dart';
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/api/json.dart' show jInt;
import 'package:tessera_app/features/subscriptions/subscription_actions.dart';
import 'package:tessera_app/util/format.dart';

import 'support/real_server.dart';

void main() {
  final server = RealServer();
  late TesseraApi api;
  final in20 = isoDate(DateTime.now().add(const Duration(days: 20)));

  late String subId;
  late String serviceId;
  late SubscriptionDraft createDraft;

  setUpAll(() async {
    await server.start();
    api = await server.signIn(deviceName: '订阅线测试设备');
  });

  tearDownAll(server.stop);

  Future<SubscriptionView> view() async =>
      (await api.subscriptionDetail(subId)).subscription;

  test('新建：服务名不存在时一并新建服务和账号；重试不重复新建', () async {
    createDraft = SubscriptionDraft(
      serviceName: '虚构 Nimbus',
      newAccountAlias: '虚构 工作号',
      fields: {
        'plan_name': 'Pro',
        'current_price_amount': '20.00',
        'current_price_currency': 'USD',
        'billing_cycle': 'monthly',
        'next_charge_at': in20,
        'auto_renew': 'on',
        'usage_status': 'active',
        'notes': '',
      },
    );
    subId = await saveSubscription(api, createDraft);
    serviceId = createDraft.serviceId!;

    final s = await view();
    expect(s.serviceName, '虚构 Nimbus');
    expect(s.planName, 'Pro');
    expect(s.account?.alias, '虚构 工作号');
    expect(s.currentPriceAmount, isNotNull);
    expect(s.currentPriceCurrency, 'USD');
    expect(s.nextChargeAt, in20);
    expect(s.notes, isNull, reason: '空字符串不提交');

    // 同一份草稿再保存一次（模拟网络失败后重试）：复用已建的服务、账号和幂等键
    final again = await saveSubscription(api, createDraft);
    expect(again, subId);
    final services = await api.services();
    expect(services.where((x) => x.name == '虚构 Nimbus'), hasLength(1));
    final accounts = await api.accounts(serviceId: serviceId);
    expect(accounts, hasLength(1));
  });

  test('新建：没有服务时本地校验失败，不发请求', () async {
    final d = SubscriptionDraft(fields: {'plan_name': 'X'});
    expect(
      () => saveSubscription(api, d),
      throwsA(
        isA<ApiException>()
            .having((e) => e.isValidation, 'isValidation', isTrue)
            .having(
              (e) => e.fieldErrors['service_id'],
              'service_id',
              isNotNull,
            ),
      ),
    );
  });

  test('编辑：只提交改动的字段，版本递增', () async {
    final before = await view();
    final d = SubscriptionDraft(
      serviceId: serviceId,
      accountId: before.accountId,
      fields: {...before.raw, 'plan_name': 'Pro Max'}
        ..removeWhere(
          (k, _) =>
              !const {'plan_name', 'current_price_amount', 'notes'}.contains(k),
        ),
    );
    await saveSubscription(api, d, existing: before);
    final after = await view();
    expect(after.planName, 'Pro Max');
    expect(after.version, before.version + 1);
    expect(after.currentPriceAmount, before.currentPriceAmount);
  });

  test('版本冲突：旧数据提交得到 409；重试也不会用旧值覆盖别人的修改；基于刷新后的数据再保存才成功', () async {
    final stale = await view();
    // 别处先改了备注
    await api.updateRecord(
      RecordType.subscriptions,
      subId,
      version: stale.version,
      data: {'notes': '别处的修改'},
    );

    // 打开表单时读到的是旧数据，用户也改了同一个字段
    final d = SubscriptionDraft(
      serviceId: serviceId,
      accountId: stale.accountId,
      fields: {'plan_name': 'Team', 'notes': 'App 里的修改'},
    );
    ApiException? conflict;
    try {
      await saveSubscription(api, d, existing: stale);
    } on ApiException catch (e) {
      conflict = e;
    }
    expect(conflict, isNotNull);
    expect(conflict!.isVersionConflict, isTrue);
    expect(jInt(conflict.current?['version']), stale.version + 1);

    // 同一份旧基准再保存：仍然 409，不会悄悄覆盖
    await expectLater(
      saveSubscription(api, d, existing: stale),
      throwsA(
        isA<ApiException>().having(
          (e) => e.isVersionConflict,
          'conflict',
          isTrue,
        ),
      ),
    );
    expect((await view()).notes, '别处的修改');

    // 界面在冲突后刷新、关闭表单；用户在最新数据上重新编辑（只改套餐）
    final fresh = await view();
    final d2 = SubscriptionDraft(
      serviceId: serviceId,
      accountId: fresh.accountId,
      fields: {'plan_name': 'Team', 'notes': fresh.notes},
    );
    await saveSubscription(api, d2, existing: fresh);
    final after = await view();
    expect(after.planName, 'Team');
    expect(after.notes, '别处的修改');
  });

  test('权益与余额：新建权益，记录余额（value_kind、observed_at）', () async {
    final ent = await saveRecord(api, RecordType.entitlements, {
      'subscription_id': subId,
      'name': '高级消息',
      'kind': 'periodic',
      'grant_amount': 500,
      'unit': '条',
    }, idempotencyKey: newIdempotencyKey());
    expect(ent, isNotNull);

    final observedAt = nowLocal();
    final r = await recordBalanceFor(
      api,
      entitlementId: ent!.id,
      value: 120,
      observedAt: observedAt,
      valueKind: 'measured',
      idempotencyKey: newIdempotencyKey(),
    );
    expect(r.isLatest, isTrue);

    final detail = await api.subscriptionDetail(subId);
    final b = detail.entitlements.single;
    expect(b.entitlement.name, '高级消息');
    expect(b.latest?.value, 120);
    expect(b.latest?.valueKind, 'measured');
    expect(b.latest?.observedAt, startsWith(observedAt.substring(0, 10)));

    // 批次：新建后出现在余额视图里，删除后消失
    final batch = await saveRecord(api, RecordType.creditBatches, {
      'entitlement_id': ent.id,
      'label': '赠送包',
      'granted_amount': 100,
      'remaining_amount': 80,
      'expires_at': in20,
    }, idempotencyKey: newIdempotencyKey());
    var d2 = await api.subscriptionDetail(subId);
    expect(d2.entitlements.single.batches.single.label, '赠送包');
    await deleteChild(
      api,
      RecordType.creditBatches,
      d2.entitlements.single.batches.single,
    );
    d2 = await api.subscriptionDetail(subId);
    expect(d2.entitlements.single.batches, isEmpty);
    expect(batch!.id, isNotEmpty);
  });

  test('付款：记录一笔付款，编辑只提交改动字段', () async {
    await saveRecord(api, RecordType.payments, {
      'subscription_id': subId,
      'kind': 'payment',
      'amount': '20.00',
      'currency': 'USD',
      'paid_at': isoDate(DateTime.now()),
      'coverage_start': isoDate(DateTime.now()),
      'coverage_end': in20,
      'confirmation': 'user_confirmed',
    }, idempotencyKey: newIdempotencyKey());
    var detail = await api.subscriptionDetail(subId);
    final p = detail.payments.single;
    expect(p.currency, 'USD');
    expect(p.coverageEnd, in20);

    final r = await saveRecord(api, RecordType.payments, {
      ...p.raw,
      'notes': '发票已存档',
    }, existing: p);
    expect(r?.changedFields, contains('notes'));
    detail = await api.subscriptionDetail(subId);
    expect(detail.payments.single.notes, '发票已存档');

    // 没改任何字段：不发请求
    final none = await saveRecord(api, RecordType.payments, {
      ...detail.payments.single.raw,
    }, existing: detail.payments.single);
    expect(none, isNull);
  });

  test('入口：本订阅专属的取消入口出现在常用操作里', () async {
    await saveRecord(api, RecordType.links, {
      'service_id': serviceId,
      'subscription_id': subId,
      'kind': 'cancel',
      'label': '取消订阅',
      'url': 'https://nimbus.example.invalid/cancel',
    }, idempotencyKey: newIdempotencyKey());
    final detail = await api.subscriptionDetail(subId);
    final cancel = detail.linkOf('cancel');
    expect(cancel, isNotNull);
    expect(cancel!.url, 'https://nimbus.example.invalid/cancel');
    expect(cancel.scope, 'subscription');
    expect(detail.linkOf('manage'), isNull, reason: '没有记录的入口在界面上置灰');
  });

  test('关闭续费：只改本系统记录，服务端声明未向供应商执行操作', () async {
    final s = await view();
    final r = await closeRenewal(api, s);
    expect(r.vendorActionPerformed, isFalse);
    final after = await view();
    expect(after.autoRenew, 'off');
    expect(after.autoRenewCheckedAt, isoDate(today()));
  });

  test('归档 → 默认列表不含它；恢复 → 回到列表', () async {
    await archiveSubscription(api, await view());
    var s = await view();
    expect(s.archived, isTrue);
    var list = await api.allSubscriptions(const SubscriptionQuery());
    expect(list.where((x) => x.id == subId), isEmpty);
    list = await api.allSubscriptions(
      const SubscriptionQuery(includeArchived: true),
    );
    expect(list.where((x) => x.id == subId), hasLength(1));

    await restoreSubscription(api, s);
    s = await view();
    expect(s.archived, isFalse);
    list = await api.allSubscriptions(const SubscriptionQuery());
    expect(list.where((x) => x.id == subId), hasLength(1));
  });

  test('搜索：q 匹配名称；需核对筛选走 needs_attention', () async {
    final hit = await api.allSubscriptions(
      const SubscriptionQuery(q: 'nimbus'),
    );
    expect(hit.map((x) => x.id), contains(subId));
    final miss = await api.allSubscriptions(
      const SubscriptionQuery(q: '不存在的名字'),
    );
    expect(miss, isEmpty);
    final review = await api.allSubscriptions(
      const SubscriptionQuery(needsAttention: true),
    );
    expect(review.every((x) => x.attention.isNotEmpty), isTrue);
  });

  test('删除：连同它的权益、付款、入口一起删除，之后详情 404', () async {
    final r = await deleteSubscription(api, await view());
    expect(r.result, 'deleted');
    await expectLater(
      api.subscriptionDetail(subId),
      throwsA(isA<ApiException>().having((e) => e.code, 'code', 'not_found')),
    );
  });
}
