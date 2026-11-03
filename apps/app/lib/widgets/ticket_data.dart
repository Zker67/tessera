import '../api/models.dart';
import '../util/format.dart';

export '../util/format.dart'
    show daysBetween, formatMoney, monthDay, parseFlexDate;

/// 票根的状态色调，对应 `.ui/components.md` 的状态表。
enum TicketTone { normal, urgent, trial, muted }

/// 印章：只有"需核对"和"已到期"盖章。
enum TicketStamp { review, expired }

/// 渲染一张票所需的数据，从 [SubscriptionView] 推导，不在这里计算业务口径。
class TicketData {
  const TicketData({
    required this.id,
    required this.title,
    this.plan,
    this.category,
    required this.tone,
    this.stamp,
    this.daysLeft,
    this.eventShort,
    this.eventDate,
    this.endDate,
    this.price,
    this.isPass = false,
  });

  final String id;
  final String title;
  final String? plan;
  final String? category;
  final TicketTone tone;
  final TicketStamp? stamp;

  /// 距下一个事件的天数；null 表示日期未知。
  final int? daysLeft;

  /// 事件简称：扣费 / 到期 / 截止 / 失效。
  final String? eventShort;

  /// `MM-DD`。
  final String? eventDate;

  /// 已到期订阅的结束日期 `MM-DD`。
  final String? endDate;

  /// 已格式化的价格，如 `US$20.00`；未知时为 null（不显示 0）。
  final String? price;
  final bool isPass;

  bool get expired => tone == TicketTone.muted;

  static const _ended = {'expired', 'revoked'};
  static const _pending = {'trial', 'pending_activation', 'pending_claim'};

  factory TicketData.fromView(SubscriptionView s, DateTime today) {
    final next = s.nextEvent;
    final eventDay = next == null ? null : parseFlexDate(next.at);
    final days = eventDay == null ? null : daysBetween(today, eventDay);
    final ended = _ended.contains(s.usageStatus);
    final tone = ended
        ? TicketTone.muted
        : _pending.contains(s.usageStatus)
        ? TicketTone.trial
        : (days != null && days <= 3)
        ? TicketTone.urgent
        : TicketTone.normal;
    final endDay = s.endAt == null ? null : parseFlexDate(s.endAt!);
    return TicketData(
      id: s.id,
      title: s.title.isNotEmpty ? s.title : s.serviceName,
      plan: s.planName,
      category: s.categoryName,
      tone: tone,
      stamp: ended
          ? TicketStamp.expired
          : (s.needsReview ? TicketStamp.review : null),
      daysLeft: ended ? null : days,
      eventShort: next == null ? null : eventShortLabel(next.eventType),
      eventDate: eventDay == null ? null : monthDay(eventDay),
      endDate: endDay == null ? null : monthDay(endDay),
      price: formatMoney(s.currentPriceAmount, s.currentPriceCurrency),
      isPass: s.sourceType == 'bundle_pass',
    );
  }
}

String eventShortLabel(String eventType) => switch (eventType) {
  'charge' => '扣费',
  'expiry' => '到期',
  'credit_expiry' => '失效',
  'claim_deadline' || 'activation_deadline' || 'cancel_deadline' => '截止',
  _ => '事件',
};
