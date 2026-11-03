// 订阅线的写操作。只做"界面意图 → 接口调用"的转换，不含业务规则（规则全在服务端）。
// 页面通过这些函数写入，集成测试也直接调用它们，保证测到的就是界面走的路径。

import '../../api/client.dart';
import '../../util/format.dart';
import '../../util/patch.dart';

export '../../util/patch.dart';

/// 新建 / 编辑订阅的草稿。
///
/// 一次保存可能依次写入：服务（新服务名时新建，或修改已有服务的分类 / 标签）→ 账号（新账号时）→ 订阅。
/// 新建出来的服务和账号 id 会回填到草稿里，失败后重试不会重复新建。
class SubscriptionDraft {
  SubscriptionDraft({
    this.serviceId,
    this.serviceName,
    this.serviceVersion,
    this.serviceCategoryId,
    this.originalCategoryId,
    List<String>? tags,
    List<String>? originalTags,
    this.accountId,
    this.newAccountAlias,
    Map<String, dynamic>? fields,
  }) : tags = tags ?? [],
       originalTags = originalTags ?? const [],
       fields = fields ?? {};

  /// 已有服务；为 null 时按 [serviceName] 新建。
  String? serviceId;
  String? serviceName;
  int? serviceVersion;
  String? serviceCategoryId;
  final String? originalCategoryId;
  List<String> tags;
  final List<String> originalTags;

  /// 已有账号；[newAccountAlias] 不为空时新建账号。
  String? accountId;
  String? newAccountAlias;

  /// 订阅自身的字段（服务端字段名）。
  Map<String, dynamic> fields;

  /// 每一步各自的幂等键：同一次编辑重试时复用；新建内容变了（改了服务名 / 账号名）时换新键。
  String serviceKey = newIdempotencyKey();
  String accountKey = newIdempotencyKey();
  final String subscriptionKey = newIdempotencyKey();

  /// 本草稿此前新建出来的服务和账号（失败后重试时沿用；名字改了就不再沿用）。
  String? createdServiceId;
  String? createdServiceName;
  String? createdAccountId;
  String? createdAccountAlias;
  String? createdAccountServiceId;

  void _forgetCreatedService() {
    createdServiceId = null;
    createdServiceName = null;
    serviceKey = newIdempotencyKey();
    // 账号挂在服务下，服务换了，之前新建的账号也不能再用
    _forgetCreatedAccount();
  }

  void _forgetCreatedAccount() {
    if (createdAccountId != null && accountId == createdAccountId) {
      accountId = null;
    }
    createdAccountId = null;
    createdAccountAlias = null;
    createdAccountServiceId = null;
    accountKey = newIdempotencyKey();
  }

  bool get serviceMetaChanged =>
      serviceId != null &&
      (!sameValue(serviceCategoryId, originalCategoryId) ||
          !sameValue(tags, originalTags));

  /// 本地校验：服务必填；表单里的使用状态、自动续费必须由用户选择（可以选"未知"），
  /// 不替用户填默认值。返回字段 → 错误。
  Map<String, String> validate() => {
    if (serviceId == null && (serviceName ?? '').trim().isEmpty)
      'service_id': '选择已有服务，或输入新服务名',
    for (final e in _requiredChoices.entries)
      if (fields.containsKey(e.key) && normEmpty(fields[e.key]) == null)
        e.key: e.value,
  };

  static const _requiredChoices = {
    'usage_status': '请选择使用状态',
    'auto_renew': '请选择自动续费',
  };
}

/// 保存订阅，返回订阅 id。[existing] 为空时新建。
///
/// 编辑时只提交相对 [existing]（打开表单时读到的记录）改动过的字段，带 [existing] 的版本；
/// 版本冲突（409）原样抛出，由界面刷新后让用户在最新数据上重新编辑。
Future<String> saveSubscription(
  TesseraApi api,
  SubscriptionDraft d, {
  SubscriptionView? existing,
}) async {
  final local = d.validate();
  if (local.isNotEmpty) {
    throw ApiException(
      code: 'validation_failed',
      message: local.values.first,
      details: {
        'issues': [
          for (final e in local.entries) {'field': e.key, 'message': e.value},
        ],
      },
    );
  }

  // 1. 服务
  // 首次保存时新建过服务、之后用户改了服务名：不能把订阅挂到旧名字的服务上
  if (d.createdServiceId != null &&
      d.serviceId == d.createdServiceId &&
      (d.serviceName ?? '').trim() != d.createdServiceName) {
    d.serviceId = null;
    d._forgetCreatedService();
  }
  if (d.serviceId == null) {
    final created = await api.createRecord(
      RecordType.services,
      withoutEmpty({
        'name': d.serviceName!.trim(),
        'category_id': d.serviceCategoryId,
        'tags': d.tags,
      }),
      idempotencyKey: d.serviceKey,
    );
    d.serviceId = created.id;
    d.createdServiceId = created.id;
    d.createdServiceName = d.serviceName!.trim();
  } else if (d.serviceMetaChanged && d.serviceVersion != null) {
    final r = await api.updateRecord(
      RecordType.services,
      d.serviceId!,
      version: d.serviceVersion!,
      data: {'category_id': d.serviceCategoryId, 'tags': d.tags},
    );
    d.serviceVersion = r.version;
  }

  // 2. 账号
  // 之前新建的账号挂在别的服务下（用户换了服务）：不再沿用
  if (d.createdAccountId != null && d.createdAccountServiceId != d.serviceId) {
    d._forgetCreatedAccount();
  }
  final alias = d.newAccountAlias?.trim();
  if (alias != null && alias.isNotEmpty) {
    if (d.createdAccountId != null && alias == d.createdAccountAlias) {
      // 重试：沿用这份草稿已经新建的账号
      d.accountId = d.createdAccountId;
    } else {
      if (d.createdAccountId != null) d._forgetCreatedAccount();
      final created = await api.createRecord(RecordType.accounts, {
        'service_id': d.serviceId,
        'alias': alias,
      }, idempotencyKey: d.accountKey);
      d.accountId = created.id;
      d.createdAccountId = created.id;
      d.createdAccountAlias = alias;
      d.createdAccountServiceId = d.serviceId;
    }
    d.newAccountAlias = null;
  }

  // 3. 订阅
  final data = {...d.fields, 'account_id': d.accountId};
  if (existing == null) {
    final created = await api.createRecord(
      RecordType.subscriptions,
      withoutEmpty({...data, 'service_id': d.serviceId}),
      idempotencyKey: d.subscriptionKey,
    );
    return created.id;
  }
  final patch = changedFields(existing.raw, data);
  if (patch.isEmpty) return existing.id;
  await api.updateRecord(
    RecordType.subscriptions,
    existing.id,
    version: existing.version,
    data: patch,
  );
  return existing.id;
}

/// 在本系统记录"关闭续费"。不会向服务商执行任何操作。
Future<RenewalResult> closeRenewal(TesseraApi api, SubscriptionView s) =>
    api.setRenewal(
      s.id,
      autoRenew: 'off',
      version: s.version,
      checkedAt: isoDate(today()),
    );

Future<WriteResult> archiveSubscription(TesseraApi api, SubscriptionView s) =>
    api.deleteRecord(
      RecordType.subscriptions,
      s.id,
      version: s.version,
      mode: DeleteMode.archive,
    );

Future<WriteResult> restoreSubscription(TesseraApi api, SubscriptionView s) =>
    api.deleteRecord(
      RecordType.subscriptions,
      s.id,
      version: s.version,
      mode: DeleteMode.restore,
    );

/// 彻底删除（只用于录错的记录）。会一并删除它自己的权益、付款、入口和提醒规则。
Future<WriteResult> deleteSubscription(TesseraApi api, SubscriptionView s) =>
    api.deleteRecord(
      RecordType.subscriptions,
      s.id,
      version: s.version,
      mode: DeleteMode.delete,
    );

/// 子记录（权益、批次、付款、入口、用途、提醒规则）的新建或编辑。
///
/// [existing] 为空时新建（去掉空值，带 [idempotencyKey]）；否则只提交改动的字段。
Future<WriteResult?> saveRecord(
  TesseraApi api,
  String type,
  Map<String, dynamic> data, {
  Rec? existing,
  String? idempotencyKey,
}) async {
  if (existing == null) {
    return api.createRecord(
      type,
      withoutEmpty(data),
      idempotencyKey: idempotencyKey,
    );
  }
  final patch = changedFields(existing.raw, data);
  if (patch.isEmpty) return null;
  return api.updateRecord(
    type,
    existing.id,
    version: existing.version,
    data: patch,
  );
}

/// 删除子记录（按服务端默认方式：不可归档的类型直接删除）。
Future<WriteResult> deleteChild(TesseraApi api, String type, Rec record) =>
    api.deleteRecord(type, record.id, version: record.version);

/// 记录一次余额观测。[value] 为 null 表示看到的是"未知"。
Future<BalanceWriteResult> recordBalanceFor(
  TesseraApi api, {
  required String entitlementId,
  required double? value,
  required String? observedAt,
  String? valueKind,
  String? sourceNote,
  String? idempotencyKey,
}) => api.recordBalance(
  entitlementId: entitlementId,
  value: value,
  observedAt: observedAt,
  valueKind: valueKind,
  sourceNote: sourceNote,
  idempotencyKey: idempotencyKey,
);

/// 当前本地时间，`YYYY-MM-DDTHH:mm`（时区未知，服务端按设置里的时区理解）。
String nowLocal() {
  final n = DateTime.now();
  String two(int v) => v.toString().padLeft(2, '0');
  return '${isoDate(n)}T${two(n.hour)}:${two(n.minute)}';
}
