// 代码审查修复的回归测试：连真实服务端（临时 SQLite + 随机端口），只用虚构数据。
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/auth/auth.dart';
import 'package:tessera_app/auth/storage.dart';
import 'package:tessera_app/features/subscriptions/subscription_actions.dart';
import 'package:tessera_app/util/format.dart';

import 'support/real_server.dart';

void main() {
  final server = RealServer();
  late TesseraApi api;
  final in20 = isoDate(DateTime.now().add(const Duration(days: 20)));

  setUpAll(() async {
    await server.start();
    api = await server.signIn(deviceName: '审查回归测试');
  });

  tearDownAll(server.stop);

  Map<String, dynamic> fields([Map<String, dynamic> extra = const {}]) => {
    'plan_name': 'Pro',
    'current_price_amount': '20.00',
    'current_price_currency': 'USD',
    'billing_cycle': 'monthly',
    'next_charge_at': in20,
    'auto_renew': 'on',
    'usage_status': 'active',
    ...extra,
  };

  test('#2 服务冲突：409 原样抛出，订阅不会被带着服务的版本号修改', () async {
    final d = SubscriptionDraft(serviceName: '虚构 Halo', fields: fields());
    final subId = await saveSubscription(api, d);
    final before = (await api.subscriptionDetail(subId)).subscription;
    final service = (await api.services()).firstWhere(
      (s) => s.id == before.serviceId,
    );

    // 别处先改了这个服务
    await api.updateRecord(
      RecordType.services,
      service.id,
      version: service.version,
      data: {'notes': '别处的修改'},
    );

    // 表单里拿的是旧的服务版本，用户改了标签和套餐
    final edit = SubscriptionDraft(
      serviceId: service.id,
      serviceVersion: service.version,
      originalTags: const [],
      tags: const ['虚构标签'],
      accountId: before.accountId,
      fields: {'plan_name': 'Team'},
    );
    await expectLater(
      saveSubscription(api, edit, existing: before),
      throwsA(
        isA<ApiException>().having(
          (e) => e.isVersionConflict,
          'conflict',
          isTrue,
        ),
      ),
    );
    final after = (await api.subscriptionDetail(subId)).subscription;
    expect(after.version, before.version, reason: '服务那一步冲突后，订阅不写入');
    expect(after.planName, 'Pro');
  });

  test('#10 首次保存失败后改了服务名：订阅挂到新名字的服务上', () async {
    final d = SubscriptionDraft(
      serviceName: '虚构 Claud',
      // 服务能建出来，订阅因周期无效被服务端拒绝
      fields: fields({'billing_cycle': 'not_a_cycle'}),
    );
    await expectLater(
      saveSubscription(api, d),
      throwsA(
        isA<ApiException>().having((e) => e.isValidation, 'validation', isTrue),
      ),
    );
    expect(d.serviceId, isNotNull, reason: '服务已经新建');

    // 用户改正服务名和周期后重试（同一份草稿）
    d.serviceName = '虚构 Claude';
    d.fields = fields();
    final subId = await saveSubscription(api, d);
    final s = (await api.subscriptionDetail(subId)).subscription;
    expect(s.serviceName, '虚构 Claude');
  });

  test('#4 新建表单没选使用状态和自动续费时，本地校验拦下，不发请求', () async {
    final d = SubscriptionDraft(
      serviceName: '虚构 Quiet',
      fields: fields({'auto_renew': null, 'usage_status': null}),
    );
    await expectLater(
      saveSubscription(api, d),
      throwsA(
        isA<ApiException>().having(
          (e) => e.fieldErrors.keys,
          'fields',
          containsAll(['auto_renew', 'usage_status']),
        ),
      ),
    );
    expect(d.serviceId, isNull, reason: '校验在新建服务之前，不留下孤立的服务');
    final names = (await api.services()).map((s) => s.name);
    expect(names, isNot(contains('虚构 Quiet')));
  });

  test('#12 更换服务器：吊销本机设备令牌，并清除保存的服务器地址', () async {
    final issued = await TesseraApi(baseUrl: server.baseUrl).issueAppToken(
      password: realServerPassword,
      deviceName: '待更换服务器的设备',
      platform: 'windows',
    );
    final container = ProviderContainer(
      overrides: [
        authStoreProvider.overrideWithValue(
          MemoryAuthStore(
            StoredAuth(
              serverUrl: server.baseUrl,
              token: issued.token,
              deviceName: issued.device.name,
              deviceId: issued.device.id,
            ),
          ),
        ),
      ],
    );
    addTearDown(container.dispose);
    await container.read(authProvider.future);

    await container.read(authProvider.notifier).resetServer();

    final stored = container.read(authProvider).value!;
    expect(stored.hasServer, isFalse);
    expect(stored.signedIn, isFalse);
    final devices = await api.appDevices();
    final device = devices.firstWhere((d) => d.id == issued.device.id);
    expect(device.revokedAt, isNotNull, reason: '不留下没人持有但仍有效的令牌');
    final session = await TesseraApi(
      baseUrl: server.baseUrl,
      token: issued.token,
    ).session();
    expect(session.authenticated, isFalse);
  });

  test('退出登录：吊销本机设备并清除令牌（不触发 provider 循环依赖）', () async {
    final issued = await TesseraApi(baseUrl: server.baseUrl).issueAppToken(
      password: realServerPassword,
      deviceName: '待退出的设备',
      platform: 'windows',
    );
    final container = ProviderContainer(
      overrides: [
        authStoreProvider.overrideWithValue(
          MemoryAuthStore(
            StoredAuth(
              serverUrl: server.baseUrl,
              token: issued.token,
              deviceName: issued.device.name,
              deviceId: issued.device.id,
            ),
          ),
        ),
      ],
    );
    addTearDown(container.dispose);
    await container.read(authProvider.future);

    await container.read(authProvider.notifier).signOut();

    final stored = container.read(authProvider).value!;
    expect(stored.signedIn, isFalse);
    expect(stored.hasServer, isTrue, reason: '退出登录保留服务器地址');
    final session = await TesseraApi(
      baseUrl: server.baseUrl,
      token: issued.token,
    ).session();
    expect(session.authenticated, isFalse);
  });
}
