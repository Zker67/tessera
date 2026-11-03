import 'client.dart';

/// `GET /api/spending` 的查询条件。实现了 `==`，可直接作为 provider family 参数。
class SpendingQuery {
  const SpendingQuery({
    this.from,
    this.to,
    this.forecastDays,
    this.displayCurrency,
    this.noConversion = false,
  });

  /// `YYYY-MM-DD`，含当天。
  final String? from;
  final String? to;

  /// 预计扣费的时间窗（天），服务端默认 365。
  final int? forecastDays;

  /// 换算展示币种；不给时用服务端设置。
  final String? displayCurrency;

  /// 为 true 时不做换算（`display_currency=none`）。
  final bool noConversion;

  Map<String, Object?> toQuery() => {
    'from': from,
    'to': to,
    'forecast_days': forecastDays,
    'display_currency': noConversion ? 'none' : displayCurrency,
  };

  @override
  bool operator ==(Object other) =>
      other is SpendingQuery &&
      other.toQuery().toString() == toQuery().toString();

  @override
  int get hashCode => toQuery().toString().hashCode;
}

/// 待处理事项与费用摘要。
extension OverviewApi on TesseraApi {
  /// 未来 [days] 天的事件、需要核对的订阅、需要更新的余额。
  Future<UpcomingSummary> upcoming({int days = 30}) async =>
      UpcomingSummary.fromJson(
        await requestMap('GET', '/api/upcoming', query: {'days': days}),
      );

  Future<SpendingSummary> spending([
    SpendingQuery query = const SpendingQuery(),
  ]) async => SpendingSummary.fromJson(
    await requestMap('GET', '/api/spending', query: query.toQuery()),
  );
}
