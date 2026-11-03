// 订阅详情（`GET /api/subscriptions/:id`）及其组成部分。

import 'json.dart';
import 'models.dart';

/// 某条权益的余额视图（`buildBalanceViews` 的输出）。
class BalanceView {
  BalanceView({
    required this.entitlement,
    this.latest,
    required this.observationCount,
    required this.history,
    required this.batches,
    required this.knownExpiring,
    required this.batchCoverage,
    required this.stale,
    this.staleReason,
  });

  final Entitlement entitlement;

  /// 当前余额（最新观测）；null 表示还没有观测。
  final BalanceObservation? latest;
  final int observationCount;
  final List<BalanceObservation> history;
  final List<CreditBatch> batches;

  /// 已知即将失效的批次。
  final List<ExpiringBatch> knownExpiring;

  /// `none` / `complete` / `partial` / `inconsistent` / `unknown_total`。
  final String batchCoverage;

  /// 余额是否需要核对（没有观测、时间未知、过期、或已过刷新日）。
  final bool stale;
  final String? staleReason;

  factory BalanceView.fromJson(Map<String, dynamic> json) => BalanceView(
    entitlement: Entitlement(jMap(json['entitlement'])),
    latest: jMapOrNull(json['latest']) == null
        ? null
        : BalanceObservation(jMap(json['latest'])),
    observationCount: jInt(json['observation_count']) ?? 0,
    history: [for (final h in jMaps(json['history'])) BalanceObservation(h)],
    batches: [for (final b in jMaps(json['batches'])) CreditBatch(b)],
    knownExpiring: [
      for (final e in jMaps(json['known_expiring'])) ExpiringBatch.fromJson(e),
    ],
    batchCoverage: jStr(json['batch_coverage']) ?? 'none',
    stale: jBool(json['stale']),
    staleReason: jStr(json['stale_reason']),
  );
}

class ExpiringBatch {
  const ExpiringBatch({
    required this.batchId,
    this.amount,
    required this.expiresAt,
  });

  final String batchId;
  final double? amount;
  final String expiresAt;

  factory ExpiringBatch.fromJson(Map<String, dynamic> json) => ExpiringBatch(
    batchId: jStr(json['batch_id']) ?? '',
    amount: jNum(json['amount']),
    expiresAt: jStr(json['expires_at']) ?? '',
  );
}

/// Pass 的子订阅摘要。
class ChildSubscription {
  const ChildSubscription({
    required this.id,
    required this.title,
    required this.parentDependency,
    required this.availability,
    this.endAt,
    required this.monthly,
  });

  final String id;
  final String title;
  final String parentDependency;
  final String availability;
  final String? endAt;
  final MonthlyEquivalent monthly;

  factory ChildSubscription.fromJson(Map<String, dynamic> json) =>
      ChildSubscription(
        id: jStr(json['id']) ?? '',
        title: jStr(json['title']) ?? '',
        parentDependency: jStr(json['parent_dependency']) ?? 'unknown',
        availability: jStr(json['availability']) ?? 'unknown',
        endAt: jStr(json['end_at']),
        monthly: MonthlyEquivalent.fromJson(jMap(json['monthly_equivalent'])),
      );
}

/// 按计费周期推算的后续日期（仅供参考）。
class CyclePreview {
  const CyclePreview({
    required this.base,
    required this.anchor,
    required this.dates,
    this.note,
  });

  final String base;
  final String anchor;
  final List<String> dates;
  final String? note;

  static CyclePreview? fromJson(Object? json) {
    final m = jMapOrNull(json);
    if (m == null) return null;
    return CyclePreview(
      base: jStr(m['base']) ?? '',
      anchor: jStr(m['anchor']) ?? '',
      dates: jStrings(m['dates']),
      note: jStr(m['note']),
    );
  }
}

/// 提醒任务（`reminder_jobs` 表的一行）。
class ReminderJob {
  const ReminderJob(this.raw);

  final Map<String, dynamic> raw;

  factory ReminderJob.fromJson(Map<String, dynamic> json) => ReminderJob(json);

  String get id => jStr(raw['id']) ?? '';
  String? get ruleId => jStr(raw['rule_id']);
  String get eventType => jStr(raw['event_type']) ?? '';

  /// `subscriptions` / `credit_batches`。
  String get targetType => jStr(raw['target_type']) ?? '';
  String get targetId => jStr(raw['target_id']) ?? '';
  String? get subscriptionId => jStr(raw['subscription_id']);
  String get title => jStr(raw['title']) ?? '';
  String get eventAt => jStr(raw['event_at']) ?? '';
  String get fireAt => jStr(raw['fire_at']) ?? '';

  /// `in_app` / `ntfy`。
  String get channel => jStr(raw['channel']) ?? 'in_app';

  /// `pending` / `sent` / `failed` / `cancelled`。
  String get status => jStr(raw['status']) ?? 'pending';
  int get attempts => jInt(raw['attempts']) ?? 0;
  String? get lastError => jStr(raw['last_error']);
  String? get sentAt => jStr(raw['sent_at']);
  String? get acknowledgedAt => jStr(raw['acknowledged_at']);
  bool get acknowledged => acknowledgedAt != null;
}

/// 操作历史（`audit_log` 表的一行）。
class AuditEntry {
  const AuditEntry(this.raw);

  final Map<String, dynamic> raw;

  factory AuditEntry.fromJson(Map<String, dynamic> json) => AuditEntry(json);

  String get id => jStr(raw['id']) ?? '';
  String get at => jStr(raw['at']) ?? '';
  String get actor => jStr(raw['actor']) ?? '';

  /// `ui` / `mcp` / `system`。
  String get channel => jStr(raw['channel']) ?? '';

  /// `create` / `update` / `delete` / `archive` / `restore` / `revoke`。
  String get action => jStr(raw['action']) ?? '';
  String get entityType => jStr(raw['entity_type']) ?? '';
  String get entityId => jStr(raw['entity_id']) ?? '';

  /// 变更内容（结构随操作不同）；可能为 null。
  Object? get changes => raw['changes'];
}

/// 订阅详情。
class SubscriptionDetail {
  SubscriptionDetail({
    required this.subscription,
    required this.entitlements,
    required this.payments,
    required this.children,
    required this.links,
    required this.useCases,
    required this.reminderRules,
    required this.reminderJobs,
    this.cyclePreview,
    required this.history,
  });

  final SubscriptionView subscription;
  final List<BalanceView> entitlements;
  final List<Payment> payments;
  final List<ChildSubscription> children;

  /// 生效的入口：订阅专属入口覆盖服务级同类入口（`scope` 区分）。
  final List<LinkItem> links;
  final List<UseCase> useCases;
  final List<ReminderRule> reminderRules;
  final List<ReminderJob> reminderJobs;
  final CyclePreview? cyclePreview;
  final List<AuditEntry> history;

  /// 某类入口（`feature` / `manage` / `cancel` …）；没有则为 null。
  LinkItem? linkOf(String kind) => links
      .where((l) => l.kind == kind && (l.url ?? '').isNotEmpty)
      .firstOrNull;

  factory SubscriptionDetail.fromJson(Map<String, dynamic> json) =>
      SubscriptionDetail(
        subscription: SubscriptionView(jMap(json['subscription'])),
        entitlements: [
          for (final e in jMaps(json['entitlements'])) BalanceView.fromJson(e),
        ],
        payments: [for (final p in jMaps(json['payments'])) Payment(p)],
        children: [
          for (final c in jMaps(json['children']))
            ChildSubscription.fromJson(c),
        ],
        links: [for (final l in jMaps(json['links'])) LinkItem(l)],
        useCases: [for (final u in jMaps(json['use_cases'])) UseCase(u)],
        reminderRules: [
          for (final r in jMaps(json['reminder_rules'])) ReminderRule(r),
        ],
        reminderJobs: [
          for (final j in jMaps(json['reminder_jobs'])) ReminderJob(j),
        ],
        cyclePreview: CyclePreview.fromJson(json['cycle_preview']),
        history: [for (final h in jMaps(json['history'])) AuditEntry(h)],
      );
}

/// 关闭 / 开启续费的结果：只更新本系统记录，`vendorActionPerformed` 恒为 false。
class RenewalResult {
  const RenewalResult({
    required this.write,
    required this.vendorActionPerformed,
  });

  final WriteResult write;
  final bool vendorActionPerformed;

  factory RenewalResult.fromJson(Map<String, dynamic> json) => RenewalResult(
    write: WriteResult.fromJson(json),
    vendorActionPerformed: json['vendor_action_performed'] == true,
  );
}

/// 记录余额的结果。
class BalanceWriteResult {
  const BalanceWriteResult({
    required this.write,
    required this.isLatest,
    this.current,
  });

  final WriteResult write;

  /// 这次观测是否成为"当前余额"（比现有最新观测更旧的不会）。
  final bool isLatest;
  final BalanceObservation? current;

  factory BalanceWriteResult.fromJson(Map<String, dynamic> json) =>
      BalanceWriteResult(
        write: WriteResult.fromJson(json),
        isLatest: json['is_latest'] == true,
        current: jMapOrNull(json['current']) == null
            ? null
            : BalanceObservation(jMap(json['current'])),
      );
}
