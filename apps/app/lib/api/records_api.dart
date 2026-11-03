import 'client.dart';

/// 删除方式：服务、账号、订阅默认归档；`delete` 只用于录错的记录。
enum DeleteMode { archive, restore, delete }

/// 通用记录 `/api/records/:type` 的增删改查，以及常用类型的便捷读取。
extension RecordsApi on TesseraApi {
  Future<Page<Map<String, dynamic>>> listRecords(
    String type, {
    Map<String, String> filters = const {},
    bool includeArchived = false,
    String? cursor,
    int limit = 100,
  }) async => Page.fromJson(
    await requestMap(
      'GET',
      '/api/records/$type',
      query: {
        ...filters,
        'include_archived': includeArchived ? true : null,
        'cursor': cursor,
        'limit': limit,
      },
    ),
    (m) => m,
  );

  /// 取某类记录的全部（自动翻页），并转成类型化对象。
  Future<List<T>> listAll<T>(
    String type,
    T Function(Map<String, dynamic>) fromJson, {
    Map<String, String> filters = const {},
    bool includeArchived = false,
  }) async {
    final out = <T>[];
    String? cursor;
    do {
      final page = await listRecords(
        type,
        filters: filters,
        includeArchived: includeArchived,
        cursor: cursor,
      );
      out.addAll(page.items.map(fromJson));
      cursor = page.hasMore ? page.nextCursor : null;
    } while (cursor != null);
    return out;
  }

  Future<Map<String, dynamic>> getRecord(String type, String id) =>
      requestMap('GET', '/api/records/$type/$id');

  /// 新建记录。[idempotencyKey] 用于重试去重：同一次操作重试时传同一个值。
  Future<WriteResult> createRecord(
    String type,
    Map<String, dynamic> data, {
    String? idempotencyKey,
  }) async => WriteResult.fromJson(
    await requestMap(
      'POST',
      '/api/records/$type',
      data: data,
      headers: {'Idempotency-Key': idempotencyKey ?? newIdempotencyKey()},
    ),
  );

  /// 部分更新：只提交要修改的字段；显式 null 表示清空。必须带读取时的 [version]，
  /// 不一致时抛 [ApiException]（`isVersionConflict`，`current` 为服务端当前记录）。
  Future<WriteResult> updateRecord(
    String type,
    String id, {
    required int version,
    required Map<String, dynamic> data,
  }) async => WriteResult.fromJson(
    await requestMap(
      'PATCH',
      '/api/records/$type/$id',
      data: {'version': version, 'data': data},
    ),
  );

  /// 归档 / 恢复 / 删除。不传 [mode] 时按服务端默认（可归档类型为归档）。
  Future<WriteResult> deleteRecord(
    String type,
    String id, {
    required int version,
    DeleteMode? mode,
  }) async => WriteResult.fromJson(
    await requestMap(
      'DELETE',
      '/api/records/$type/$id',
      query: {'version': version, 'mode': mode?.name},
    ),
  );

  // ---------- 常用类型 ----------

  Future<List<Service>> services({bool includeArchived = false}) => listAll(
    RecordType.services,
    Service.fromJson,
    includeArchived: includeArchived,
  );

  Future<List<Account>> accounts({
    String? serviceId,
    bool includeArchived = false,
  }) => listAll(
    RecordType.accounts,
    Account.fromJson,
    filters: {'service_id': ?serviceId},
    includeArchived: includeArchived,
  );

  Future<List<Category>> categories() =>
      listAll(RecordType.categories, Category.fromJson);

  Future<List<Tag>> tags() => listAll(RecordType.tags, Tag.fromJson);

  Future<List<ExchangeRate>> exchangeRates() =>
      listAll(RecordType.exchangeRates, ExchangeRate.fromJson);

  Future<List<Entitlement>> entitlements(String subscriptionId) => listAll(
    RecordType.entitlements,
    Entitlement.fromJson,
    filters: {'subscription_id': subscriptionId},
  );

  Future<List<Payment>> payments(String subscriptionId) => listAll(
    RecordType.payments,
    Payment.fromJson,
    filters: {'subscription_id': subscriptionId},
  );

  Future<List<CreditBatch>> creditBatches(String entitlementId) => listAll(
    RecordType.creditBatches,
    CreditBatch.fromJson,
    filters: {'entitlement_id': entitlementId},
  );

  Future<List<UseCase>> useCases(String serviceId) => listAll(
    RecordType.useCases,
    UseCase.fromJson,
    filters: {'service_id': serviceId},
  );

  /// 某服务的入口记录（含服务级和订阅专属）。
  Future<List<LinkItem>> linkRecords(String serviceId) => listAll(
    RecordType.links,
    LinkItem.fromJson,
    filters: {'service_id': serviceId},
  );

  /// 提醒规则：不给 [subscriptionId] 时返回全部，调用方按 `subscriptionId == null` 区分全局规则。
  Future<List<ReminderRule>> reminderRules({String? subscriptionId}) => listAll(
    RecordType.reminderRules,
    ReminderRule.fromJson,
    filters: {'subscription_id': ?subscriptionId},
  );
}
