// 设置线集成测试：真实服务端（临时 SQLite、随机端口），不 mock。
// 覆盖偏好读写与校验、MCP 令牌（含页面上只显示一次的明文）、吊销设备后 401、提醒规则、导出与备份。
// 只用虚构数据。
import 'dart:convert';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart' hide Page;
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/data/providers.dart';
import 'package:tessera_app/features/settings/settings_widgets.dart';

import 'helpers.dart';
import 'support/real_server.dart';

void main() {
  // 同一文件里有 testWidgets：测试绑定默认拦截全部 HTTP，这里连接本地真实服务端，取消拦截。
  TestWidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = null;

  final server = RealServer();
  late TesseraApi api;

  setUpAll(() async {
    await server.start();
    api = await server.signIn(deviceName: '设置线测试设备');
  });

  tearDownAll(server.stop);

  test('偏好：读取 → 修改时区、展示币种、余额过期天数 → 改回不换算；非法值带字段错误', () async {
    final s = await api.settings();
    expect(s.ntfyConfigured, isFalse);

    var updated = await api.updateSettings({
      'time_zone': 'Europe/Paris',
      'display_currency': 'EUR',
      'balance_stale_days': 45,
    });
    expect(updated.timeZone, 'Europe/Paris');
    expect(updated.displayCurrency, 'EUR');
    expect(updated.balanceStaleDays, 45);

    updated = await api.updateSettings({'display_currency': null});
    expect(updated.displayCurrency, isNull);
    expect((await api.settings()).displayCurrency, isNull);

    await expectLater(
      api.updateSettings({'balance_stale_days': 0}),
      throwsA(
        isA<ApiException>()
            .having((e) => e.isValidation, '校验', isTrue)
            .having(
              (e) => e.fieldErrors.keys,
              '字段',
              contains('balance_stale_days'),
            ),
      ),
    );
    await expectLater(
      api.updateSettings({'time_zone': 'Not/AZone'}),
      throwsA(isA<ApiException>().having((e) => e.isValidation, '校验', isTrue)),
    );
  });

  test('MCP 令牌：新建返回一次明文 → 列表不含明文 → 吊销', () async {
    final created = await api.createAccessToken(
      name: '虚构读写 Agent',
      scope: 'write',
    );
    expect(created.token, isNotEmpty);
    final listed = (await api.accessTokens()).singleWhere(
      (t) => t.id == created.id,
    );
    expect(listed.token, isNull);
    expect(listed.scope, 'write');
    final revoked = await api.revokeAccessToken(created.id);
    expect(revoked.revoked, isTrue);
    expect(
      (await api.accessTokens()).singleWhere((t) => t.id == created.id).revoked,
      isTrue,
    );
  });

  test('设备：吊销另一台设备后它的请求返回 401，并触发 onUnauthorized', () async {
    var unauthorized = 0;
    final other = await server.signIn(
      deviceName: '虚构旧手机',
      onUnauthorized: () => unauthorized++,
    );
    expect((await other.settings()).timeZone, isNotEmpty);

    final target = (await api.appDevices()).singleWhere(
      (d) => d.name == '虚构旧手机' && !d.revoked,
    );
    final revoked = await api.revokeAppDevice(target.id);
    expect(revoked.revoked, isTrue);

    await expectLater(
      other.settings(),
      throwsA(
        isA<ApiException>().having((e) => e.isUnauthorized, '401', isTrue),
      ),
    );
    expect(unauthorized, 1);
    // 本机不受影响
    expect((await api.settings()).timeZone, isNotEmpty);
  });

  test('全局提醒规则：新建 → 停用 → 删除', () async {
    final rule = await api.createRecord(RecordType.reminderRules, {
      'event_type': 'charge',
      'lead_days': 3,
      'channel': 'in_app',
      'enabled': true,
    }, idempotencyKey: newIdempotencyKey());
    var mine = (await api.reminderRules()).singleWhere((r) => r.id == rule.id);
    expect(mine.subscriptionId, isNull);
    expect(mine.leadDays, 3);

    final off = await api.updateRecord(
      RecordType.reminderRules,
      rule.id,
      version: rule.version!,
      data: {'enabled': false, 'lead_days': 7},
    );
    mine = (await api.reminderRules()).singleWhere((r) => r.id == rule.id);
    expect(mine.enabled, isFalse);
    expect(mine.leadDays, 7);

    await expectLater(
      api.createRecord(RecordType.reminderRules, {
        'event_type': 'charge',
        'lead_days': 400,
        'channel': 'in_app',
      }),
      throwsA(isA<ApiException>().having((e) => e.isValidation, '校验', isTrue)),
    );

    await api.deleteRecord(
      RecordType.reminderRules,
      rule.id,
      version: off.version!,
      mode: DeleteMode.delete,
    );
    expect(
      (await api.reminderRules()).map((r) => r.id),
      isNot(contains(rule.id)),
    );
  });

  test('导出：JSON 可解析且不含令牌；保存到指定文件夹', () async {
    await api.createRecord(RecordType.services, {
      'name': '虚构导出服务',
    }, idempotencyKey: newIdempotencyKey());
    final text = await api.exportJson();
    expect(text, contains('虚构导出服务'));
    expect(text, isNot(contains('tsa_')));
    expect(jsonDecode(text), isA<Map<String, dynamic>>());

    final dir = await Directory.systemTemp.createTemp('tessera-export-it-');
    addTearDown(() => dir.delete(recursive: true));
    final file = await saveExport(text, directory: dir);
    expect(file.path, startsWith(dir.path));
    expect(
      file.uri.pathSegments.last,
      matches(RegExp(r'^tessera-export-\d{8}-\d{6}\.json$')),
    );
    expect(await file.readAsString(), text);
  });

  test('备份：在服务器数据目录生成备份文件', () async {
    final b = await api.backup();
    expect(b.file, isNotEmpty);
  });

  testWidgets('令牌列表：页面上新建令牌 → 明文只显示一次 → 页面上吊销', (tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    // 页面用独立的客户端（测试时钟里发请求），校验用 api（真实时钟）
    final uiApi = (await tester.runAsync(
      () => server.signIn(deviceName: '令牌页组件测试'),
    ))!;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [requireApiProvider.overrideWithValue(uiApi)],
        child: themed(
          Builder(
            builder: (context) => Consumer(
              builder: (context, ref, _) => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  FButton(
                    onPress: () => createToken(context, ref),
                    child: const Text('页面新建'),
                  ),
                  const Expanded(
                    child: SingleChildScrollView(child: TokensList()),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    Future<void> settleUntil(bool Function() done) async {
      for (var i = 0; i < 60 && !done(); i++) {
        await tester.pump(const Duration(milliseconds: 16));
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 40)),
        );
      }
      await tester.pump(const Duration(milliseconds: 400));
    }

    await settleUntil(
      () => find.byType(SingleChildScrollView).evaluate().isNotEmpty,
    );
    await tester.tap(find.text('页面新建'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(EditableText).first, '虚构页面令牌');
    await tester.pump();
    await tester.tap(find.widgetWithText(FButton, '创建'));
    await settleUntil(() => find.text('令牌已创建').evaluate().isNotEmpty);

    final plaintext = tester
        .widget<SelectableText>(
          find.descendant(
            of: find.byKey(const ValueKey('token-plaintext')),
            matching: find.byType(SelectableText),
          ),
        )
        .data!;
    expect(plaintext, isNotEmpty);
    final tokens = (await tester.runAsync(api.accessTokens))!;
    final created = tokens.singleWhere((t) => t.name == '虚构页面令牌');
    expect(created.token, isNull);

    await tester.tap(find.widgetWithText(FButton, '完成'));
    await tester.pumpAndSettle();
    expect(find.text(plaintext), findsNothing);
    expect(find.text('虚构页面令牌'), findsOneWidget);

    await tester.tap(find.byIcon(FLucideIcons.ban));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FButton, '吊销'));
    await settleUntil(() => find.byIcon(FLucideIcons.ban).evaluate().isEmpty);

    final after = (await tester.runAsync(api.accessTokens))!;
    expect(after.singleWhere((t) => t.id == created.id).revoked, isTrue);
    // 等成功提示自动消失
    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();
  });
}
