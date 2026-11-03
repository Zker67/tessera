// 通用记录（`/api/records/:type`）的类型化包装。原始字段保留在 `raw`，编辑表单按字段名读写。

import 'json.dart';

/// 记录类型名（`:type`），与服务端一致。
abstract final class RecordType {
  static const categories = 'categories';
  static const tags = 'tags';
  static const services = 'services';
  static const accounts = 'accounts';
  static const subscriptions = 'subscriptions';
  static const entitlements = 'entitlements';
  static const balanceObservations = 'balance_observations';
  static const creditBatches = 'credit_batches';
  static const payments = 'payments';
  static const links = 'links';
  static const useCases = 'use_cases';
  static const reminderRules = 'reminder_rules';
  static const exchangeRates = 'exchange_rates';
}

class Category extends Rec {
  Category(super.raw);
  factory Category.fromJson(Map<String, dynamic> json) => Category(json);

  String get name => str('name') ?? '';
  String? get description => str('description');
}

class Tag extends Rec {
  Tag(super.raw);
  factory Tag.fromJson(Map<String, dynamic> json) => Tag(json);

  String get name => str('name') ?? '';
}

class Service extends Rec {
  Service(super.raw);
  factory Service.fromJson(Map<String, dynamic> json) => Service(json);

  String get name => str('name') ?? '';
  String? get categoryId => str('category_id');
  String? get description => str('description');
  String? get websiteUrl => str('website_url');
  String? get pricingUrl => str('pricing_url');
  String? get notes => str('notes');
  String? get archivedAt => str('archived_at');
  bool get archived => archivedAt != null;
  List<String> get tags => jStrings(raw['tags']);
}

class Account extends Rec {
  Account(super.raw);
  factory Account.fromJson(Map<String, dynamic> json) => Account(json);

  String get serviceId => str('service_id') ?? '';
  String get alias => str('alias') ?? '';
  String? get identifierHint => str('identifier_hint');
  String? get workspaceName => str('workspace_name');
  String? get notes => str('notes');
  String? get archivedAt => str('archived_at');
  bool get archived => archivedAt != null;
}

class Entitlement extends Rec {
  Entitlement(super.raw);
  factory Entitlement.fromJson(Map<String, dynamic> json) => Entitlement(json);

  String get subscriptionId => str('subscription_id') ?? '';
  String get name => str('name') ?? '';

  /// `consumable` / `periodic` / `capacity` / `feature` / `unlimited` / `unknown`。
  String get kind => str('kind') ?? 'unknown';
  String? get unit => str('unit');

  /// 每期发放量 / 容量；null 表示未知。
  double? get grantAmount => jNum(raw['grant_amount']);
  String get refreshMethod => str('refresh_method') ?? 'unknown';
  String? get nextRefreshAt => str('next_refresh_at');
  String get rollover => str('rollover') ?? 'unknown';
  String get rolloverTermKind => str('rollover_term_kind') ?? 'unknown';
  int? get rolloverMonths => jInt(raw['rollover_months']);
  String? get rolloverDeadline => str('rollover_deadline');
  double? get rolloverCap => jNum(raw['rollover_cap']);
  String? get rolloverNotes => str('rollover_notes');
  String? get validityCondition => str('validity_condition');
  String? get deductionOrder => str('deduction_order');
  String get syncStatus => str('sync_status') ?? 'not_configured';
  String? get notes => str('notes');

  bool get unlimited => kind == 'unlimited';
}

class BalanceObservation extends Rec {
  BalanceObservation(super.raw);
  factory BalanceObservation.fromJson(Map<String, dynamic> json) =>
      BalanceObservation(json);

  String get entitlementId => str('entitlement_id') ?? '';

  /// 余额数值；null 表示未知（不是 0）。
  double? get value => jNum(raw['value']);

  /// `measured` / `user_recorded` / `estimated` / `unknown`。
  String get valueKind => str('value_kind') ?? 'unknown';
  String? get observedAt => str('observed_at');
  String? get sourceNote => str('source_note');

  /// 服务端生成的一句话说明（只在"最新观测"里有）。
  String? get statement => str('statement');
}

class CreditBatch extends Rec {
  CreditBatch(super.raw);
  factory CreditBatch.fromJson(Map<String, dynamic> json) => CreditBatch(json);

  String get entitlementId => str('entitlement_id') ?? '';
  String? get label => str('label');
  String? get grantedAt => str('granted_at');
  double? get grantedAmount => jNum(raw['granted_amount']);
  double? get remainingAmount => jNum(raw['remaining_amount']);
  String? get expiresAt => str('expires_at');
  String? get observedAt => str('observed_at');
  String? get sourceNote => str('source_note');
}

class Payment extends Rec {
  Payment(super.raw);
  factory Payment.fromJson(Map<String, dynamic> json) => Payment(json);

  String get subscriptionId => str('subscription_id') ?? '';

  /// `payment` / `refund` / `adjustment`。
  String get kind => str('kind') ?? 'payment';
  String get amount => str('amount') ?? '';
  String? get currency => str('currency');
  String? get paidAt => str('paid_at');
  String? get coverageStart => str('coverage_start');
  String? get coverageEnd => str('coverage_end');

  /// `user_confirmed` / `trusted_record` / `api_confirmed` / `pending`。
  String get confirmation => str('confirmation') ?? 'user_confirmed';
  String? get refundOfPaymentId => str('refund_of_payment_id');
  String? get notes => str('notes');
}

class LinkItem extends Rec {
  LinkItem(super.raw);
  factory LinkItem.fromJson(Map<String, dynamic> json) => LinkItem(json);

  String get serviceId => str('service_id') ?? '';
  String? get subscriptionId => str('subscription_id');

  /// `feature` / `manage` / `cancel` / `pricing` / `website` / `legacy` / `other`。
  String get kind => str('kind') ?? 'other';
  String get label => str('label') ?? '';
  String? get url => str('url');
  String? get instructions => str('instructions');

  /// `service`（服务级默认入口）/ `subscription`（本订阅专属）；通用记录列表里没有此字段。
  String? get scope => str('scope');

  /// 原台账地址生成的虚拟入口，不能编辑或删除。
  bool get virtual => id.startsWith('legacy:');
}

class UseCase extends Rec {
  UseCase(super.raw);
  factory UseCase.fromJson(Map<String, dynamic> json) => UseCase(json);

  String get serviceId => str('service_id') ?? '';
  String get title => str('title') ?? '';
  String? get description => str('description');
  String? get limitations => str('limitations');
}

class ReminderRule extends Rec {
  ReminderRule(super.raw);
  factory ReminderRule.fromJson(Map<String, dynamic> json) =>
      ReminderRule(json);

  /// null 表示全局规则。
  String? get subscriptionId => str('subscription_id');
  String get eventType => str('event_type') ?? '';
  int get leadDays => jInt(raw['lead_days']) ?? 0;

  /// `in_app` / `ntfy`。
  String get channel => str('channel') ?? 'in_app';
  bool get enabled => jBool(raw['enabled'], true);
}

class ExchangeRate extends Rec {
  ExchangeRate(super.raw);
  factory ExchangeRate.fromJson(Map<String, dynamic> json) =>
      ExchangeRate(json);

  String get baseCurrency => str('base_currency') ?? '';
  String get quoteCurrency => str('quote_currency') ?? '';

  /// 十进制字符串。
  String get rate => str('rate') ?? '';
  String get asOf => str('as_of') ?? '';
  String get source => str('source') ?? '';
}

/// 订阅的原始记录（`/api/records/subscriptions/:id`，没有推导字段）。
class SubscriptionRecord extends Rec {
  SubscriptionRecord(super.raw);
  factory SubscriptionRecord.fromJson(Map<String, dynamic> json) =>
      SubscriptionRecord(json);

  String get serviceId => str('service_id') ?? '';
}
