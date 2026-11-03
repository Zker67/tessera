// 设置线部件：MCP 令牌明文只显示一次、吊销设备需要确认、偏好表单提交 PATCH。
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart' hide Page;
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/auth/auth.dart';
import 'package:tessera_app/auth/storage.dart';
import 'package:tessera_app/data/providers.dart';
import 'package:tessera_app/features/settings/settings_widgets.dart';

import 'helpers.dart';

typedef _Call = ({String method, String path, Object? data});

/// 按路径回放固定 JSON 并记录写请求，不访问网络。
class _FakeApi extends TesseraApi {
  _FakeApi() : super(baseUrl: 'http://fake.test', token: 'tsa_fake');

  final calls = <_Call>[];
  final tokens = <Map<String, Object?>>[];
  Map<String, Object?> settings = {
    'time_zone': 'Asia/Shanghai',
    'display_currency': null,
    'balance_stale_days': 30,
    'ntfy_configured': false,
  };

  static const plaintext = 'tsk_fictional_once_0123456789';

  @override
  Future<Object?> request(
    String method,
    String path, {
    Object? data,
    Map<String, Object?>? query,
    Map<String, String>? headers,
  }) async {
    if (method != 'GET') calls.add((method: method, path: path, data: data));
    switch ((method, path)) {
      case ('GET', '/api/tokens'):
        return tokens;
      case ('POST', '/api/tokens'):
        final body = data! as Map;
        final created = {
          'id': 'tok_1',
          'name': body['name'],
          'scope': body['scope'],
          'created_at': '2026-11-03T08:00:00Z',
        };
        tokens.add(created);
        return {...created, 'token': plaintext};
      case ('GET', '/api/app-devices'):
        return [
          {
            'id': 'dev_here',
            'name': '虚构笔记本',
            'platform': 'windows',
            'created_at': '2026-10-01T08:00:00Z',
            'last_used_at': '2026-11-03T08:00:00Z',
          },
          {
            'id': 'dev_phone',
            'name': '虚构手机',
            'platform': 'android',
            'created_at': '2026-10-02T08:00:00Z',
            'last_used_at': '2026-11-02T08:00:00Z',
          },
        ];
      case ('POST', '/api/app-devices/dev_phone/revoke'):
        return {
          'id': 'dev_phone',
          'name': '虚构手机',
          'platform': 'android',
          'created_at': '2026-10-02T08:00:00Z',
          'revoked_at': '2026-11-03T09:00:00Z',
        };
      case ('GET', '/api/settings'):
        return settings;
      case ('PATCH', '/api/settings'):
        settings = {...settings, ...(data! as Map<String, Object?>)};
        return settings;
    }
    return <String, Object?>{};
  }
}

Widget _app(_FakeApi api, Widget child) => ProviderScope(
  overrides: [
    requireApiProvider.overrideWithValue(api),
    authStoreProvider.overrideWithValue(
      MemoryAuthStore(
        const StoredAuth(
          serverUrl: 'http://fake.test',
          token: 'tsa_fake',
          deviceName: '虚构笔记本',
          deviceId: 'dev_here',
        ),
      ),
    ),
  ],
  child: themed(SingleChildScrollView(child: child)),
);

void _size(WidgetTester tester) {
  tester.view.physicalSize = const Size(1200, 900);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('新建 MCP 令牌：明文只在创建后显示一次，关闭后列表里不再出现', (tester) async {
    _size(tester);
    final api = _FakeApi();
    await tester.pumpWidget(_app(api, const TokensList()));
    await tester.pumpAndSettle();
    expect(find.text('还没有 MCP 令牌'), findsOneWidget);

    await tester.tap(find.text('新建'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(EditableText).first, '虚构 Agent');
    await tester.pumpAndSettle();
    await tester.tap(find.text('创建'));
    await tester.pumpAndSettle();

    expect(api.calls.single.path, '/api/tokens');
    expect(api.calls.single.data, {'name': '虚构 Agent', 'scope': 'read'});
    expect(find.text(_FakeApi.plaintext), findsOneWidget);
    expect(find.text('复制'), findsOneWidget);

    await tester.tap(find.text('完成'));
    await tester.pumpAndSettle();
    expect(find.text(_FakeApi.plaintext), findsNothing);
    expect(find.text('虚构 Agent'), findsOneWidget);
  });

  testWidgets('吊销其他设备要先确认；取消不发请求，确认后调用吊销接口', (tester) async {
    _size(tester);
    final api = _FakeApi();
    await tester.pumpWidget(_app(api, const DevicesList()));
    await tester.pumpAndSettle();
    expect(find.text('本机'), findsOneWidget);
    expect(find.text('虚构手机'), findsOneWidget);

    // 列表顺序：本机在前。第二个吊销按钮属于手机。
    final buttons = find.byIcon(FLucideIcons.ban);
    expect(buttons, findsNWidgets(2));

    await tester.tap(buttons.at(1));
    await tester.pumpAndSettle();
    expect(find.text('吊销"虚构手机"'), findsOneWidget);
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(api.calls, isEmpty);

    await tester.tap(buttons.at(1));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FButton, '吊销'));
    await tester.pumpAndSettle();
    expect(api.calls.single.method, 'POST');
    expect(api.calls.single.path, '/api/app-devices/dev_phone/revoke');
  });

  testWidgets('吊销本机的确认文案说明会退出登录', (tester) async {
    _size(tester);
    final api = _FakeApi();
    await tester.pumpWidget(_app(api, const DevicesList()));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(FLucideIcons.ban).first);
    await tester.pumpAndSettle();
    expect(find.text('吊销本机并退出'), findsOneWidget);
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(api.calls, isEmpty);
  });

  testWidgets('偏好表单：修改时区和余额过期天数后提交 PATCH /api/settings', (tester) async {
    _size(tester);
    final api = _FakeApi();
    await tester.pumpWidget(_app(api, const PreferencesPanel()));
    await tester.pumpAndSettle();
    expect(find.text('Asia/Shanghai'), findsOneWidget);
    expect(find.text('不换算'), findsOneWidget);

    await tester.tap(find.text('修改'));
    await tester.pumpAndSettle();
    final fields = find.byType(EditableText);
    await tester.enterText(fields.first, 'Europe/Paris');
    await tester.enterText(fields.last, '45');
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FButton, '保存'));
    await tester.pumpAndSettle();

    expect(api.calls.single.method, 'PATCH');
    // 只提交改动过的字段：展示币种没改，不应出现在 PATCH 里
    expect(api.calls.single.data, {
      'time_zone': 'Europe/Paris',
      'balance_stale_days': 45,
    });
    expect(find.text('Europe/Paris'), findsOneWidget);
    expect(find.text('45 天未更新'), findsOneWidget);
  });
}
