// 基础层：格式化、动效令牌、导航匹配、表单控件、自适应弹出、主题持久化。
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/l10n/labels.dart';
import 'package:tessera_app/shell/destinations.dart';
import 'package:tessera_app/theme/motion.dart';
import 'package:tessera_app/theme/theme.dart';
import 'package:tessera_app/util/format.dart';
import 'package:tessera_app/widgets/feedback.dart';
import 'package:tessera_app/widgets/fields.dart';

import 'helpers.dart';

void main() {
  group('format', () {
    test('金额：未知币种不默认成 USD/CNY，未知金额返回 null', () {
      expect(formatMoney('20.00', 'USD'), contains('20.00'));
      expect(formatMoney(null, 'USD'), isNull);
      expect(formatMoney('12.5', null), isNot(contains('\$')));
      expect(moneyOrUnknown(null, 'CNY'), '未知');
    });

    test('十进制校验：最多 6 位小数，负数需显式允许', () {
      expect(isValidDecimal('1.123456'), isTrue);
      expect(isValidDecimal('1.1234567'), isFalse);
      expect(isValidDecimal('-3'), isFalse);
      expect(isValidDecimal('-3', allowNegative: true), isTrue);
      expect(validateAmount(null), isNull);
      expect(validateAmount('abc'), isNotNull);
    });

    test('灵活精度日期', () {
      expect(isoDate(DateTime(2026, 3, 9)), '2026-03-09');
      expect(formatFlexDate(null), '未知');
      expect(relativeDays(0), isNotEmpty);
    });
  });

  test('labels：枚举文案与空值', () {
    expect(label('usage_status', 'active'), isNotEmpty);
    expect(label('usage_status', null), '未填写');
    expect(enumOptions('billing_cycle').keys, contains('custom'));
  });

  group('导航', () {
    test('手机"我的"覆盖资料和设置子页', () {
      expect(destinationIndex(phoneDestinations, '/library/services'), 3);
      expect(destinationIndex(phoneDestinations, '/settings/tokens'), 3);
      expect(destinationIndex(desktopDestinations, '/library/services'), 3);
      expect(destinationIndex(desktopDestinations, '/me'), 4);
      expect(destinationIndex(desktopDestinations, '/subscriptions/sub_1'), 1);
    });

    test('顶层判断、上一级和标题', () {
      expect(isTopLevel('/upcoming'), isTrue);
      expect(isTopLevel('/subscriptions/sub_1'), isFalse);
      expect(
        parentLocation('/subscriptions/sub_1/edit'),
        '/subscriptions/sub_1',
      );
      expect(routeTitle('/subscriptions/new'), '新建订阅');
      expect(routeTitle('/subscriptions/sub_1/edit'), '编辑订阅');
      expect(routeTitle('/settings/tokens'), 'MCP 令牌');
    });
  });

  group('Motion', () {
    testWidgets('减少动态效果时时长为 0', (tester) async {
      late Motion m;
      await tester.pumpWidget(
        MediaQuery(
          data: const MediaQueryData(disableAnimations: true),
          child: Builder(
            builder: (context) {
              m = Motion.of(context);
              return const SizedBox();
            },
          ),
        ),
      );
      expect(m.reduced, isTrue);
      expect(m.base, Duration.zero);
      expect(m.staggerDelay(5, 10), Duration.zero);
    });

    testWidgets('正常时长与错峰上限', (tester) async {
      late Motion m;
      await tester.pumpWidget(
        Builder(
          builder: (context) {
            m = Motion.of(context);
            return const SizedBox();
          },
        ),
      );
      expect(m.fast, const Duration(milliseconds: 120));
      expect(m.base, const Duration(milliseconds: 200));
      expect(m.slow, const Duration(milliseconds: 320));
      expect(
        m.staggerDelay(100, 100) <= const Duration(milliseconds: 400),
        isTrue,
      );
    });
  });

  group('表单控件', () {
    testWidgets('金额输入回调字符串，超过 6 位小数显示错误', (tester) async {
      String? amount;
      String? currency = 'USD';
      await tester.pumpWidget(
        themed(
          StatefulBuilder(
            builder: (context, setState) => MoneyField(
              label: '当前价格',
              amount: amount,
              currency: currency,
              onChanged: (a, c) => setState(() {
                amount = a;
                currency = c;
              }),
            ),
          ),
        ),
      );
      await tester.enterText(find.byType(EditableText).first, '12.1234567');
      // Forui 的错误文案晚一帧更新
      await tester.pumpAndSettle();
      expect(amount, '12.1234567');
      expect(find.textContaining('最多 6 位小数'), findsOneWidget);
      await tester.enterText(find.byType(EditableText).first, '12.50');
      await tester.pumpAndSettle();
      expect(amount, '12.50');
      expect(find.textContaining('最多 6 位小数'), findsNothing);
      expect(currency, 'USD');
    });

    testWidgets('标签多选：点选切换，输入新标签', (tester) async {
      var selected = <String>['写作'];
      await tester.pumpWidget(
        themed(
          StatefulBuilder(
            builder: (context, setState) => TagPicker(
              label: '标签',
              options: const ['写作', '编程'],
              selected: selected,
              onChanged: (v) => setState(() => selected = v),
            ),
          ),
        ),
      );
      await tester.tap(find.text('编程'));
      await tester.pump();
      expect(selected, ['写作', '编程']);
      await tester.tap(find.text('写作'));
      await tester.pump();
      expect(selected, ['编程']);
      await tester.enterText(find.byType(EditableText), '绘图');
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pump();
      expect(selected, ['编程', '绘图']);
    });
  });

  group('自适应弹出', () {
    Future<void> open(WidgetTester tester, Size size) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        themed(
          Builder(
            builder: (context) => TextButton(
              onPressed: () => showConfirm(
                context,
                title: '归档订阅',
                message: '归档后不再出现在列表里。',
                confirmLabel: '归档',
              ),
              child: const Text('open'),
            ),
          ),
        ),
      );
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
    }

    testWidgets('桌面：居中对话框', (tester) async {
      await open(tester, const Size(1280, 800));
      expect(find.text('归档订阅'), findsOneWidget);
      expect(find.byType(BottomSheet), findsNothing);
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      expect(find.text('归档订阅'), findsNothing);
    });

    testWidgets('手机：底部面板', (tester) async {
      await open(tester, const Size(400, 800));
      expect(find.text('归档订阅'), findsOneWidget);
      expect(find.byType(BottomSheet), findsOneWidget);
    });
  });

  test('版本冲突文案', () {
    const e = ApiException(code: 'version_conflict', message: 'x', status: 409);
    expect(describeError(e), contains('数据已被修改'));
  });

  test('主题模式持久化', () async {
    final store = MemoryThemeModeStore();
    final container = ProviderContainer(
      overrides: [themeModeStoreProvider.overrideWithValue(store)],
    );
    addTearDown(container.dispose);
    expect(container.read(themeModeProvider), ThemeMode.system);
    container.read(themeModeProvider.notifier).set(ThemeMode.dark);
    expect(container.read(themeModeProvider), ThemeMode.dark);
    expect(store.value, ThemeMode.dark);

    final again = ProviderContainer(
      overrides: [themeModeStoreProvider.overrideWithValue(store)],
    );
    addTearDown(again.dispose);
    again.read(themeModeProvider);
    await Future<void>.delayed(Duration.zero);
    expect(again.read(themeModeProvider), ThemeMode.dark);
  });
}
