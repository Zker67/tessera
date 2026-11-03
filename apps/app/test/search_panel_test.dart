// 全局搜索面板：分组结果、↑↓ 选择（循环）、回车打开、无结果一行提示。
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart' hide Page;
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/data/providers.dart';
import 'package:tessera_app/features/search/search_overlay.dart';
import 'package:tessera_app/theme/theme.dart';

class _FakeApi extends TesseraApi {
  _FakeApi() : super(baseUrl: 'http://fake.test', token: 'tsa_fake');

  final queries = <String>[];

  Map<String, Object?> _sub(String id, String title) => {
    'id': id,
    'version': 1,
    'title': title,
    'usage_status': 'active',
    'availability': 'available',
    'service': {'id': 'svc_$id', 'name': title},
    'attention': <Object>[],
    'monthly_equivalent': {
      'amount': null,
      'currency': null,
      'basis': 'unknown',
    },
    'dates': <String, Object>{},
  };

  @override
  Future<Object?> request(
    String method,
    String path, {
    Object? data,
    Map<String, Object?>? query,
    Map<String, String>? headers,
  }) async {
    final q = '${query?['q'] ?? ''}';
    queries.add('$path?$q');
    final hit = q.contains('虚构');
    return switch (path) {
      '/api/subscriptions' => {
        'items': hit
            ? [_sub('sub_lumen', '虚构 Lumen Pro'), _sub('sub_pixa', '虚构 Pixa')]
            : <Object>[],
        'total': hit ? 2 : 0,
        'has_more': false,
      },
      '/api/search/services' => {
        'items': hit
            ? [
                {
                  'service': {
                    'id': 'svc_nest',
                    'name': '虚构 Cloudnest',
                    'tags': <String>[],
                  },
                  'matched_use_cases': <Object>[],
                  'subscriptions': <Object>[],
                  'feature_links': <Object>[],
                },
              ]
            : <Object>[],
        'total': hit ? 1 : 0,
        'has_more': false,
      },
      _ => <String, Object?>{},
    };
  }
}

Widget _app(_FakeApi api) {
  final forui = foruiTheme(brightness: Brightness.light, touch: false);
  final router = GoRouter(
    routes: [
      GoRoute(
        path: '/',
        builder: (_, _) => const Scaffold(body: SearchPanel()),
      ),
      GoRoute(
        path: '/subscriptions/:id',
        builder: (_, s) => Text('sub:${s.pathParameters['id']}'),
      ),
      GoRoute(
        path: '/library/services/:id',
        builder: (_, s) => Text('svc:${s.pathParameters['id']}'),
      ),
    ],
  );
  return ProviderScope(
    overrides: [requireApiProvider.overrideWithValue(api)],
    child: MaterialApp.router(
      routerConfig: router,
      theme: materialTheme(forui, Brightness.light),
      builder: (context, child) => FTheme(
        data: forui,
        child: FToaster(child: child!),
      ),
    ),
  );
}

Future<void> _type(WidgetTester tester, String text) async {
  await tester.enterText(find.byType(EditableText), text);
  await tester.pump(const Duration(milliseconds: 300));
  await tester.pumpAndSettle();
}

bool _selected(WidgetTester tester, String title) {
  final semantics = tester.widget<Semantics>(
    find.ancestor(of: find.text(title), matching: find.byType(Semantics)).first,
  );
  return semantics.properties.selected ?? false;
}

void main() {
  testWidgets('结果按订阅、服务分组；↓ 移动选择，回车打开服务详情', (tester) async {
    tester.view.physicalSize = const Size(1200, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final api = _FakeApi();
    await tester.pumpWidget(_app(api));
    await tester.pumpAndSettle();

    await _type(tester, '虚构');
    expect(find.text('订阅'), findsOneWidget);
    expect(find.text('服务'), findsOneWidget);
    expect(find.text('虚构 Lumen Pro'), findsOneWidget);
    expect(find.text('虚构 Cloudnest'), findsOneWidget);
    expect(_selected(tester, '虚构 Lumen Pro'), isTrue);

    await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
    await tester.pumpAndSettle();
    expect(_selected(tester, '虚构 Pixa'), isTrue);
    expect(_selected(tester, '虚构 Lumen Pro'), isFalse);

    await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
    await tester.pumpAndSettle();
    expect(_selected(tester, '虚构 Cloudnest'), isTrue);

    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(find.text('svc:svc_nest'), findsOneWidget);
  });

  testWidgets('↑ 从第一项循环到最后一项；回车打开订阅', (tester) async {
    tester.view.physicalSize = const Size(1200, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(_app(_FakeApi()));
    await tester.pumpAndSettle();

    await _type(tester, '虚构');
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
    await tester.pumpAndSettle();
    expect(_selected(tester, '虚构 Cloudnest'), isTrue);
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
    await tester.pumpAndSettle();
    expect(_selected(tester, '虚构 Lumen Pro'), isTrue);

    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(find.text('sub:sub_lumen'), findsOneWidget);
  });

  testWidgets('输入有防抖；没有结果时只显示一行提示', (tester) async {
    tester.view.physicalSize = const Size(1200, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final api = _FakeApi();
    await tester.pumpWidget(_app(api));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(EditableText), 'q');
    await tester.pump(const Duration(milliseconds: 100));
    await tester.enterText(find.byType(EditableText), 'qq');
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();
    expect(api.queries, ['/api/subscriptions?qq', '/api/search/services?qq']);
    expect(find.text('没有找到"qq"'), findsOneWidget);
    expect(find.text('订阅'), findsNothing);
  });
}
