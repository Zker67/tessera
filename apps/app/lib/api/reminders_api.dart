import 'client.dart';

/// `GET /api/reminder-jobs` 的查询条件。实现了 `==`，可直接作为 provider family 参数。
class ReminderJobQuery {
  const ReminderJobQuery({
    this.status = const [],
    this.channel,
    this.subscriptionId,
    this.unacknowledgedOnly = false,
    this.descending = false,
    this.cursor,
    this.limit = 100,
  });

  /// 站内、已发送、未处理：近期页"未处理提醒"。
  static const unhandledInApp = ReminderJobQuery(
    status: ['sent'],
    channel: 'in_app',
    unacknowledgedOnly: true,
  );

  /// `pending` / `sent` / `failed` / `cancelled`，空表示全部。
  final List<String> status;

  /// `in_app` / `ntfy`。
  final String? channel;
  final String? subscriptionId;
  final bool unacknowledgedOnly;

  /// 按计划时间倒序。
  final bool descending;
  final String? cursor;
  final int limit;

  Map<String, Object?> toQuery() => {
    'status': status.isEmpty ? null : status.join(','),
    'channel': channel,
    'subscription_id': subscriptionId,
    'unacknowledged_only': unacknowledgedOnly ? true : null,
    'order': descending ? 'desc' : null,
    'cursor': cursor,
    'limit': limit,
  };

  @override
  bool operator ==(Object other) =>
      other is ReminderJobQuery &&
      other.toQuery().toString() == toQuery().toString();

  @override
  int get hashCode => toQuery().toString().hashCode;
}

/// 提醒任务。
extension RemindersApi on TesseraApi {
  Future<Page<ReminderJob>> reminderJobs([
    ReminderJobQuery query = const ReminderJobQuery(),
  ]) async => Page.fromJson(
    await requestMap('GET', '/api/reminder-jobs', query: query.toQuery()),
    ReminderJob.fromJson,
  );

  /// 重试失败的任务。
  Future<ReminderJob> retryReminderJob(String id) async => ReminderJob.fromJson(
    await requestMap('POST', '/api/reminder-jobs/$id/retry'),
  );

  /// 把站内提醒标记为已处理。
  Future<ReminderJob> acknowledgeReminderJob(String id) async =>
      ReminderJob.fromJson(
        await requestMap('POST', '/api/reminder-jobs/$id/acknowledge'),
      );
}
