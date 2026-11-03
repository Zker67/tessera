// 近期页的数据整理：把事件、提醒变成票根，按日期分组。只做展示整理，状态和天数以服务端为准。

import '../../api/client.dart';
import '../../util/format.dart';
import '../../widgets/ticket_data.dart';

const _ended = {'expired', 'revoked'};
const _pending = {'trial', 'pending_activation', 'pending_claim'};

/// 某个事件对应的票根：订阅的外观（分类、套餐、价格、印章）+ 这个事件的日期和剩余天数。
/// [daysLeft] 用服务端算好的值；[view] 为 null 时只用事件自带的标题。
TicketData eventTicket({
  required String subscriptionId,
  required String title,
  required String eventType,
  required String eventAt,
  required int? daysLeft,
  SubscriptionView? view,
}) {
  final ended = view != null && _ended.contains(view.usageStatus);
  final pending = view != null && _pending.contains(view.usageStatus);
  final tone = ended
      ? TicketTone.muted
      : pending
      ? TicketTone.trial
      : (daysLeft != null && daysLeft <= 3)
      ? TicketTone.urgent
      : TicketTone.normal;
  final day = parseFlexDate(eventAt);
  return TicketData(
    id: subscriptionId,
    title: view == null
        ? title
        : (view.title.isNotEmpty ? view.title : view.serviceName),
    plan: view?.planName,
    category: view?.categoryName,
    tone: tone,
    stamp: ended
        ? TicketStamp.expired
        : (view != null && view.needsReview ? TicketStamp.review : null),
    daysLeft: ended ? null : daysLeft,
    eventShort: eventShortLabel(eventType),
    eventDate: day == null ? null : monthDay(day),
    // 只有扣费事件显示价格；其他事件（到期、截止、失效）不附金额
    price: eventType == 'charge' && view != null ? chargePrice(view) : null,
    isPass: view?.sourceType == 'bundle_pass',
  );
}

/// 预计扣费的金额：与服务端预测口径一致，续费价优先、当前价兜底，币种跟随所选金额。
/// 两者都没有时返回 null（不显示金额，不当成 0）。
String? chargePrice(SubscriptionView view) {
  final renewal = view.renewalPriceAmount;
  if (renewal != null && renewal.isNotEmpty) {
    return formatMoney(renewal, view.renewalPriceCurrency);
  }
  final current = view.currentPriceAmount;
  if (current == null || current.isEmpty) return null;
  return formatMoney(current, view.currentPriceCurrency);
}

/// 同一天的事件。
class DayGroup {
  const DayGroup({required this.date, required this.events});

  /// 只有日期；无法解析时为 null（排在最后）。
  final DateTime? date;
  final List<UpcomingEvent> events;
}

/// 按事件日期分组，保持服务端的时间顺序。
List<DayGroup> groupByDay(List<UpcomingEvent> events) {
  final groups = <DayGroup>[];
  final index = <String, int>{};
  for (final e in events) {
    final d = parseFlexDate(e.eventAt);
    final key = d == null ? '?' : isoDate(d);
    final i = index[key];
    if (i == null) {
      index[key] = groups.length;
      groups.add(DayGroup(date: d, events: [e]));
    } else {
      groups[i].events.add(e);
    }
  }
  return groups;
}

const _weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

String weekdayLabel(DateTime d) => _weekdays[d.weekday - 1];

/// 骨架屏用的假数据。
UpcomingSummary skeletonUpcoming() => UpcomingSummary.fromJson({
  'window_days': 30,
  'events': [
    for (var i = 0; i < 4; i++)
      {
        'event_type': 'charge',
        'subscription_id': 'sk_$i',
        'event_at': '2026-11-0${i + 3}',
        'title': '订阅名称',
        'label': '预计扣费',
        'days_left': i + 1,
      },
  ],
  'review_items': <Object>[],
  'stale_balances': <Object>[],
});
