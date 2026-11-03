import 'package:flutter_test/flutter_test.dart';
import 'package:tessera_app/api/client.dart';
import 'package:tessera_app/widgets/ticket_data.dart';

Map<String, dynamic> _view({
  String usage = 'active',
  String availability = 'available',
  Map<String, dynamic>? next,
  String? amount = '20.00',
  String? currency = 'USD',
  Map<String, dynamic>? monthly,
  String source = 'self_purchase',
}) => {
  'id': 'sub_01TEST',
  'version': 3,
  'title': 'Lumen AI Pro',
  'plan_name': 'Pro',
  'usage_status': usage,
  'auto_renew': 'on',
  'source_type': source,
  'credit_based': 'unknown',
  'availability': availability,
  'attention': availability == 'needs_review'
      ? [
          {'code': 'auto_renew_unknown', 'message': '续费状态未知，日期已知'},
        ]
      : [],
  'next_event': next,
  'monthly_equivalent':
      monthly ??
      {
        'amount': null,
        'currency': null,
        'basis': 'unknown',
        'explanation': '无法折算',
      },
  'current_price_amount': amount,
  'current_price_currency': currency,
  'billing_cycle': 'monthly',
  'end_at': '2026-10-01',
  'service': {
    'id': 'svc_01TEST',
    'name': 'Lumen AI',
    'category_id': null,
    'category_name': 'AI 工具',
    'tags': ['写作'],
    'archived': false,
  },
};

void main() {
  final today = DateTime(2026, 11, 2);

  group('SubscriptionView.fromJson', () {
    test('金额保持字符串；月均未知保持 null，不变成 0', () {
      final s = SubscriptionView.fromJson(_view());
      expect(s.currentPriceAmount, '20.00');
      expect(s.currentPriceAmount, isA<String>());
      expect(s.monthly.amount, isNull);
      expect(s.monthly.basis, 'unknown');
      expect(s.serviceName, 'Lumen AI');
      expect(s.categoryName, 'AI 工具');
      expect(s.version, 3);
    });

    test('需核对的待核对项被解析', () {
      final s = SubscriptionView.fromJson(_view(availability: 'needs_review'));
      expect(s.needsReview, isTrue);
      expect(s.attention.single.code, 'auto_renew_unknown');
    });

    test('缺字段时使用"未知"，不抛错', () {
      final s = SubscriptionView.fromJson({'id': 'sub_x'});
      expect(s.usageStatus, 'unknown');
      expect(s.nextEvent, isNull);
      expect(s.monthly.amount, isNull);
    });

    test('分页', () {
      final page = Page.fromJson({
        'items': [_view()],
        'total': 1,
        'has_more': false,
        'next_cursor': null,
      }, SubscriptionView.fromJson);
      expect(page.items, hasLength(1));
      expect(page.hasMore, isFalse);
    });
  });

  group('TicketData.fromView', () {
    test('3 天内为紧急', () {
      final d = TicketData.fromView(
        SubscriptionView.fromJson(
          _view(
            next: {'event_type': 'charge', 'label': '预计扣费', 'at': '2026-11-05'},
          ),
        ),
        today,
      );
      expect(d.tone, TicketTone.urgent);
      expect(d.daysLeft, 3);
      expect(d.eventShort, '扣费');
      expect(d.eventDate, '11-05');
      expect(d.price, 'US\$20.00');
    });

    test('试用为黄色票根', () {
      final d = TicketData.fromView(
        SubscriptionView.fromJson(
          _view(
            usage: 'trial',
            next: {
              'event_type': 'cancel_deadline',
              'label': '取消截止',
              'at': '2026-11-20T10:00',
            },
          ),
        ),
        today,
      );
      expect(d.tone, TicketTone.trial);
      expect(d.daysLeft, 18);
      expect(d.eventShort, '截止');
    });

    test('已到期盖灰章，不显示倒计时', () {
      final d = TicketData.fromView(
        SubscriptionView.fromJson(_view(usage: 'expired')),
        today,
      );
      expect(d.tone, TicketTone.muted);
      expect(d.stamp, TicketStamp.expired);
      expect(d.daysLeft, isNull);
      expect(d.endDate, '10-01');
    });

    test('需核对盖红章；日期未知时天数为 null', () {
      final d = TicketData.fromView(
        SubscriptionView.fromJson(_view(availability: 'needs_review')),
        today,
      );
      expect(d.stamp, TicketStamp.review);
      expect(d.daysLeft, isNull);
    });

    test('价格未知不显示 0；币种未知时标注', () {
      expect(formatMoney(null, 'USD'), isNull);
      expect(formatMoney('12.00', null), '12.00（币种未知）');
      expect(formatMoney('68.00', 'CNY'), '¥68.00');
      expect(formatMoney('5.00', 'SEK'), '5.00 SEK');
    });

    test('Pass 标记', () {
      final d = TicketData.fromView(
        SubscriptionView.fromJson(_view(source: 'bundle_pass')),
        today,
      );
      expect(d.isPass, isTrue);
    });
  });

  test('服务器地址规范化', () {
    expect(
      normalizeServerUrl(' tessera.example.net/ '),
      'https://tessera.example.net',
    );
    expect(
      normalizeServerUrl('http://192.168.1.10:3000//'),
      'http://192.168.1.10:3000',
    );
  });
}
