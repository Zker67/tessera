// 代码审查修复的回归测试（界面与纯函数部分）。连真实服务端的部分见 review_fixes_integration_test.dart。
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/features/spending/money_lines.dart';
import 'package:tessera_app/features/subscriptions/detail/child_editors.dart';
import 'package:tessera_app/features/subscriptions/detail/entitlements_tab.dart';
import 'package:tessera_app/features/subscriptions/form_sheet.dart';
import 'package:tessera_app/features/subscriptions/subscription_actions.dart';
import 'package:tessera_app/features/subscriptions/subscription_editor.dart';
import 'package:tessera_app/features/upcoming/upcoming_data.dart';
import 'package:tessera_app/util/format.dart';
import 'package:tessera_app/widgets/ticket_card.dart';
import 'package:tessera_app/widgets/ticket_data.dart';

import 'helpers.dart';

SubscriptionView _sub(Map<String, dynamic> extra) => SubscriptionView.fromJson({
  'id': 'sub_1',
  'title': '虚构 Nimbus',
  'version': 2,
  'service_id': 'svc_1',
  'usage_status': 'active',
  'auto_renew': 'on',
  'availability': 'available',
  'service': {'id': 'svc_1', 'name': '虚构 Nimbus'},
  'attention': <Object>[],
  'dates': <String, Object>{},
  ...extra,
});

void main() {
  group('#1 版本冲突：关闭表单并刷新，不提交旧值', () {
    testWidgets('保存遇到 409 时表单关闭，提示已刷新', (tester) async {
      var calls = 0;
      await tester.pumpWidget(
        ProviderScope(
          child: themed(
            Consumer(
              builder: (context, ref, _) => FButton(
                onPress: () => showFormSheet<bool>(
                  context: context,
                  title: '编辑',
                  ctl: FormCtl({'name': '旧值'}),
                  body: (context, c) => const Text('表单主体'),
                  save: (context, ref) =>
                      guardedWrite<bool>(context, ref, FormCtl(), () async {
                        calls++;
                        throw const ApiException(
                          code: 'version_conflict',
                          message: '版本冲突',
                          status: 409,
                          details: {
                            'current': {'id': 'x', 'version': 5},
                          },
                        );
                      }),
                ),
                child: const Text('打开'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('打开'));
      await tester.pumpAndSettle();
      expect(find.text('表单主体'), findsOneWidget);

      await tester.tap(find.widgetWithText(FButton, '保存'));
      await tester.pumpAndSettle();

      expect(calls, 1, reason: '不会自动换版本号重试');
      expect(find.text('表单主体'), findsNothing, reason: '表单关闭，用户在最新数据上重新编辑');
      expect(find.textContaining('数据已被修改'), findsOneWidget);
      await tester.pump(const Duration(seconds: 10));
    });
  });

  test('#3 扣费票根金额：续费价优先，币种跟随所选金额；都没有时不显示', () {
    expect(
      chargePrice(
        _sub({
          'current_price_amount': '9.99',
          'current_price_currency': 'USD',
          'renewal_price_amount': '19.99',
          'renewal_price_currency': 'USD',
        }),
      ),
      formatMoney('19.99', 'USD'),
    );
    expect(
      chargePrice(
        _sub({
          'renewal_price_amount': '120.00',
          'renewal_price_currency': 'CNY',
        }),
      ),
      formatMoney('120.00', 'CNY'),
      reason: '只有续费价也要显示',
    );
    expect(
      chargePrice(
        _sub({'current_price_amount': '9.99', 'current_price_currency': 'USD'}),
      ),
      formatMoney('9.99', 'USD'),
    );
    expect(chargePrice(_sub({})), isNull);
  });

  group('#4 不替用户填事实', () {
    test('新建订阅：使用状态、自动续费初始为空，保存前必须选择', () {
      final ctl = SubscriptionFormCtl();
      expect(ctl['usage_status'], isNull);
      expect(ctl['auto_renew'], isNull);
      ctl.pickService(null, typedName: '虚构 Nimbus');
      final errors = ctl.draft().validate();
      expect(errors.keys, containsAll(['usage_status', 'auto_renew']));
      expect(errors.containsKey('service_id'), isFalse);
    });

    test('只提交部分字段的草稿不要求这两个字段（编辑时保持原值）', () {
      final d = SubscriptionDraft(
        serviceId: 'svc_1',
        fields: {'plan_name': 'Pro'},
      );
      expect(d.validate(), isEmpty);
    });

    testWidgets('记录余额默认"人工记录"，不冒充"实测"', (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          child: themed(
            Builder(
              builder: (context) => FButton(
                onPress: () => showBalanceEditor(
                  context,
                  entitlement: Entitlement.fromJson({
                    'id': 'ent_1',
                    'name': '生成积分',
                    'unit': '积分',
                    'version': 1,
                  }),
                ),
                child: const Text('打开'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('打开'));
      await tester.pumpAndSettle();
      expect(find.text('人工记录'), findsOneWidget);
      expect(find.text('实测'), findsNothing);
    });
  });

  test('#5 带时区的时间按本机时区取日期，与显示一致', () {
    const v = '2026-11-05T20:00:00Z';
    final local = DateTime.parse(v).toLocal();
    final day = parseFlexDate(v)!;
    expect(day, DateTime(local.year, local.month, local.day));
    expect(formatFlexDate(v), startsWith(isoDate(day)));
    // 只有日期、或时区未知：取字面日期
    expect(parseFlexDate('2026-11-05'), DateTime(2026, 11, 5));
    expect(parseFlexDate('2026-11-05T23:30'), DateTime(2026, 11, 5));
  });

  test('#6 PATCH 只提交改动的字段，不对没动的空字段发显式 null', () {
    expect(
      changedFields(
        {'name': '旧名', 'description': null, 'notes': '', 'tags': <String>[]},
        {'name': '新名', 'description': null, 'notes': null, 'tags': <String>[]},
      ),
      {'name': '新名'},
    );
    expect(changedFields({'notes': '有内容'}, {'notes': ''}), {
      'notes': null,
    }, reason: '清空是有意的修改');
  });

  testWidgets('#7 一个币种都没换算成功时不显示"≈ ¥0.00"', (tester) async {
    await tester.pumpWidget(
      themed(
        ConvertedNote(
          totals: const [CurrencyTotal(currency: 'USD', amount: '46.00')],
          converted: Converted.fromJson({
            'currency': 'CNY',
            'amount': null,
            'partial_amount': '0.00',
            'missing_rates': ['USD'],
            'rates_used': <Object>[],
          }),
        ),
      ),
    );
    expect(find.textContaining('≈'), findsNothing);
    expect(find.textContaining('缺 USD 汇率'), findsOneWidget);
  });

  testWidgets('#7 有可用汇率时显示换算并标注汇率日期', (tester) async {
    await tester.pumpWidget(
      themed(
        ConvertedNote(
          totals: const [
            CurrencyTotal(currency: 'USD', amount: '46.00'),
            CurrencyTotal(currency: 'CNY', amount: '118.00'),
          ],
          converted: Converted.fromJson({
            'currency': 'CNY',
            'amount': '445.06',
            'missing_rates': <Object>[],
            'rates_used': [
              {
                'from': 'USD',
                'to': 'CNY',
                'rate': '7.11',
                'as_of': '2026-11-01',
              },
            ],
          }),
        ),
      ),
    );
    expect(find.textContaining('445.06'), findsOneWidget);
    expect(find.textContaining('2026-11-01'), findsOneWidget);
  });

  test('#8 余额观测早于当前值时，提示没有更新当前余额', () {
    BalanceWriteResult r(bool latest) => BalanceWriteResult.fromJson({
      'result': 'created',
      'entity_type': 'balance_observations',
      'id': 'obs_1',
      'version': 1,
      'record': {'id': 'obs_1'},
      'is_latest': latest,
    });
    expect(balanceSavedMessage(r(true)), '已记录余额');
    expect(balanceSavedMessage(r(false)), contains('未更新当前值'));
  });

  test('#16 批次：已过失效日、30 天内、更远分开判断', () {
    String inDays(int d) => isoDate(today().add(Duration(days: d)));
    expect(batchExpiry(inDays(-10)), BatchExpiry.expired);
    expect(batchExpiry(inDays(5)), BatchExpiry.soon);
    expect(batchExpiry(inDays(400)), BatchExpiry.later);
    expect(batchExpiry(null), BatchExpiry.unknown);
  });

  testWidgets('#17 事件已过去时票根写"N 天前"，不出现负数', (tester) async {
    await tester.pumpWidget(
      themed(
        const SizedBox(
          width: 360,
          child: TicketCard(
            data: TicketData(
              id: 'sub_1',
              title: '虚构 Nimbus',
              tone: TicketTone.normal,
              daysLeft: -2,
              eventShort: '扣费',
            ),
          ),
        ),
      ),
    );
    expect(find.text('-2'), findsNothing);
    expect(find.text('2'), findsOneWidget);
    expect(find.text('天前'), findsOneWidget);
    expect(find.text('扣费已过'), findsOneWidget);
  });

  test('#18 小数按有效位显示，不把 0.004 显示成 0', () {
    expect(formatNumber(0.004), '0.004');
    expect(formatNumber(1260.5), '1,260.5');
    expect(formatNumber(2048), '2,048');
    expect(formatNumber(null), '未知');
    expect(plainDecimal(0.004), '0.004');
    expect(plainDecimal(12.345678), '12.345678');
  });

  test('#15 下拉选项重名时附上区分信息，每个选项都能选到', () {
    final items = uniqueSelectItems([
      ('ChatGPT（Plus）', 'sub_a', '工作号'),
      ('ChatGPT（Plus）', 'sub_b', '个人号'),
      ('Claude（Pro）', 'sub_c', null),
    ]);
    expect(items.values, ['sub_a', 'sub_b', 'sub_c']);
    expect(items.keys, contains('ChatGPT（Plus）（工作号）'));
    expect(items.keys, contains('Claude（Pro）'));
  });
}
