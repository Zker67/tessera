import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'auth/auth.dart';
import 'features/library/accounts_page.dart';
import 'features/library/exchange_rates_page.dart';
import 'features/library/library_page.dart';
import 'features/library/service_detail_page.dart';
import 'features/library/services_page.dart';
import 'features/library/taxonomy_page.dart';
import 'features/search/search_overlay.dart';
import 'features/settings/backup_page.dart';
import 'features/settings/devices_page.dart';
import 'features/settings/reminder_rules_page.dart';
import 'features/settings/settings_page.dart';
import 'features/settings/tokens_page.dart';
import 'features/setup/setup_page.dart';
import 'features/spending/spending_page.dart';
import 'features/subscriptions/subscription_detail_page.dart';
import 'features/subscriptions/subscription_editor.dart';
import 'features/subscriptions/subscriptions_page.dart';
import 'features/upcoming/upcoming_page.dart';
import 'shell/shell.dart';
import 'theme/motion.dart';

/// 页面切换：淡入 + 轻微上移（`base`）；减少动态效果时直接切换。
CustomTransitionPage<void> _page(
  GoRouterState state,
  Widget child, {
  Duration? duration,
}) => CustomTransitionPage<void>(
  key: state.pageKey,
  child: child,
  transitionDuration: duration ?? Motion.full.base,
  reverseTransitionDuration: Motion.full.fast,
  transitionsBuilder: (context, animation, secondary, child) {
    if (Motion.of(context).reduced) return child;
    final curved = CurvedAnimation(parent: animation, curve: Motion.standard);
    return FadeTransition(
      opacity: curved,
      child: AnimatedBuilder(
        animation: curved,
        builder: (context, child) => Transform.translate(
          offset: Offset(0, 6 * (1 - curved.value)),
          child: child,
        ),
        child: child,
      ),
    );
  },
);

GoRoute _route(
  String path,
  Widget Function(GoRouterState state) build, {
  List<RouteBase> routes = const [],
  Duration? duration,
}) => GoRoute(
  path: path,
  pageBuilder: (context, state) =>
      _page(state, build(state), duration: duration),
  routes: routes,
);

/// 统一路由：未登录一律去 /setup；登录后默认进近期页。手机和桌面共用路由，各自布局。
///
/// | 路径 | 页面 |
/// | --- | --- |
/// | `/upcoming` | 近期 |
/// | `/subscriptions`、`/subscriptions/new`、`/subscriptions/:id`、`/subscriptions/:id/edit` | 订阅 |
/// | `/spending` | 花费 |
/// | `/library`、`/library/services[/:id]`、`/library/accounts`、`/library/taxonomy`、`/library/rates` | 资料 |
/// | `/me`（手机）、`/settings`、`/settings/devices`、`/settings/tokens`、`/settings/reminders`、`/settings/backup` | 设置 |
/// | `/search` | 手机全屏搜索（桌面用 Ctrl+K 浮层） |
final routerProvider = Provider<GoRouter>((ref) {
  final refresh = ValueNotifier<int>(0);
  ref.listen(authProvider, (_, _) => refresh.value++);
  ref.onDispose(refresh.dispose);

  return GoRouter(
    initialLocation: '/upcoming',
    refreshListenable: refresh,
    redirect: (context, state) {
      final auth = ref.read(authProvider);
      if (auth.isLoading && !auth.hasValue) return null;
      final signedIn = auth.value?.signedIn ?? false;
      final atSetup = state.matchedLocation == '/setup';
      if (!signedIn) return atSetup ? null : '/setup';
      if (atSetup) return '/upcoming';
      return null;
    },
    routes: [
      GoRoute(path: '/setup', builder: (_, _) => const SetupPage()),
      _route('/search', (_) => const SearchPage()),
      ShellRoute(
        builder: (context, state, child) =>
            AdaptiveShell(location: state.uri.path, child: child),
        routes: [
          _route('/upcoming', (_) => const UpcomingPage()),
          _route(
            '/subscriptions',
            (_) => const SubscriptionsPage(),
            routes: [
              _route('new', (_) => const SubscriptionEditorPage()),
              _route(
                ':id',
                (s) => SubscriptionDetailPage(id: s.pathParameters['id']!),
                // 票根飞到详情头部（Hero）按合同用 `slow`
                duration: Motion.full.slow,
                routes: [
                  _route(
                    'edit',
                    (s) => SubscriptionEditorPage(id: s.pathParameters['id']),
                  ),
                ],
              ),
            ],
          ),
          _route('/spending', (_) => const SpendingPage()),
          _route(
            '/library',
            (_) => const LibraryPage(),
            routes: [
              _route(
                'services',
                (_) => const ServicesPage(),
                routes: [
                  _route(
                    ':id',
                    (s) => ServiceDetailPage(id: s.pathParameters['id']!),
                  ),
                ],
              ),
              _route('accounts', (_) => const AccountsPage()),
              _route('taxonomy', (_) => const TaxonomyPage()),
              _route('rates', (_) => const ExchangeRatesPage()),
            ],
          ),
          _route('/me', (_) => const SettingsPage()),
          _route(
            '/settings',
            (_) => const SettingsPage(),
            routes: [
              _route('devices', (_) => const DevicesPage()),
              _route('tokens', (_) => const TokensPage()),
              _route('reminders', (_) => const ReminderRulesPage()),
              _route('backup', (_) => const BackupPage()),
            ],
          ),
        ],
      ),
    ],
  );
});
