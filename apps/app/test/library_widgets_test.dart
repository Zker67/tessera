// 资料线部件：服务表格的筛选空态（清除筛选）、无数据空态保留表头、手机卡片。
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' hide Page;
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/data/providers.dart';
import 'package:tessera_app/features/library/services_page.dart';

import 'helpers.dart';

/// 只回放固定 JSON 的客户端，不访问网络。
class _FakeApi extends TesseraApi {
  _FakeApi(this.services)
    : super(baseUrl: 'http://fake.test', token: 'tsa_fake');

  final List<Map<String, Object?>> services;

  Map<String, Object?> _page(List<Object?> items) => {
    'items': items,
    'total': items.length,
    'has_more': false,
  };

  @override
  Future<Object?> request(
    String method,
    String path, {
    Object? data,
    Map<String, Object?>? query,
    Map<String, String>? headers,
  }) async => switch (path) {
    '/api/records/services' => _page(services),
    '/api/records/categories' => _page([
      {'id': 'cat_ai', 'version': 1, 'name': '虚构 AI 工具'},
    ]),
    '/api/subscriptions' => _page([]),
    _ => _page([]),
  };
}

Map<String, Object?> _service(String id, String name, {String? category}) => {
  'id': id,
  'version': 1,
  'name': name,
  'category_id': category,
  'tags': <String>[],
};

Widget _app(_FakeApi api, {Size? size}) => ProviderScope(
  overrides: [requireApiProvider.overrideWithValue(api)],
  child: themed(const ServicesView(), touch: size != null),
);

void _size(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('桌面：筛选无结果时居中显示"清除筛选"，点击后恢复', (tester) async {
    _size(tester, const Size(1200, 800));
    await tester.pumpWidget(
      _app(
        _FakeApi([
          _service('svc_lumen', '虚构 Lumen', category: 'cat_ai'),
          _service('svc_nest', '虚构 Cloudnest'),
        ]),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('虚构 Lumen'), findsOneWidget);
    expect(find.text('虚构 Cloudnest'), findsOneWidget);

    await tester.enterText(find.byType(EditableText).first, '不存在的服务');
    await tester.pumpAndSettle();
    expect(find.text('虚构 Lumen'), findsNothing);
    expect(find.text('清除筛选'), findsOneWidget);
    // 表头仍在
    expect(find.text('分类'), findsWidgets);

    await tester.tap(find.text('清除筛选'));
    await tester.pumpAndSettle();
    expect(find.text('虚构 Lumen'), findsOneWidget);
    expect(find.text('清除筛选'), findsNothing);
  });

  testWidgets('桌面：没有服务时显示空态和新建按钮，表头保留', (tester) async {
    _size(tester, const Size(1200, 800));
    await tester.pumpWidget(_app(_FakeApi(const [])));
    await tester.pumpAndSettle();
    expect(find.text('还没有服务'), findsOneWidget);
    expect(find.text('订阅'), findsWidgets);
    expect(find.text('清除筛选'), findsNothing);
  });

  testWidgets('手机：卡片列表，筛选为空时也能清除筛选', (tester) async {
    _size(tester, const Size(400, 800));
    await tester.pumpWidget(
      _app(
        _FakeApi([_service('svc_lumen', '虚构 Lumen')]),
        size: const Size(400, 800),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('虚构 Lumen'), findsOneWidget);

    await tester.enterText(find.byType(EditableText).first, 'zzz');
    await tester.pumpAndSettle();
    expect(find.text('清除筛选'), findsOneWidget);
    await tester.tap(find.text('清除筛选'));
    await tester.pumpAndSettle();
    expect(find.text('虚构 Lumen'), findsOneWidget);
  });
}
