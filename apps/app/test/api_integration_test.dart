// 连接真实服务端的集成测试：通过 App 的 TesseraApi 走一遍 App 令牌流程。
// 服务端启动方式见 support/real_server.dart。各接口的覆盖见 api_full_integration_test.dart。
import 'package:flutter_test/flutter_test.dart';
import 'package:tessera_app/api/client.dart';

import 'support/real_server.dart';

void main() {
  final server = RealServer();
  late String baseUrl;

  setUpAll(() async {
    await server.start();
    baseUrl = server.baseUrl;
  });

  tearDownAll(server.stop);

  test('health 可达且是 Tessera', () async {
    final health = await TesseraApi(baseUrl: baseUrl).health();
    expect(health.isTessera, isTrue);
  });

  test('密码错误返回 401 unauthorized', () async {
    final api = TesseraApi(baseUrl: baseUrl);
    await expectLater(
      api.issueAppToken(
        password: 'wrong-password',
        deviceName: '测试设备',
        platform: 'windows',
      ),
      throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)),
    );
  });

  test('换取 App 令牌 → 读写订阅 → 登出后令牌失效', () async {
    final issued = await TesseraApi(baseUrl: baseUrl).issueAppToken(
      password: realServerPassword,
      deviceName: '集成测试设备',
      platform: 'windows',
    );
    expect(issued.token, startsWith('tsa_'));
    expect(issued.device.name, '集成测试设备');
    expect(issued.device.platform, 'windows');
    expect(issued.device.revokedAt, isNull);

    var unauthorized = 0;
    final api = TesseraApi(
      baseUrl: baseUrl,
      token: issued.token,
      onUnauthorized: () => unauthorized++,
    );

    final session = await api.session();
    expect(session.authenticated, isTrue);
    expect(session.via, 'app');

    // 写请求不带 Origin，也不依赖 Cookie
    final service = await api.createRecord('services', {
      'name': '虚构服务 Northwind',
    });
    final sub = await api.createRecord('subscriptions', {
      'service_id': service.id,
      'plan_name': 'Pro',
      'usage_status': 'active',
      'auto_renew': 'on',
      'next_charge_at': '2099-01-15',
      'current_price_amount': '12.50',
      'current_price_currency': 'USD',
    }, idempotencyKey: 'app-it-sub-1');

    final page = await api.subscriptions();
    final mine = page.items.singleWhere((s) => s.id == sub.id);
    expect(mine.serviceName, '虚构服务 Northwind');
    expect(mine.planName, 'Pro');
    expect(mine.currentPriceAmount, '12.50');
    expect(mine.nextEvent?.eventType, 'charge');

    final devices = await api.appDevices();
    expect(devices.map((d) => d.id), contains(issued.device.id));

    await api.logout();
    await expectLater(
      api.subscriptions(),
      throwsA(
        isA<ApiException>().having(
          (e) => e.isUnauthorized,
          'unauthorized',
          isTrue,
        ),
      ),
    );
    expect(unauthorized, greaterThan(0));
  });

  test('MCP 令牌前缀不能访问 /api', () async {
    final api = TesseraApi(baseUrl: baseUrl, token: 'tsr_not-an-app-token');
    await expectLater(
      api.subscriptions(),
      throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)),
    );
  });
}
