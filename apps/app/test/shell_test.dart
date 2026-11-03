// 外壳与路由：用未登录状态的内存存储，只验证布局切换、导航与快捷键，不访问网络。
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:tessera_app/auth/auth.dart';
import 'package:tessera_app/auth/storage.dart';
import 'package:tessera_app/features/search/search_overlay.dart';
import 'package:tessera_app/shell/shell.dart';
import 'package:tessera_app/theme/theme.dart';

Widget _app(String initial) {
  final forui = foruiTheme(brightness: Brightness.light, touch: false);
  final router = GoRouter(
    initialLocation: initial,
    routes: [
      GoRoute(path: '/search', builder: (_, _) => const SearchPage()),
      ShellRoute(
        builder: (context, state, child) =>
            AdaptiveShell(location: state.uri.path, child: child),
        routes: [
          for (final p in [
            '/upcoming',
            '/subscriptions',
            '/subscriptions/sub_x',
            '/spending',
            '/library',
            '/me',
            '/settings',
          ])
            GoRoute(path: p, builder: (_, _) => Text('page:$p')),
        ],
      ),
    ],
  );
  return ProviderScope(
    overrides: [authStoreProvider.overrideWithValue(MemoryAuthStore())],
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

void _size(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('桌面：侧边导航 5 项、顶栏标题、Ctrl+K 打开搜索', (tester) async {
    _size(tester, const Size(1280, 800));
    await tester.pumpWidget(_app('/upcoming'));
    await tester.pumpAndSettle();
    for (final label in ['近期', '订阅', '花费', '资料', '设置']) {
      expect(find.text(label), findsWidgets);
    }
    expect(find.text('Ctrl K'), findsOneWidget);
    expect(find.text('新建'), findsOneWidget);

    await tester.tap(find.text('花费').first);
    await tester.pumpAndSettle();
    expect(find.text('page:/spending'), findsOneWidget);

    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.keyK);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await tester.pumpAndSettle();
    expect(find.byType(SearchPanel), findsOneWidget);
  });

  testWidgets('桌面子页：顶栏显示返回和子页标题', (tester) async {
    _size(tester, const Size(1280, 800));
    await tester.pumpWidget(_app('/subscriptions/sub_x'));
    await tester.pumpAndSettle();
    expect(find.text('订阅详情'), findsOneWidget);
    expect(find.byIcon(FLucideIcons.chevronLeft), findsOneWidget);
  });

  testWidgets('手机：底部导航 4 项；子页隐藏底部导航', (tester) async {
    _size(tester, const Size(400, 840));
    await tester.pumpWidget(_app('/upcoming'));
    await tester.pumpAndSettle();
    expect(find.byType(FBottomNavigationBar), findsOneWidget);
    expect(find.text('我的'), findsOneWidget);
    expect(find.text('资料'), findsNothing);

    await tester.pumpWidget(_app('/subscriptions/sub_x'));
    await tester.pumpAndSettle();
    expect(find.byType(FBottomNavigationBar), findsNothing);
  });
}
