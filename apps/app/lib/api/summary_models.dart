// 汇总类接口：待处理事项、费用摘要、按用途找服务、设置、令牌、元数据。

import 'json.dart';
import 'models.dart';

/// 未知币种在费用汇总里的占位键（与服务端 `UNKNOWN_CURRENCY` 一致）。
const unknownCurrencyKey = '(未知币种)';

// ---------- 待处理事项 `/api/upcoming` ----------

class UpcomingEvent {
  const UpcomingEvent(this.raw);

  final Map<String, dynamic> raw;

  factory UpcomingEvent.fromJson(Map<String, dynamic> json) =>
      UpcomingEvent(json);

  /// `charge` / `expiry` / `claim_deadline` / `activation_deadline` / `cancel_deadline` / `credit_expiry`。
  String get eventType => jStr(raw['event_type']) ?? '';
  String get targetType => jStr(raw['target_type']) ?? '';
  String get targetId => jStr(raw['target_id']) ?? '';
  String get subscriptionId => jStr(raw['subscription_id']) ?? '';
  String get eventAt => jStr(raw['event_at']) ?? '';
  String get title => jStr(raw['title']) ?? '';
  String get label => jStr(raw['label']) ?? '';
  int get daysLeft => jInt(raw['days_left']) ?? 0;
  DateInfo? get date => DateInfo.fromJson(raw['date']);
}

class ReviewItem {
  const ReviewItem({
    required this.subscriptionId,
    required this.title,
    required this.availability,
    required this.attention,
  });

  final String subscriptionId;
  final String title;
  final String availability;
  final List<Attention> attention;

  factory ReviewItem.fromJson(Map<String, dynamic> json) => ReviewItem(
    subscriptionId: jStr(json['subscription_id']) ?? '',
    title: jStr(json['title']) ?? '',
    availability: jStr(json['availability']) ?? 'unknown',
    attention: [
      for (final a in jMaps(json['attention'])) Attention.fromJson(a),
    ],
  );
}

class StaleBalance {
  const StaleBalance({
    required this.entitlementId,
    required this.subscriptionId,
    required this.name,
    this.reason,
    this.latest,
  });

  final String entitlementId;
  final String subscriptionId;
  final String name;
  final String? reason;
  final BalanceObservation? latest;

  factory StaleBalance.fromJson(Map<String, dynamic> json) => StaleBalance(
    entitlementId: jStr(json['entitlement_id']) ?? '',
    subscriptionId: jStr(json['subscription_id']) ?? '',
    name: jStr(json['name']) ?? '',
    reason: jStr(json['reason']),
    latest: jMapOrNull(json['latest']) == null
        ? null
        : BalanceObservation(jMap(json['latest'])),
  );
}

class UpcomingSummary {
  const UpcomingSummary({
    required this.windowDays,
    required this.events,
    required this.reviewItems,
    required this.staleBalances,
  });

  final int windowDays;

  /// 按时间排序的事件。
  final List<UpcomingEvent> events;
  final List<ReviewItem> reviewItems;
  final List<StaleBalance> staleBalances;

  factory UpcomingSummary.fromJson(Map<String, dynamic> json) =>
      UpcomingSummary(
        windowDays: jInt(json['window_days']) ?? 30,
        events: [for (final e in jMaps(json['events'])) UpcomingEvent(e)],
        reviewItems: [
          for (final r in jMaps(json['review_items'])) ReviewItem.fromJson(r),
        ],
        staleBalances: [
          for (final s in jMaps(json['stale_balances']))
            StaleBalance.fromJson(s),
        ],
      );
}

// ---------- 费用摘要 `/api/spending` ----------

/// 某个币种的合计。`currency` 为 [unknownCurrencyKey] 时表示币种未知。
class CurrencyTotal {
  const CurrencyTotal({required this.currency, required this.amount});

  final String currency;

  /// 十进制字符串。
  final String amount;

  bool get unknownCurrency => currency == unknownCurrencyKey;

  factory CurrencyTotal.fromJson(Map<String, dynamic> json) => CurrencyTotal(
    currency: jStr(json['currency']) ?? unknownCurrencyKey,
    amount: jStr(json['amount']) ?? '0',
  );

  static List<CurrencyTotal> list(Object? json) => [
    for (final t in jMaps(json)) CurrencyTotal.fromJson(t),
  ];
}

/// 换算到展示币种的附注；只用于展示，不代表合计（缺汇率时 `amount` 为 null）。
class Converted {
  const Converted({
    required this.currency,
    this.amount,
    this.partialAmount,
    this.missingRates = const [],
    this.ratesUsed = const [],
    this.note,
  });

  final String currency;
  final String? amount;
  final String? partialAmount;
  final List<String> missingRates;

  /// 本次换算实际用到的汇率（含汇率日期 `as_of`），用于附注里标注汇率日期。
  final List<RateUsed> ratesUsed;
  final String? note;

  /// 用到的汇率里最新的日期；没有时为 null。
  String? get latestRateDate {
    final dates = ratesUsed.map((r) => r.asOf).whereType<String>().toList()
      ..sort();
    return dates.isEmpty ? null : dates.last;
  }

  static Converted? fromJson(Object? json) {
    final m = jMapOrNull(json);
    if (m == null) return null;
    return Converted(
      currency: jStr(m['currency']) ?? '',
      amount: jStr(m['amount']),
      partialAmount: jStr(m['partial_amount']),
      missingRates: jStrings(m['missing_rates']),
      ratesUsed: [
        for (final r
            in (m['rates_used'] is List ? m['rates_used'] as List : const []))
          ?RateUsed.fromJson(r),
      ],
      note: jStr(m['note']),
    );
  }
}

class MonthTotals {
  const MonthTotals({required this.month, required this.totals});

  /// `YYYY-MM`。
  final String month;
  final List<CurrencyTotal> totals;

  factory MonthTotals.fromJson(Map<String, dynamic> json) => MonthTotals(
    month: jStr(json['month']) ?? '',
    totals: CurrencyTotal.list(json['totals']),
  );
}

/// 月均折算中的一项。
class MonthlyItem {
  const MonthlyItem({
    required this.subscriptionId,
    required this.title,
    this.amount,
    this.currency,
    required this.basis,
    this.explanation,
  });

  final String subscriptionId;
  final String title;
  final String? amount;
  final String? currency;
  final String basis;
  final String? explanation;

  bool get includedInParent => basis == 'included_in_parent';
  bool get legacy => basis == 'legacy';

  factory MonthlyItem.fromJson(Map<String, dynamic> json) => MonthlyItem(
    subscriptionId: jStr(json['subscription_id']) ?? '',
    title: jStr(json['title']) ?? '',
    amount: jStr(json['amount']),
    currency: jStr(json['currency']),
    basis: jStr(json['basis']) ?? 'unknown',
    explanation: jStr(json['explanation']),
  );
}

class ForecastItem {
  const ForecastItem({
    required this.subscriptionId,
    required this.title,
    required this.nextChargeAt,
    required this.amount,
    this.currency,
    required this.basis,
  });

  final String subscriptionId;
  final String title;
  final String nextChargeAt;
  final String amount;
  final String? currency;

  /// `renewal_price` / `current_price`。
  final String basis;

  factory ForecastItem.fromJson(Map<String, dynamic> json) => ForecastItem(
    subscriptionId: jStr(json['subscription_id']) ?? '',
    title: jStr(json['title']) ?? '',
    nextChargeAt: jStr(json['next_charge_at']) ?? '',
    amount: jStr(json['amount']) ?? '',
    currency: jStr(json['currency']),
    basis: jStr(json['basis']) ?? '',
  );
}

class ForecastPending {
  const ForecastPending({
    required this.subscriptionId,
    required this.title,
    this.nextChargeAt,
    required this.reason,
  });

  final String subscriptionId;
  final String title;
  final String? nextChargeAt;
  final String reason;

  factory ForecastPending.fromJson(Map<String, dynamic> json) =>
      ForecastPending(
        subscriptionId: jStr(json['subscription_id']) ?? '',
        title: jStr(json['title']) ?? '',
        nextChargeAt: jStr(json['next_charge_at']),
        reason: jStr(json['reason']) ?? '',
      );
}

class SpendingSummary {
  const SpendingSummary({
    this.from,
    this.to,
    required this.timeZone,
    required this.actualTotals,
    required this.actualByMonth,
    this.actualConverted,
    required this.undatedPayments,
    required this.pendingPayments,
    required this.monthlyTotals,
    this.monthlyConverted,
    required this.monthlyItems,
    required this.monthlyUnknown,
    required this.forecastHorizonDays,
    required this.forecastTotals,
    this.forecastConverted,
    required this.forecastItems,
    required this.forecastPending,
  });

  final String? from;
  final String? to;
  final String timeZone;

  /// 实际支出：已确认付款按付款日期计入，按币种分开。
  final List<CurrencyTotal> actualTotals;
  final List<MonthTotals> actualByMonth;
  final Converted? actualConverted;
  final List<Map<String, dynamic>> undatedPayments;
  final List<Map<String, dynamic>> pendingPayments;

  /// 月均折算（比较指标，不是付款）。
  final List<CurrencyTotal> monthlyTotals;
  final Converted? monthlyConverted;

  /// 已折算的订阅（含"由权益包承担"的 0）。
  final List<MonthlyItem> monthlyItems;

  /// 无法折算的订阅。
  final List<MonthlyItem> monthlyUnknown;

  /// 预计自动续费扣费。
  final int forecastHorizonDays;
  final List<CurrencyTotal> forecastTotals;
  final Converted? forecastConverted;
  final List<ForecastItem> forecastItems;
  final List<ForecastPending> forecastPending;

  factory SpendingSummary.fromJson(Map<String, dynamic> json) {
    final range = jMap(json['range']);
    final actual = jMap(json['actual']);
    final monthly = jMap(json['monthly_equivalent']);
    final forecast = jMap(json['forecast']);
    return SpendingSummary(
      from: jStr(range['from']),
      to: jStr(range['to']),
      timeZone: jStr(range['time_zone']) ?? '',
      actualTotals: CurrencyTotal.list(actual['totals']),
      actualByMonth: [
        for (final m in jMaps(actual['by_month'])) MonthTotals.fromJson(m),
      ],
      actualConverted: Converted.fromJson(actual['converted']),
      undatedPayments: jMaps(actual['undated_payments']),
      pendingPayments: jMaps(actual['pending_payments']),
      monthlyTotals: CurrencyTotal.list(monthly['totals']),
      monthlyConverted: Converted.fromJson(monthly['converted']),
      monthlyItems: [
        for (final i in jMaps(monthly['items'])) MonthlyItem.fromJson(i),
      ],
      monthlyUnknown: [
        for (final i in jMaps(monthly['unknown'])) MonthlyItem.fromJson(i),
      ],
      forecastHorizonDays: jInt(forecast['horizon_days']) ?? 365,
      forecastTotals: CurrencyTotal.list(forecast['totals']),
      forecastConverted: Converted.fromJson(forecast['converted']),
      forecastItems: [
        for (final i in jMaps(forecast['items'])) ForecastItem.fromJson(i),
      ],
      forecastPending: [
        for (final i in jMaps(forecast['pending'])) ForecastPending.fromJson(i),
      ],
    );
  }
}

// ---------- 按用途找服务 `/api/search/services` ----------

class ServiceSearchSubscription {
  const ServiceSearchSubscription({
    required this.id,
    required this.title,
    this.account,
    required this.availability,
    this.endAt,
    required this.balances,
  });

  final String id;
  final String title;
  final AccountRef? account;
  final String availability;
  final String? endAt;
  final List<Map<String, dynamic>> balances;

  factory ServiceSearchSubscription.fromJson(Map<String, dynamic> json) =>
      ServiceSearchSubscription(
        id: jStr(json['id']) ?? '',
        title: jStr(json['title']) ?? '',
        account: AccountRef.fromJson(json['account']),
        availability: jStr(json['availability']) ?? 'unknown',
        endAt: jStr(json['end_at']),
        balances: jMaps(json['balances']),
      );
}

class ServiceSearchResult {
  const ServiceSearchResult({
    required this.serviceId,
    required this.serviceName,
    this.description,
    this.tags = const [],
    this.categoryName,
    required this.matchedUseCases,
    required this.subscriptions,
    required this.featureLinks,
  });

  final String serviceId;
  final String serviceName;
  final String? description;
  final List<String> tags;
  final String? categoryName;
  final List<UseCase> matchedUseCases;
  final List<ServiceSearchSubscription> subscriptions;
  final List<LinkItem> featureLinks;

  factory ServiceSearchResult.fromJson(Map<String, dynamic> json) {
    final s = jMap(json['service']);
    return ServiceSearchResult(
      serviceId: jStr(s['id']) ?? '',
      serviceName: jStr(s['name']) ?? '',
      description: jStr(s['description']),
      tags: jStrings(s['tags']),
      categoryName: jStr(s['category_name']),
      matchedUseCases: [
        for (final u in jMaps(json['matched_use_cases'])) UseCase(u),
      ],
      subscriptions: [
        for (final x in jMaps(json['subscriptions']))
          ServiceSearchSubscription.fromJson(x),
      ],
      featureLinks: [for (final l in jMaps(json['feature_links'])) LinkItem(l)],
    );
  }
}

class LinksResult {
  const LinksResult({this.serviceId, this.subscriptionId, required this.links});

  final String? serviceId;
  final String? subscriptionId;
  final List<LinkItem> links;

  factory LinksResult.fromJson(Map<String, dynamic> json) => LinksResult(
    serviceId: jStr(json['service_id']),
    subscriptionId: jStr(json['subscription_id']),
    links: [for (final l in jMaps(json['links'])) LinkItem(l)],
  );
}

// ---------- 设置、令牌、备份、元数据 ----------

class AppSettings {
  const AppSettings({
    required this.timeZone,
    this.displayCurrency,
    required this.balanceStaleDays,
    required this.ntfyConfigured,
  });

  final String timeZone;

  /// 换算展示币种；null 表示只按原币分别汇总。
  final String? displayCurrency;
  final int balanceStaleDays;

  /// 服务端是否配置了 ntfy（只读）。
  final bool ntfyConfigured;

  factory AppSettings.fromJson(Map<String, dynamic> json) => AppSettings(
    timeZone: jStr(json['time_zone']) ?? 'Asia/Shanghai',
    displayCurrency: jStr(json['display_currency']),
    balanceStaleDays: jInt(json['balance_stale_days']) ?? 30,
    ntfyConfigured: json['ntfy_configured'] == true,
  );
}

/// MCP 访问令牌。明文 [token] 只在创建时返回一次。
class AccessToken {
  const AccessToken({
    required this.id,
    required this.name,
    required this.scope,
    required this.createdAt,
    this.lastUsedAt,
    this.revokedAt,
    this.token,
  });

  final String id;
  final String name;

  /// `read` / `write`。
  final String scope;
  final String createdAt;
  final String? lastUsedAt;
  final String? revokedAt;
  final String? token;

  bool get revoked => revokedAt != null;

  factory AccessToken.fromJson(Map<String, dynamic> json) => AccessToken(
    id: jStr(json['id']) ?? '',
    name: jStr(json['name']) ?? '',
    scope: jStr(json['scope']) ?? 'read',
    createdAt: jStr(json['created_at']) ?? '',
    lastUsedAt: jStr(json['last_used_at']),
    revokedAt: jStr(json['revoked_at']),
    token: jStr(json['token']),
  );
}

class BackupResult {
  const BackupResult({required this.file, this.note});

  /// 服务器上的备份文件路径。
  final String file;
  final String? note;

  factory BackupResult.fromJson(Map<String, dynamic> json) =>
      BackupResult(file: jStr(json['file']) ?? '', note: jStr(json['note']));
}

/// `GET /api/meta`：对象类型、全部枚举、写入约定。
class Meta {
  const Meta({
    required this.entityTypes,
    required this.enums,
    required this.conventions,
  });

  final List<Map<String, dynamic>> entityTypes;

  /// 枚举组 → 取值列表（中文标签见 l10n/labels.dart）。
  final Map<String, List<String>> enums;
  final Map<String, String> conventions;

  factory Meta.fromJson(Map<String, dynamic> json) => Meta(
    entityTypes: jMaps(json['entity_types']),
    enums: {
      for (final e in jMap(json['enums']).entries) e.key: jStrings(e.value),
    },
    conventions: {
      for (final e in jMap(json['conventions']).entries)
        if (e.value is String) e.key: e.value as String,
    },
  );
}

/// `GET /api/meta/:type`：某类记录的字段 JSON Schema。
class EntityMeta {
  const EntityMeta({
    required this.type,
    required this.label,
    required this.idPrefix,
    required this.archivable,
    required this.listFilters,
    required this.createSchema,
    required this.updateSchema,
  });

  final String type;
  final String label;
  final String idPrefix;
  final bool archivable;
  final List<String> listFilters;
  final Map<String, dynamic> createSchema;
  final Map<String, dynamic> updateSchema;

  /// 新建时必填的字段。
  List<String> get requiredFields => jStrings(createSchema['required']);

  factory EntityMeta.fromJson(Map<String, dynamic> json) => EntityMeta(
    type: jStr(json['type']) ?? '',
    label: jStr(json['label']) ?? '',
    idPrefix: jStr(json['id_prefix']) ?? '',
    archivable: jBool(json['archivable']),
    listFilters: jStrings(json['list_filters']),
    createSchema: jMap(json['create_schema']),
    updateSchema: jMap(json['update_schema']),
  );
}

/// 换算时用到的一条汇率。
class RateUsed {
  const RateUsed({
    required this.from,
    required this.to,
    this.rate,
    this.asOf,
    this.source,
  });

  final String from;
  final String to;
  final String? rate;
  final String? asOf;
  final String? source;

  static RateUsed? fromJson(Object? json) {
    final m = jMapOrNull(json);
    if (m == null) return null;
    return RateUsed(
      from: jStr(m['from']) ?? '',
      to: jStr(m['to']) ?? '',
      rate: jStr(m['rate']),
      asOf: jStr(m['as_of']),
      source: jStr(m['source']),
    );
  }
}
