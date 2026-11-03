// 手写的接口模型。字段名与服务端 JSON 一致（snake_case），以 packages/core 的真实返回为准。
// 约定：金额保持十进制字符串，不转浮点；服务端给 null 表示未知，这里也保持 null。
// 日期保持灵活精度字符串（`YYYY-MM-DD` / `YYYY-MM-DDTHH:mm` / 带时区），解析见 util/format.dart。

import 'json.dart';

export 'detail_models.dart';
export 'json.dart' show Rec;
export 'record_models.dart';
export 'summary_models.dart';

class Health {
  const Health({required this.status, required this.service});

  final String status;
  final String service;

  bool get isTessera => service == 'tessera' && status == 'ok';

  factory Health.fromJson(Map<String, dynamic> json) => Health(
    status: jStr(json['status']) ?? '',
    service: jStr(json['service']) ?? '',
  );
}

class SessionInfo {
  const SessionInfo({required this.authenticated, this.via, this.deviceId});

  final bool authenticated;

  /// `cookie` / `app` / null。
  final String? via;
  final String? deviceId;

  factory SessionInfo.fromJson(Map<String, dynamic> json) => SessionInfo(
    authenticated: json['authenticated'] == true,
    via: jStr(json['via']),
    deviceId: jStr(json['device_id']),
  );
}

class AppDevice {
  const AppDevice({
    required this.id,
    required this.name,
    required this.platform,
    required this.createdAt,
    this.lastUsedAt,
    this.revokedAt,
  });

  final String id;
  final String name;

  /// `android` / `windows` / `other`。
  final String platform;
  final String createdAt;
  final String? lastUsedAt;
  final String? revokedAt;

  bool get revoked => revokedAt != null;

  factory AppDevice.fromJson(Map<String, dynamic> json) => AppDevice(
    id: jStr(json['id']) ?? '',
    name: jStr(json['name']) ?? '',
    platform: jStr(json['platform']) ?? 'other',
    createdAt: jStr(json['created_at']) ?? '',
    lastUsedAt: jStr(json['last_used_at']),
    revokedAt: jStr(json['revoked_at']),
  );
}

class AppTokenResult {
  const AppTokenResult({required this.token, required this.device});

  final String token;
  final AppDevice device;

  factory AppTokenResult.fromJson(Map<String, dynamic> json) => AppTokenResult(
    token: jStr(json['token']) ?? '',
    device: AppDevice.fromJson(jMap(json['device'])),
  );
}

class Attention {
  const Attention({required this.code, required this.message});

  final String code;
  final String message;

  factory Attention.fromJson(Map<String, dynamic> json) => Attention(
    code: jStr(json['code']) ?? '',
    message: jStr(json['message']) ?? '',
  );
}

class NextEvent {
  const NextEvent({
    required this.eventType,
    required this.label,
    required this.at,
  });

  /// `charge` / `expiry` / `claim_deadline` / `activation_deadline` / `cancel_deadline` / `credit_expiry`。
  final String eventType;
  final String label;

  /// 灵活精度日期：`YYYY-MM-DD`、`YYYY-MM-DDTHH:mm`，或带时区。
  final String at;

  factory NextEvent.fromJson(Map<String, dynamic> json) => NextEvent(
    eventType: jStr(json['event_type']) ?? '',
    label: jStr(json['label']) ?? '',
    at: jStr(json['at']) ?? '',
  );
}

class MonthlyEquivalent {
  const MonthlyEquivalent({
    this.amount,
    this.currency,
    required this.basis,
    this.explanation,
  });

  /// 十进制字符串；null 表示无法折算（未知），不是 0。
  final String? amount;
  final String? currency;

  /// `payment_coverage` / `current_price` / `included_in_parent` / `legacy` / `one_time` / `unknown`。
  final String basis;
  final String? explanation;

  factory MonthlyEquivalent.fromJson(Map<String, dynamic> json) =>
      MonthlyEquivalent(
        amount: jStr(json['amount']),
        currency: jStr(json['currency']),
        basis: jStr(json['basis']) ?? 'unknown',
        explanation: jStr(json['explanation']),
      );
}

/// 视图里的日期描述 `{ value, precision, time_zone_assumed }`。
class DateInfo {
  const DateInfo({required this.value, this.precision, this.timeZoneAssumed});

  final String value;

  /// `date` / `datetime_local` / `datetime_offset`。
  final String? precision;

  /// 没有时区的值换算时采用的默认时区；明确时区时为 null。
  final String? timeZoneAssumed;

  static DateInfo? fromJson(Object? json) {
    final m = jMapOrNull(json);
    if (m == null) return null;
    return DateInfo(
      value: jStr(m['value']) ?? '',
      precision: jStr(m['precision']),
      timeZoneAssumed: jStr(m['time_zone_assumed']),
    );
  }
}

class ServiceRef {
  const ServiceRef({
    required this.id,
    required this.name,
    this.categoryId,
    this.categoryName,
    this.tags = const [],
    this.archived = false,
  });

  final String id;
  final String name;
  final String? categoryId;
  final String? categoryName;
  final List<String> tags;
  final bool archived;

  factory ServiceRef.fromJson(Map<String, dynamic> json) => ServiceRef(
    id: jStr(json['id']) ?? '',
    name: jStr(json['name']) ?? '',
    categoryId: jStr(json['category_id']),
    categoryName: jStr(json['category_name']),
    tags: jStrings(json['tags']),
    archived: jBool(json['archived']),
  );
}

class AccountRef {
  const AccountRef({required this.id, required this.alias, this.workspaceName});

  final String id;
  final String alias;
  final String? workspaceName;

  static AccountRef? fromJson(Object? json) {
    final m = jMapOrNull(json);
    if (m == null) return null;
    return AccountRef(
      id: jStr(m['id']) ?? '',
      alias: jStr(m['alias']) ?? '',
      workspaceName: jStr(m['workspace_name']),
    );
  }
}

class ParentRef {
  const ParentRef({
    required this.id,
    required this.title,
    this.endAt,
    required this.usageStatus,
  });

  final String id;
  final String title;
  final String? endAt;
  final String usageStatus;

  static ParentRef? fromJson(Object? json) {
    final m = jMapOrNull(json);
    if (m == null) return null;
    return ParentRef(
      id: jStr(m['id']) ?? '',
      title: jStr(m['title']) ?? '',
      endAt: jStr(m['end_at']),
      usageStatus: jStr(m['usage_status']) ?? 'unknown',
    );
  }
}

/// 订阅视图（`GET /api/subscriptions` 列表项，也是详情里的 `subscription`）。
///
/// 包含订阅表的全部原始字段（[raw]，编辑表单用）以及服务端推导的字段。
class SubscriptionView extends Rec {
  SubscriptionView(super.raw)
    : service = ServiceRef.fromJson(jMap(raw['service'])),
      account = AccountRef.fromJson(raw['account']),
      parent = ParentRef.fromJson(raw['parent']),
      attention = [
        for (final a in jMaps(raw['attention'])) Attention.fromJson(a),
      ],
      nextEvent = jMapOrNull(raw['next_event']) == null
          ? null
          : NextEvent.fromJson(jMap(raw['next_event'])),
      monthly = MonthlyEquivalent.fromJson(jMap(raw['monthly_equivalent'])),
      dates = {
        for (final e in jMap(raw['dates']).entries)
          e.key: ?DateInfo.fromJson(e.value),
      };

  factory SubscriptionView.fromJson(Map<String, dynamic> json) =>
      SubscriptionView(json);

  final ServiceRef service;
  final AccountRef? account;
  final ParentRef? parent;
  final List<Attention> attention;
  final NextEvent? nextEvent;
  final MonthlyEquivalent monthly;

  /// 各日期字段的精度描述（`start_at`、`end_at`、`next_charge_at` 等）。
  final Map<String, DateInfo> dates;

  /// 服务端给出的显示标题（显示名或服务名）。
  String get title => str('title') ?? service.name;
  String get serviceName => service.name;
  String? get categoryName => service.categoryName;
  String? get displayName => str('display_name');
  String? get planName => str('plan_name');
  String get usageStatus => str('usage_status') ?? 'unknown';
  String get autoRenew => str('auto_renew') ?? 'unknown';
  String get sourceType => str('source_type') ?? 'unknown';
  String? get sourceName => str('source_name');
  String get creditBased => str('credit_based') ?? 'unknown';
  String get validityKind => str('validity_kind') ?? 'unknown';
  String get parentDependency => str('parent_dependency') ?? 'unknown';
  String? get parentSubscriptionId => str('parent_subscription_id');
  String? get accountId => str('account_id');
  String get serviceId => str('service_id') ?? service.id;

  /// `available` / `unavailable` / `pending` / `needs_review` / `unknown`。
  String get availability => str('availability') ?? 'unknown';
  String? get availabilityBasis => str('availability_basis');
  String get billingCycle => str('billing_cycle') ?? 'unknown';
  int? get billingCycleMonths => jInt(raw['billing_cycle_months']);
  String? get cycleAnchor => str('cycle_anchor');
  String? get currentPriceAmount => str('current_price_amount');
  String? get currentPriceCurrency => str('current_price_currency');
  String? get renewalPriceAmount => str('renewal_price_amount');
  String? get renewalPriceCurrency => str('renewal_price_currency');
  String? get listPriceAmount => str('list_price_amount');
  String? get listPriceCurrency => str('list_price_currency');
  String? get startAt => str('start_at');
  String? get endAt => str('end_at');
  String? get nextChargeAt => str('next_charge_at');
  String? get claimDeadline => str('claim_deadline');
  String? get activationDeadline => str('activation_deadline');
  String? get activatedAt => str('activated_at');
  String? get cancelDeadline => str('cancel_deadline');
  String? get autoRenewCheckedAt => str('auto_renew_checked_at');
  String? get notes => str('notes');
  String? get archivedAt => str('archived_at');
  bool get archived => archivedAt != null;

  bool get needsReview => availability == 'needs_review';
  bool get isPass => sourceType == 'bundle_pass';
  bool get ended => usageStatus == 'expired' || usageStatus == 'revoked';
}

/// 服务端分页 `{ items, total, has_more, next_cursor }`。
class Page<T> {
  const Page({
    required this.items,
    required this.total,
    required this.hasMore,
    this.nextCursor,
  });

  final List<T> items;
  final int total;
  final bool hasMore;
  final String? nextCursor;

  factory Page.fromJson(
    Map<String, dynamic> json,
    T Function(Map<String, dynamic>) item,
  ) => Page(
    items: [for (final e in jMaps(json['items'])) item(e)],
    total: jInt(json['total']) ?? 0,
    hasMore: json['has_more'] == true,
    nextCursor: jStr(json['next_cursor']),
  );
}

/// 写入结果 `{ result, entity_type, id, version, record, changed_fields?, affected?, replayed?, note? }`。
class WriteResult {
  const WriteResult({
    required this.result,
    required this.entityType,
    required this.id,
    this.version,
    this.record,
    this.changedFields = const [],
    this.affected = const [],
    this.replayed = false,
    this.note,
    this.raw = const {},
  });

  /// `created` / `updated` / `unchanged` / `archived` / `restored` / `deleted`。
  final String result;
  final String entityType;
  final String id;
  final int? version;
  final Map<String, dynamic>? record;
  final List<String> changedFields;
  final List<Map<String, dynamic>> affected;

  /// 同一幂等键重试：返回的是第一次的结果，没有再次写入。
  final bool replayed;
  final String? note;
  final Map<String, dynamic> raw;

  factory WriteResult.fromJson(Map<String, dynamic> json) => WriteResult(
    result: jStr(json['result']) ?? '',
    entityType: jStr(json['entity_type']) ?? '',
    id: jStr(json['id']) ?? '',
    version: jInt(json['version']),
    record: jMapOrNull(json['record']),
    changedFields: jStrings(json['changed_fields']),
    affected: jMaps(json['affected']),
    replayed: json['replayed'] == true,
    note: jStr(json['note']),
    raw: json,
  );
}
