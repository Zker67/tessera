// 资料线集成测试：真实服务端（临时 SQLite、随机端口），不 mock。
// 覆盖服务、账号、分类、标签、汇率的增删改查往返，以及资料页表单通过真实接口新建分类。
// 只用虚构数据。
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart' hide Page;
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/data/providers.dart';
import 'package:tessera_app/features/library/taxonomy_page.dart';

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
    api = await server.signIn(deviceName: '资料线测试设备');
  });

  tearDownAll(server.stop);

  test('服务：新建（分类、标签、链接字段）→ 编辑清空字段 → 归档 → 恢复 → 删除', () async {
    final cat = await api.createRecord(RecordType.categories, {
      'name': '虚构效率工具',
    }, idempotencyKey: newIdempotencyKey());
    final created = await api.createRecord(RecordType.services, {
      'name': '虚构 Inkwell',
      'category_id': cat.id,
      'description': '虚构的笔记服务',
      'website_url': 'https://inkwell.example.com',
      'pricing_url': 'https://inkwell.example.com/pricing',
      'tags': ['笔记', '写作'],
    }, idempotencyKey: newIdempotencyKey());
    expect(created.result, 'created');

    var svc = (await api.services()).singleWhere((s) => s.id == created.id);
    expect(svc.categoryId, cat.id);
    expect(svc.tags, containsAll(['笔记', '写作']));
    expect(svc.pricingUrl, 'https://inkwell.example.com/pricing');

    final updated = await api.updateRecord(
      RecordType.services,
      svc.id,
      version: svc.version,
      data: {
        'name': '虚构 Inkwell Plus',
        'pricing_url': null,
        'category_id': null,
        'tags': ['笔记'],
      },
    );
    svc = (await api.services()).singleWhere((s) => s.id == created.id);
    expect(svc.name, '虚构 Inkwell Plus');
    expect(svc.pricingUrl, isNull);
    expect(svc.categoryId, isNull);
    expect(svc.tags, ['笔记']);
    expect(svc.version, updated.version);

    // 旧版本号写入 → 版本冲突
    await expectLater(
      api.updateRecord(
        RecordType.services,
        svc.id,
        version: created.version!,
        data: {'notes': '过期的编辑'},
      ),
      throwsA(
        isA<ApiException>().having((e) => e.isVersionConflict, '冲突', isTrue),
      ),
    );

    final archived = await api.deleteRecord(
      RecordType.services,
      svc.id,
      version: svc.version,
      mode: DeleteMode.archive,
    );
    expect(archived.result, 'archived');
    expect((await api.services()).map((s) => s.id), isNot(contains(svc.id)));
    final withArchived = await api.services(includeArchived: true);
    expect(withArchived.singleWhere((s) => s.id == svc.id).archived, isTrue);

    final restored = await api.deleteRecord(
      RecordType.services,
      svc.id,
      version: archived.version!,
      mode: DeleteMode.restore,
    );
    expect(restored.result, 'restored');

    final deleted = await api.deleteRecord(
      RecordType.services,
      svc.id,
      version: restored.version!,
      mode: DeleteMode.delete,
    );
    expect(deleted.result, 'deleted');
    expect(
      (await api.services(includeArchived: true)).map((s) => s.id),
      isNot(contains(svc.id)),
    );
  });

  test('服务：有订阅时删除被拒绝，并列出依赖', () async {
    final svc = await api.createRecord(RecordType.services, {
      'name': '虚构 Orbit',
    }, idempotencyKey: newIdempotencyKey());
    await api.createRecord(RecordType.subscriptions, {
      'service_id': svc.id,
      'plan_name': '虚构月付',
      'usage_status': 'active',
    }, idempotencyKey: newIdempotencyKey());
    try {
      await api.deleteRecord(
        RecordType.services,
        svc.id,
        version: svc.version!,
        mode: DeleteMode.delete,
      );
      fail('有订阅的服务不应能删除');
    } on ApiException catch (e) {
      expect(e.code, 'dependency_conflict');
      final subs = e.dependencies.singleWhere(
        (d) => d['entity_type'] == 'subscriptions',
      );
      expect(subs['count'], 1);
    }
  });

  test('账号：新建 → 编辑 → 归档；按服务分组读取', () async {
    final svc = await api.createRecord(RecordType.services, {
      'name': '虚构 Pixa',
    }, idempotencyKey: newIdempotencyKey());
    final acc = await api.createRecord(RecordType.accounts, {
      'service_id': svc.id,
      'alias': '虚构个人号',
      'identifier_hint': 'p***@example.com',
    }, idempotencyKey: newIdempotencyKey());

    final edited = await api.updateRecord(
      RecordType.accounts,
      acc.id,
      version: acc.version!,
      data: {
        'alias': '虚构工作号',
        'workspace_name': '虚构团队',
        'identifier_hint': null,
      },
    );
    final list = await api.accounts(serviceId: svc.id);
    expect(list.single.alias, '虚构工作号');
    expect(list.single.workspaceName, '虚构团队');
    expect(list.single.identifierHint, isNull);

    // service_id 不可修改
    await expectLater(
      api.updateRecord(
        RecordType.accounts,
        acc.id,
        version: edited.version!,
        data: {'service_id': 'svc_other'},
      ),
      throwsA(isA<ApiException>()),
    );

    final archived = await api.deleteRecord(
      RecordType.accounts,
      acc.id,
      version: edited.version!,
      mode: DeleteMode.archive,
    );
    expect(archived.result, 'archived');
    expect(await api.accounts(serviceId: svc.id), isEmpty);
    final all = await api.accounts(serviceId: svc.id, includeArchived: true);
    expect(all.single.archived, isTrue);
  });

  test('分类：新建 → 编辑 → 删除后服务变为未分类', () async {
    final cat = await api.createRecord(RecordType.categories, {
      'name': '虚构影音',
    }, idempotencyKey: newIdempotencyKey());
    final svc = await api.createRecord(RecordType.services, {
      'name': '虚构 Reel',
      'category_id': cat.id,
    }, idempotencyKey: newIdempotencyKey());

    final edited = await api.updateRecord(
      RecordType.categories,
      cat.id,
      version: cat.version!,
      data: {'name': '虚构影音娱乐', 'description': '虚构说明'},
    );
    final c = (await api.categories()).singleWhere((x) => x.id == cat.id);
    expect(c.name, '虚构影音娱乐');
    expect(c.description, '虚构说明');

    await api.deleteRecord(
      RecordType.categories,
      cat.id,
      version: edited.version!,
      mode: DeleteMode.delete,
    );
    expect((await api.categories()).map((x) => x.id), isNot(contains(cat.id)));
    final s = (await api.services()).singleWhere((x) => x.id == svc.id);
    expect(s.categoryId, isNull);
  });

  test('标签：新建 → 重命名 → 删除', () async {
    final tag = await api.createRecord(RecordType.tags, {
      'name': '虚构标签甲',
    }, idempotencyKey: newIdempotencyKey());
    final renamed = await api.updateRecord(
      RecordType.tags,
      tag.id,
      version: tag.version!,
      data: {'name': '虚构标签乙'},
    );
    expect((await api.tags()).singleWhere((t) => t.id == tag.id).name, '虚构标签乙');
    await api.deleteRecord(
      RecordType.tags,
      tag.id,
      version: renamed.version!,
      mode: DeleteMode.delete,
    );
    expect((await api.tags()).map((t) => t.id), isNot(contains(tag.id)));
  });

  test('汇率：新建 → 编辑 → 删除；汇率必须大于 0', () async {
    final rate = await api.createRecord(RecordType.exchangeRates, {
      'base_currency': 'USD',
      'quote_currency': 'CNY',
      'rate': '7.12',
      'as_of': '2026-11-01',
      'source': '手动记录',
    }, idempotencyKey: newIdempotencyKey());
    final edited = await api.updateRecord(
      RecordType.exchangeRates,
      rate.id,
      version: rate.version!,
      data: {'rate': '7.2', 'source': '虚构银行牌价'},
    );
    final r = (await api.exchangeRates()).singleWhere((x) => x.id == rate.id);
    expect(double.parse(r.rate), 7.2);
    expect(r.source, '虚构银行牌价');

    await expectLater(
      api.createRecord(RecordType.exchangeRates, {
        'base_currency': 'USD',
        'quote_currency': 'EUR',
        'rate': '0',
        'as_of': '2026-11-01',
        'source': '手动记录',
      }),
      throwsA(isA<ApiException>().having((e) => e.isValidation, '校验', isTrue)),
    );

    await api.deleteRecord(
      RecordType.exchangeRates,
      rate.id,
      version: edited.version!,
      mode: DeleteMode.delete,
    );
    expect(
      (await api.exchangeRates()).map((x) => x.id),
      isNot(contains(rate.id)),
    );
  });

  testWidgets('分类与标签页：通过表单新建分类，写入真实服务端', (tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    // 页面用独立的客户端（测试时钟里发请求），校验用 api（真实时钟）
    final uiApi = (await tester.runAsync(
      () => server.signIn(deviceName: '资料页组件测试'),
    ))!;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [requireApiProvider.overrideWithValue(uiApi)],
        child: themed(const TaxonomyView()),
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

    await settleUntil(() => find.text('新建分类').evaluate().isNotEmpty);
    await tester.tap(find.widgetWithText(FButton, '新建分类'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(EditableText).first, '虚构表单分类');
    await tester.pump();
    await tester.tap(find.widgetWithText(FButton, '保存'));
    await settleUntil(
      () =>
          find.text('虚构表单分类').evaluate().length == 1 &&
          find.widgetWithText(FButton, '保存').evaluate().isEmpty,
    );

    final categories = (await tester.runAsync(api.categories))!;
    expect(categories.map((c) => c.name), contains('虚构表单分类'));
    expect(find.text('虚构表单分类'), findsOneWidget);
    // 等成功提示自动消失
    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();
  });
}
