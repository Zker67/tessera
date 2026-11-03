import 'client.dart';

/// `GET /api/subscriptions` 的查询条件。实现了 `==`，可直接作为 provider family 参数。
class SubscriptionQuery {
  const SubscriptionQuery({
    this.q,
    this.serviceId,
    this.accountId,
    this.categoryId,
    this.tag,
    this.sourceType,
    this.usageStatus,
    this.autoRenew,
    this.creditBased,
    this.availability,
    this.needsAttention,
    this.includeArchived,
    this.sort = 'next_event',
    this.cursor,
    this.limit = 100,
  });

  /// 匹配服务名、套餐、显示名、用途等文本。
  final String? q;
  final String? serviceId;
  final String? accountId;
  final String? categoryId;
  final String? tag;
  final String? sourceType;
  final String? usageStatus;
  final String? autoRenew;
  final String? creditBased;
  final String? availability;
  final bool? needsAttention;
  final bool? includeArchived;

  /// `title` / `next_event` / `updated`。
  final String sort;
  final String? cursor;
  final int limit;

  Map<String, Object?> toQuery() => {
    'q': q,
    'service_id': serviceId,
    'account_id': accountId,
    'category_id': categoryId,
    'tag': tag,
    'source_type': sourceType,
    'usage_status': usageStatus,
    'auto_renew': autoRenew,
    'credit_based': creditBased,
    'availability': availability,
    'needs_attention': needsAttention,
    'include_archived': includeArchived,
    'sort': sort,
    'cursor': cursor,
    'limit': limit,
  };

  SubscriptionQuery copyWith({
    String? q,
    String? usageStatus,
    String? availability,
    bool? needsAttention,
    bool? includeArchived,
    String? sort,
    String? cursor,
    bool clearStatus = false,
  }) => SubscriptionQuery(
    q: q ?? this.q,
    serviceId: serviceId,
    accountId: accountId,
    categoryId: categoryId,
    tag: tag,
    sourceType: sourceType,
    usageStatus: clearStatus ? null : (usageStatus ?? this.usageStatus),
    autoRenew: autoRenew,
    creditBased: creditBased,
    availability: clearStatus ? null : (availability ?? this.availability),
    needsAttention: clearStatus
        ? null
        : (needsAttention ?? this.needsAttention),
    includeArchived: includeArchived ?? this.includeArchived,
    sort: sort ?? this.sort,
    cursor: cursor ?? this.cursor,
    limit: limit,
  );

  @override
  bool operator ==(Object other) =>
      other is SubscriptionQuery &&
      other.toQuery().toString() == toQuery().toString();

  @override
  int get hashCode => toQuery().toString().hashCode;
}

/// 订阅视图、详情、续费、余额、入口、按用途找服务。
extension SubscriptionsApi on TesseraApi {
  Future<Page<SubscriptionView>> subscriptions([
    SubscriptionQuery query = const SubscriptionQuery(),
  ]) async => Page.fromJson(
    await requestMap('GET', '/api/subscriptions', query: query.toQuery()),
    SubscriptionView.fromJson,
  );

  /// 取全部订阅（自动翻页）。
  Future<List<SubscriptionView>> allSubscriptions([
    SubscriptionQuery query = const SubscriptionQuery(),
  ]) async {
    final out = <SubscriptionView>[];
    String? cursor;
    do {
      final page = await subscriptions(query.copyWith(cursor: cursor));
      out.addAll(page.items);
      cursor = page.hasMore ? page.nextCursor : null;
    } while (cursor != null);
    return out;
  }

  Future<SubscriptionDetail> subscriptionDetail(String id) async =>
      SubscriptionDetail.fromJson(
        await requestMap('GET', '/api/subscriptions/$id'),
      );

  /// 在本系统记录续费状态（`on` / `off` / `not_applicable` / `unknown`）。
  /// 只改本系统记录，不会向服务商执行任何操作。
  Future<RenewalResult> setRenewal(
    String subscriptionId, {
    required String autoRenew,
    required int version,
    String? checkedAt,
    String? note,
    String? idempotencyKey,
  }) async => RenewalResult.fromJson(
    await requestMap(
      'POST',
      '/api/subscriptions/$subscriptionId/renewal',
      data: {
        'auto_renew': autoRenew,
        'version': version,
        'checked_at': ?checkedAt,
        'note': ?note,
      },
      headers: {'Idempotency-Key': idempotencyKey ?? newIdempotencyKey()},
    ),
  );

  /// 某个订阅或某条权益的余额视图。
  Future<List<BalanceView>> balances({
    String? subscriptionId,
    String? entitlementId,
  }) async {
    final list = await requestList(
      'GET',
      '/api/balances',
      query: {
        'subscription_id': subscriptionId,
        'entitlement_id': entitlementId,
      },
    );
    return [for (final b in list) BalanceView.fromJson(b)];
  }

  /// 追加一次余额观测。[value] 为 null 表示看到的是"未知"。
  /// [observedAt] 是实际看到数值的时间，不是录入时间。
  Future<BalanceWriteResult> recordBalance({
    required String entitlementId,
    required double? value,
    required String? observedAt,
    String? valueKind,
    String? sourceNote,
    String? idempotencyKey,
  }) async => BalanceWriteResult.fromJson(
    await requestMap(
      'POST',
      '/api/balances',
      data: {
        'entitlement_id': entitlementId,
        'value': value,
        'observed_at': observedAt,
        'value_kind': ?valueKind,
        'source_note': ?sourceNote,
      },
      headers: {'Idempotency-Key': idempotencyKey ?? newIdempotencyKey()},
    ),
  );

  /// 生效的入口：给 [subscriptionId] 时订阅专属入口覆盖服务级同类入口。
  Future<LinksResult> links({
    String? serviceId,
    String? subscriptionId,
  }) async => LinksResult.fromJson(
    await requestMap(
      'GET',
      '/api/links',
      query: {'service_id': serviceId, 'subscription_id': subscriptionId},
    ),
  );

  /// 按用途找服务。默认只返回有可用订阅的服务。
  Future<Page<ServiceSearchResult>> searchServices({
    String? q,
    String? tag,
    String? categoryId,
    bool availableOnly = true,
    bool includeArchived = false,
    String? cursor,
    int limit = 20,
  }) async => Page.fromJson(
    await requestMap(
      'GET',
      '/api/search/services',
      query: {
        'q': q,
        'tag': tag,
        'category_id': categoryId,
        'available_only': availableOnly,
        'include_archived': includeArchived,
        'cursor': cursor,
        'limit': limit,
      },
    ),
    ServiceSearchResult.fromJson,
  );
}
