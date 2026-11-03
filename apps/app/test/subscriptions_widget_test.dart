// 订阅线界面：列表筛选与 ?status 预选、详情分段（未知余额 / 不限量 / 批次 / Pass 父子 / 已到期）、
// 编辑器必填校验与"更多"展开、关闭续费提示文案。
//
// 读数据用 provider 覆盖成虚构数据；关闭续费那条用一个只返回固定 JSON 的客户端，
// 只验证界面文案。真实的写入路径在 subscriptions_integration_test.dart 里对真实服务端验证。
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart' hide Page;
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/data/providers.dart';
import 'package:tessera_app/features/subscriptions/subscription_detail_page.dart';
import 'package:tessera_app/features/subscriptions/subscription_editor.dart';
import 'package:tessera_app/features/subscriptions/subscriptions_page.dart';
import 'package:tessera_app/features/subscriptions/subscriptions_provider.dart';
import 'package:tessera_app/theme/theme.dart';

Map<String, dynamic> _view(
  String id,
  String title, {
  String status = 'active',
  String availability = 'available',
  String autoRenew = 'on',
  String? nextAt,
  String source = 'direct',
  Map<String, dynamic>? parent,
  bool attention = false,
}) => {
  'id': id,
  'title': title,
  'version': 3,
  'service_id': 'svc_$id',
  'usage_status': status,
  'auto_renew': autoRenew,
  'availability': availability,
  'source_type': source,
  'current_price_amount': '20.00',
  'current_price_currency': 'USD',
  'billing_cycle': 'monthly',
  'next_charge_at': nextAt,
  'service': {'id': 'svc_$id', 'name': title, 'category_name': 'AI 工具'},
  'attention': attention
      ? [
          {'code': 'balance_stale', 'message': '余额超过 30 天没有更新'},
        ]
      : <Object>[],
  'next_event': nextAt == null
      ? null
      : {'event_type': 'charge', 'label': '扣费', 'at': nextAt},
  'monthly_equivalent': {
    'amount': '20.00',
    'currency': 'USD',
    'basis': 'current_price',
  },
  'dates': <String, Object>{},
  'parent': ?parent,
  'parent_subscription_id': ?parent?['id'],
  'parent_dependency': parent == null ? null : 'depends_on_parent',
};

final _views = [
  _view('sub_lumen', '虚构 Lumen', nextAt: '2026-11-20'),
  _view('sub_quill', '虚构 Quill', status: 'trial', nextAt: '2026-11-08'),
  _view('sub_echo', '虚构 Echo', availability: 'needs_review', attention: true),
  _view('sub_old', '虚构 Oldbox', status: 'expired', autoRenew: 'off'),
  _view(
    'sub_pass',
    '虚构 Bundle Pass',
    source: 'bundle_pass',
    nextAt: '2026-12-01',
  ),
  _view(
    'sub_child',
    '虚构 Child Seat',
    source: 'bundle_pass',
    parent: {
      'id': 'sub_pass',
      'title': '虚构 Bundle Pass',
      'usage_status': 'active',
    },
  ),
];

List<SubscriptionView> _filter(SubscriptionQuery q) => [
  for (final raw in _views)
    if ((q.usageStatus == null || raw['usage_status'] == q.usageStatus) &&
        (q.needsAttention != true || (raw['attention'] as List).isNotEmpty) &&
        (q.q == null ||
            (raw['title'] as String).toLowerCase().contains(
              q.q!.toLowerCase(),
            )))
      SubscriptionView(raw),
];

SubscriptionDetail _detail(String id) {
  final raw = _views.firstWhere((v) => v['id'] == id);
  return SubscriptionDetail.fromJson({
    'subscription': raw,
    'entitlements': id != 'sub_lumen'
        ? <Object>[]
        : [
            {
              'entitlement': {
                'id': 'ent_msgs',
                'subscription_id': id,
                'name': '高级消息',
                'kind': 'periodic',
                'grant_amount': 500,
                'unit': '条',
              },
              'latest': null,
              'observation_count': 0,
              'history': <Object>[],
              'batches': <Object>[],
              'known_expiring': <Object>[],
              'batch_coverage': 'none',
              'stale': true,
              'stale_reason': '还没有余额记录',
            },
            {
              'entitlement': {
                'id': 'ent_chat',
                'subscription_id': id,
                'name': '基础对话',
                'kind': 'unlimited',
              },
              'latest': null,
              'observation_count': 0,
              'history': <Object>[],
              'batches': <Object>[],
              'known_expiring': <Object>[],
              'batch_coverage': 'none',
              'stale': false,
            },
            {
              'entitlement': {
                'id': 'ent_credits',
                'subscription_id': id,
                'name': '图片额度',
                'kind': 'consumable',
                'unit': '点',
              },
              'latest': {
                'id': 'bal_1',
                'entitlement_id': 'ent_credits',
                'value': 300,
                'value_kind': 'measured',
                'observed_at': '2026-11-01T10:00',
              },
              'observation_count': 1,
              'history': <Object>[],
              'batches': [
                {
                  'id': 'cb_1',
                  'entitlement_id': 'ent_credits',
                  'label': '赠送包',
                  'remaining_amount': 100,
                  'expires_at': '2026-11-10',
                },
                {
                  'id': 'cb_2',
                  'entitlement_id': 'ent_credits',
                  'label': '购买包',
                  'remaining_amount': 200,
                  'expires_at': '2027-05-01',
                },
              ],
              'known_expiring': [
                {'batch_id': 'cb_1', 'amount': 100, 'expires_at': '2026-11-10'},
              ],
              'batch_coverage': 'complete',
              'stale': false,
            },
          ],
    'payments': id != 'sub_lumen'
        ? <Object>[]
        : [
            {
              'id': 'pay_1',
              'subscription_id': id,
              'kind': 'payment',
              'amount': '20.00',
              'currency': 'USD',
              'paid_at': '2026-10-20',
              'coverage_start': '2026-10-20',
              'coverage_end': '2026-11-19',
              'confirmation': 'user_confirmed',
            },
          ],
    'children': id != 'sub_pass'
        ? <Object>[]
        : [
            {
              'id': 'sub_child',
              'title': '虚构 Child Seat',
              'parent_dependency': 'depends_on_parent',
              'availability': 'available',
              'monthly_equivalent': {
                'amount': '0',
                'currency': 'USD',
                'basis': 'bundle',
              },
            },
          ],
    'links': id != 'sub_lumen'
        ? <Object>[]
        : [
            {
              'id': 'lnk_1',
              'service_id': 'svc_$id',
              'kind': 'manage',
              'label': '账单',
              'url': 'https://example.invalid/billing',
              'scope': 'service',
            },
          ],
    'use_cases': <Object>[],
    'reminder_rules': <Object>[],
    'reminder_jobs': <Object>[],
    'history': <Object>[],
  });
}

/// 只回固定 JSON 的客户端（不发网络请求），用来验证界面上的提示文案。
class _CannedApi extends TesseraApi {
  _CannedApi() : super(baseUrl: 'http://canned.invalid');

  final calls = <String>[];

  @override
  Future<Object?> request(
    String method,
    String path, {
    Object? data,
    Map<String, Object?>? query,
    Map<String, String>? headers,
  }) async {
    calls.add('$method $path');
    if (path.endsWith('/renewal')) {
      return {
        'result': 'updated',
        'entity_type': 'subscriptions',
        'id': 'sub_lumen',
        'version': 4,
        'vendor_action_performed': false,
      };
    }
    throw const ApiException(code: 'not_found', message: '不存在');
  }
}

late _CannedApi _api;
late List<SubscriptionQuery> _queries;

Widget _app(String initial) {
  final forui = foruiTheme(brightness: Brightness.light, touch: false);
  final router = GoRouter(
    initialLocation: initial,
    routes: [
      GoRoute(
        path: '/subscriptions',
        builder: (_, _) => const SubscriptionsPage(),
        routes: [
          GoRoute(
            path: ':id',
            builder: (_, s) =>
                SubscriptionDetailPage(id: s.pathParameters['id']!),
          ),
        ],
      ),
      GoRoute(
        path: '/editor',
        builder: (context, _) => Center(
          child: FButton(
            onPress: () => showSubscriptionEditor(context),
            child: const Text('打开编辑器'),
          ),
        ),
      ),
    ],
  );
  return ProviderScope(
    overrides: [
      requireApiProvider.overrideWithValue(_api),
      allSubscriptionsProvider.overrideWith((ref, q) async {
        _queries.add(q);
        return _filter(q);
      }),
      subscriptionDetailProvider.overrideWith((ref, id) async => _detail(id)),
      linkRecordsProvider.overrideWith((ref, id) async => const <LinkItem>[]),
      auditLogProvider.overrideWith((ref, k) async => const <AuditEntry>[]),
      servicesProvider.overrideWith(
        (ref, archived) async => [
          Service({'id': 'svc_sub_lumen', 'name': '虚构 Lumen', 'version': 1}),
        ],
      ),
      accountsProvider.overrideWith((ref, k) async => const <Account>[]),
      categoriesProvider.overrideWith((ref) async => const <Category>[]),
      tagsProvider.overrideWith((ref) async => const <Tag>[]),
    ],
    child: MaterialApp.router(
      routerConfig: router,
      theme: materialTheme(forui, Brightness.light),
      builder: (context, child) => FTheme(
        data: forui,
        child: FToaster(child: Scaffold(body: child!)),
      ),
    ),
  );
}

void _size(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

const _phone = Size(400, 900);
const _desktop = Size(1366, 900);

void main() {
  setUp(() {
    _api = _CannedApi();
    _queries = [];
  });

  group('列表', () {
    testWidgets('筛选胶囊切换查询；无结果时"清除筛选"恢复全部；已到期排最后', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions'));
      await tester.pumpAndSettle();

      for (final f in SubscriptionFilter.values) {
        expect(find.widgetWithText(FilterPill, f.label), findsOneWidget);
      }
      expect(find.widgetWithText(FilterPill, '含归档'), findsOneWidget);
      expect(find.text('虚构 Lumen'), findsOneWidget);
      // 排序：有下一个事件的在前，已到期的在最后
      final quill = tester.getTopLeft(find.text('虚构 Quill')).dy;
      final lumen = tester.getTopLeft(find.text('虚构 Lumen')).dy;
      final old = tester.getTopLeft(find.text('虚构 Oldbox')).dy;
      expect(quill, lessThan(lumen));
      expect(lumen, lessThan(old));

      await tester.tap(find.widgetWithText(FilterPill, '试用'));
      await tester.pumpAndSettle();
      expect(_queries.last.usageStatus, 'trial');
      expect(find.text('虚构 Quill'), findsOneWidget);
      expect(find.text('虚构 Lumen'), findsNothing);

      await tester.tap(find.widgetWithText(FilterPill, '待激活'));
      await tester.pumpAndSettle();
      expect(_queries.last.usageStatus, 'pending_activation');
      expect(find.text('没有符合条件的订阅'), findsOneWidget);
      await tester.tap(find.text('清除筛选'));
      await tester.pumpAndSettle();
      expect(_queries.last.usageStatus, isNull);
      expect(find.text('虚构 Lumen'), findsOneWidget);

      await tester.ensureVisible(find.widgetWithText(FilterPill, '含归档'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilterPill, '含归档'));
      await tester.pumpAndSettle();
      expect(_queries.last.includeArchived, isTrue);
    });

    testWidgets('搜索有防抖：停止输入后才查询', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions'));
      await tester.pumpAndSettle();
      final before = _queries.length;
      await tester.enterText(find.byType(EditableText).first, 'quill');
      await tester.pump(const Duration(milliseconds: 100));
      expect(_queries.length, before);
      await tester.pumpAndSettle(const Duration(milliseconds: 400));
      expect(_queries.last.q, 'quill');
      expect(find.text('虚构 Quill'), findsOneWidget);
      expect(find.text('虚构 Lumen'), findsNothing);
    });

    testWidgets('?status=needs_review 预选"需核对"（needs_attention=true）', (
      tester,
    ) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions?status=needs_review'));
      await tester.pumpAndSettle();
      expect(_queries.last.needsAttention, isTrue);
      expect(find.text('虚构 Echo'), findsOneWidget);
      expect(find.text('虚构 Lumen'), findsNothing);
    });

    testWidgets('?status=trial 预选"试用"', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions?status=trial'));
      await tester.pumpAndSettle();
      expect(_queries.last.usageStatus, 'trial');
      expect(find.text('虚构 Quill'), findsOneWidget);
    });

    testWidgets('手机列表票根带 Hero，点开进入详情', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions'));
      await tester.pumpAndSettle();
      expect(find.byType(Hero), findsNWidgets(_views.length));
      await tester.tap(find.text('虚构 Lumen'));
      await tester.pumpAndSettle();
      expect(find.text('概况'), findsOneWidget);
      expect(find.text('权益与余额'), findsOneWidget);
    });

    testWidgets('桌面三栏：点票根在右栏显示详情（页签）', (tester) async {
      _size(tester, _desktop);
      await tester.pumpWidget(_app('/subscriptions'));
      await tester.pumpAndSettle();
      expect(find.text('选择一张票查看详情'), findsOneWidget);
      await tester.tap(find.text('虚构 Lumen'));
      await tester.pumpAndSettle();
      expect(find.text('概况'), findsOneWidget);
      expect(find.text('管理账单'), findsOneWidget);
      expect(find.byType(Hero), findsNothing);
    });
  });

  group('详情', () {
    testWidgets('权益与余额：未知 / 不限量 / 批次分段（即将失效标红）/ 待更新', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions/sub_lumen'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('权益与余额'));
      await tester.pumpAndSettle();

      expect(find.textContaining('高级消息', findRichText: true), findsOneWidget);
      expect(find.text('未知'), findsOneWidget);
      expect(find.text('待更新'), findsOneWidget);
      expect(find.text('不限量'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.textContaining('将于 2026-11-10 失效'),
        200,
      );
      expect(find.text('赠送包 100 将于 2026-11-10 失效'), findsOneWidget);
    });

    testWidgets('付款：金额 + 币种、覆盖期、确认方式', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions/sub_lumen'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('付款'));
      await tester.pumpAndSettle();
      expect(find.textContaining('20'), findsWidgets);
      expect(find.textContaining('覆盖 2026-10-20 ~ 2026-11-19'), findsOneWidget);
      expect(find.text('本人确认'), findsOneWidget);
    });

    testWidgets('常用操作：没有记录的入口置灰并提示"未记录"', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions/sub_lumen'));
      await tester.pumpAndSettle();
      expect(find.byTooltip('未记录'), findsNWidgets(2)); // 功能入口、取消入口
      expect(find.byTooltip('https://example.invalid/billing'), findsOneWidget);
    });

    testWidgets('Pass：子订阅显示所属 Pass，可点进父订阅；父订阅列出子订阅', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions/sub_child'));
      await tester.pumpAndSettle();
      expect(find.text('所属 Pass'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('虚构 Bundle Pass').last, 200);
      await tester.tap(find.text('虚构 Bundle Pass').last);
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('包含的订阅'), 200);
      expect(find.text('包含的订阅'), findsOneWidget);
      expect(find.text('虚构 Child Seat'), findsOneWidget);
    });

    testWidgets('已到期：头部盖"已到期"章，关闭续费不可用', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions/sub_old'));
      await tester.pumpAndSettle();
      expect(find.text('已到期'), findsWidgets);
      expect(find.byTooltip('续费已关闭'), findsOneWidget);
    });

    testWidgets('关闭续费：确认后提示"已记录关闭续费，供应商侧需自行取消"', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/subscriptions/sub_lumen'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('关闭续费'));
      await tester.pumpAndSettle();
      expect(find.text('只在 Tessera 里记录续费已关闭，不会替你向服务商取消。'), findsOneWidget);
      await tester.tap(find.text('记录关闭'));
      await tester.pumpAndSettle();
      expect(_api.calls, contains('POST /api/subscriptions/sub_lumen/renewal'));
      expect(find.text('已记录关闭续费，供应商侧需自行取消'), findsOneWidget);
      await tester.pump(const Duration(seconds: 6));
      await tester.pumpAndSettle();
    });
  });

  group('编辑器', () {
    testWidgets('没选服务就保存：服务字段就地报错，不发请求', (tester) async {
      _size(tester, _phone);
      await tester.pumpWidget(_app('/editor'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('打开编辑器'));
      await tester.pumpAndSettle();
      expect(find.text('新建订阅'), findsOneWidget);
      for (final l in ['服务', '套餐', '价格', '下次扣费']) {
        expect(find.text(l), findsWidgets);
      }
      await tester.tap(find.text('保存'));
      await tester.pumpAndSettle();
      expect(find.text('选择已有服务，或输入新服务名'), findsOneWidget);
      expect(_api.calls, isEmpty);
    });

    testWidgets('"更多"展开其余字段', (tester) async {
      _size(tester, _desktop);
      await tester.pumpWidget(_app('/editor'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('打开编辑器'));
      await tester.pumpAndSettle();
      expect(find.text('显示名称'), findsNothing);
      await tester.ensureVisible(find.text('更多'));
      await tester.tap(find.text('更多'));
      await tester.pumpAndSettle();
      expect(find.text('显示名称'), findsOneWidget);
      expect(find.text('预计续费价格'), findsOneWidget);
    });

    testWidgets('输入已有服务名时自动匹配，输入新名字显示"新服务"', (tester) async {
      _size(tester, _desktop);
      await tester.pumpWidget(_app('/editor'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('打开编辑器'));
      await tester.pumpAndSettle();
      final service = find.byType(EditableText).first;
      await tester.enterText(service, '虚构 Nova');
      await tester.pumpAndSettle();
      expect(find.text('新服务'), findsOneWidget);
      await tester.enterText(service, '虚构 Lumen');
      await tester.pumpAndSettle();
      expect(find.text('新服务'), findsNothing);
    });
  });
}
