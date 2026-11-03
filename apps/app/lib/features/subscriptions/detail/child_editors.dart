// 订阅详情里各类子记录的新建 / 编辑表单。都用 [showFormSheet]：手机底部面板，桌面对话框。

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/client.dart';
import '../../../data/providers.dart';
import '../../../l10n/labels.dart';
import '../../../shell/layout.dart';
import '../../../util/format.dart';
import '../../../widgets/feedback.dart';
import '../../../widgets/fields.dart';
import '../form_sheet.dart';
import '../subscription_actions.dart';

/// 数值输入（余额、发放量、上限）。空 = 未知（null），不默认成 0。
class NumberFieldX extends StatefulWidget {
  const NumberFieldX({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.hint,
    this.error,
    this.allowNegative = false,
  });

  final String label;
  final double? value;
  final ValueChanged<double?> onChanged;
  final String? hint;
  final String? error;
  final bool allowNegative;

  @override
  State<NumberFieldX> createState() => _NumberFieldXState();
}

class _NumberFieldXState extends State<NumberFieldX> {
  String? _text;
  bool _invalid = false;

  @override
  void initState() {
    super.initState();
    _text = widget.value == null ? null : plainDecimal(widget.value!);
  }

  @override
  Widget build(BuildContext context) => TextFieldX(
    label: widget.label,
    value: _text,
    hint: widget.hint ?? '未知',
    error: widget.error ?? (_invalid ? '请输入数字' : null),
    keyboardType: TextInputType.numberWithOptions(
      decimal: true,
      signed: widget.allowNegative,
    ),
    inputFormatters: [
      FilteringTextInputFormatter.allow(
        RegExp(widget.allowNegative ? r'[-0-9.]' : r'[0-9.]'),
      ),
    ],
    onChanged: (v) {
      final parsed = v == null ? null : double.tryParse(v);
      setState(() {
        _text = v;
        _invalid = v != null && parsed == null;
      });
      widget.onChanged(parsed);
    },
  );
}

/// 桌面两列、手机一列。
Widget _pair(BuildContext context, Widget a, Widget b) =>
    isDesktopLayout(context)
    ? Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: a),
          const SizedBox(width: 12),
          Expanded(child: b),
        ],
      )
    : FieldColumn(children: [a, b]);

Widget _text(
  FormCtl c,
  String field, {
  String? label,
  String? hint,
  bool autofocus = false,
}) => TextFieldX(
  label: label ?? fieldLabel(field),
  value: c.str(field),
  hint: hint,
  autofocus: autofocus,
  error: c.error(field),
  onChanged: (v) => c.set(field, v),
);

Widget _multi(FormCtl c, String field, {String? label}) => TextFieldX.multiline(
  label: label ?? fieldLabel(field),
  value: c.str(field),
  minLines: 2,
  error: c.error(field),
  onChanged: (v) => c.set(field, v),
);

Widget _date(FormCtl c, String field, {String? label}) => DateField(
  label: label ?? fieldLabel(field),
  value: c.str(field),
  error: c.error(field),
  onChanged: (v) => c.set(field, v),
);

Widget _enum(
  FormCtl c,
  String field,
  String group, {
  bool clearable = true,
  String? label,
}) => EnumSelect(
  group: group,
  label: label ?? fieldLabel(field),
  value: c.str(field),
  error: c.error(field),
  clearable: clearable,
  onChanged: (v) => c.set(field, v),
);

Widget _number(FormCtl c, String field, {String? label, String? hint}) =>
    NumberFieldX(
      label: label ?? fieldLabel(field),
      value: c.number(field),
      hint: hint,
      error: c.error(field),
      onChanged: (v) => c.set(field, v),
    );

/// 必填文本字段的本地校验，返回 null 表示通过。
Map<String, String> _required(FormCtl c, Map<String, String> fields) => {
  for (final e in fields.entries)
    if ((c.str(e.key) ?? '').trim().isEmpty && c[e.key] is! num) e.key: e.value,
};

/// 统一的保存：本地必填校验 → 新建或只提交改动的字段 → 提示并刷新。
Future<bool?> _saveRecord(
  BuildContext context,
  WidgetRef ref,
  FormCtl c, {
  required String type,
  required Map<String, dynamic> data,
  Rec? existing,
  Map<String, String> required = const {},
}) async {
  final missing = _required(c, required);
  if (missing.isNotEmpty) {
    c.setErrors(missing);
    return null;
  }
  final api = ref.read(requireApiProvider);
  return guardedWrite<bool>(context, ref, c, () async {
    await saveRecord(
      api,
      type,
      data,
      existing: existing,
      idempotencyKey: c.idempotencyKey,
    );
    return true;
  }, success: existing == null ? '已添加' : '已保存');
}

// ---------- 权益 ----------

const _entitlementFields = [
  'name',
  'kind',
  'unit',
  'grant_amount',
  'refresh_method',
  'next_refresh_at',
  'rollover',
  'rollover_term_kind',
  'rollover_months',
  'rollover_deadline',
  'rollover_cap',
  'rollover_notes',
  'validity_condition',
  'deduction_order',
  'notes',
];

Future<bool?> showEntitlementEditor(
  BuildContext context, {
  required String subscriptionId,
  Entitlement? existing,
}) {
  final c = FormCtl({
    // 类型不替用户预设：由用户自己选
    for (final f in _entitlementFields) f: existing?.raw[f],
  });
  return showFormSheet<bool>(
    context: context,
    title: existing == null ? '添加权益' : '编辑权益',
    icon: FLucideIcons.coins,
    desktopWidth: 600,
    ctl: c,
    body: (context, c) => FieldColumn(
      children: [
        _text(c, 'name', hint: '如 高级模型消息、生成积分', autofocus: existing == null),
        _pair(
          context,
          _enum(c, 'kind', 'entitlement_kind', label: '类型'),
          _text(c, 'unit', hint: '如 条、积分、GB'),
        ),
        _number(c, 'grant_amount'),
        _pair(
          context,
          _enum(c, 'refresh_method', 'refresh_method'),
          _date(c, 'next_refresh_at'),
        ),
        _pair(
          context,
          _enum(c, 'rollover', 'rollover'),
          _enum(c, 'rollover_term_kind', 'rollover_term_kind'),
        ),
        _pair(
          context,
          IntField(
            label: fieldLabel('rollover_months'),
            value: c.integer('rollover_months'),
            error: c.error('rollover_months'),
            onChanged: (v) => c.set('rollover_months', v),
          ),
          _date(c, 'rollover_deadline'),
        ),
        _number(c, 'rollover_cap'),
        _multi(c, 'rollover_notes'),
        _text(c, 'validity_condition'),
        _text(c, 'deduction_order'),
        _multi(c, 'notes'),
      ],
    ),
    save: (context, ref) => _saveRecord(
      context,
      ref,
      c,
      type: RecordType.entitlements,
      existing: existing,
      required: const {'name': '请填写名称', 'kind': '请选择类型'},
      data: {
        if (existing == null) 'subscription_id': subscriptionId,
        for (final f in _entitlementFields) f: c[f],
      },
    ),
  );
}

// ---------- 余额 ----------

/// 记录一次余额观测（追加，不覆盖历史）。观测时间默认"现在"。
Future<bool?> showBalanceEditor(
  BuildContext context, {
  required Entitlement entitlement,
}) {
  final c = FormCtl({
    'value': null,
    // 手动录入默认"人工记录"，不冒充"实测"
    'value_kind': 'user_recorded',
    'observed_at': nowLocal(),
    'source_note': null,
  });
  final unit = entitlement.unit;
  return showFormSheet<bool>(
    context: context,
    title: '记录余额',
    icon: FLucideIcons.gauge,
    ctl: c,
    saveLabel: '记录',
    body: (context, c) => FieldColumn(
      children: [
        NumberFieldX(
          label: unit == null || unit.isEmpty
              ? entitlement.name
              : '${entitlement.name}（$unit）',
          value: c.number('value'),
          hint: '留空表示看到的是"未知"',
          error: c.error('value'),
          onChanged: (v) => c.set('value', v),
        ),
        _pair(
          context,
          _enum(c, 'value_kind', 'value_kind', clearable: false),
          _date(c, 'observed_at'),
        ),
        _text(c, 'source_note', hint: '如 账单页截图'),
      ],
    ),
    save: (context, ref) async {
      final api = ref.read(requireApiProvider);
      final r = await guardedWrite<BalanceWriteResult>(
        context,
        ref,
        c,
        () => recordBalanceFor(
          api,
          entitlementId: entitlement.id,
          value: c.number('value'),
          observedAt: c.str('observed_at'),
          valueKind: c.str('value_kind'),
          sourceNote: c.str('source_note'),
          idempotencyKey: c.idempotencyKey,
        ),
      );
      if (r == null) return null;
      if (context.mounted) showSuccess(context, balanceSavedMessage(r));
      return true;
    },
  );
}

/// 记录余额后的提示：比现有最新观测更旧的观测不会成为当前余额，要说清楚。
String balanceSavedMessage(BalanceWriteResult r) =>
    r.isLatest ? '已记录余额' : '已记录，但早于当前余额，未更新当前值';

// ---------- 额度批次 ----------

const _batchFields = [
  'label',
  'granted_at',
  'granted_amount',
  'remaining_amount',
  'expires_at',
  'observed_at',
  'source_note',
];

Future<bool?> showBatchEditor(
  BuildContext context, {
  required String entitlementId,
  CreditBatch? existing,
}) {
  final c = FormCtl({for (final f in _batchFields) f: existing?.raw[f]});
  return showFormSheet<bool>(
    context: context,
    title: existing == null ? '添加批次' : '编辑批次',
    icon: FLucideIcons.layers,
    ctl: c,
    body: (context, c) => FieldColumn(
      children: [
        _text(c, 'label', hint: '如 10 月发放'),
        _pair(
          context,
          _number(c, 'granted_amount'),
          _number(c, 'remaining_amount'),
        ),
        _pair(context, _date(c, 'granted_at'), _date(c, 'expires_at')),
        _date(c, 'observed_at'),
        _text(c, 'source_note'),
      ],
    ),
    save: (context, ref) => _saveRecord(
      context,
      ref,
      c,
      type: RecordType.creditBatches,
      existing: existing,
      data: {
        if (existing == null) 'entitlement_id': entitlementId,
        for (final f in _batchFields) f: c[f],
      },
    ),
  );
}

// ---------- 付款 ----------

const _paymentFields = [
  'kind',
  'amount',
  'currency',
  'paid_at',
  'coverage_start',
  'coverage_end',
  'confirmation',
  'refund_of_payment_id',
  'notes',
];

/// 记录付款 / 退款 / 调整。[kind] 是新建时的默认类型。
Future<bool?> showPaymentEditor(
  BuildContext context, {
  required String subscriptionId,
  required List<Payment> payments,
  Payment? existing,
  String kind = 'payment',
  String? defaultCurrency,
  String? defaultAmount,
}) {
  final c = FormCtl({
    for (final f in _paymentFields) f: existing?.raw[f],
    if (existing == null) ...{
      'kind': kind,
      'currency': defaultCurrency,
      'amount': kind == 'payment' ? defaultAmount : null,
      'paid_at': isoDate(today()),
      'confirmation': 'user_confirmed',
    },
  });
  final originals = [
    for (final p in payments)
      if (p.kind == 'payment' && p.id != existing?.id) p,
  ];
  return showFormSheet<bool>(
    context: context,
    title: existing != null
        ? '编辑${label('payment_kind', existing.kind)}'
        : kind == 'refund'
        ? '记录退款'
        : '记录付款',
    icon: kind == 'refund' ? FLucideIcons.undo2 : FLucideIcons.banknote,
    desktopWidth: 600,
    ctl: c,
    body: (context, c) => FieldColumn(
      children: [
        _enum(c, 'kind', 'payment_kind', clearable: false, label: '类型'),
        MoneyField(
          label: '金额',
          amount: c.str('amount'),
          currency: c.str('currency'),
          error: c.error('amount') ?? c.error('currency'),
          // 调整按填写的正负号计算，需要能录入负数
          allowNegative: c.str('kind') == 'adjustment',
          onChanged: (a, cur) => c.setAll({'amount': a, 'currency': cur}),
        ),
        _pair(
          context,
          _date(c, 'paid_at'),
          _enum(c, 'confirmation', 'payment_confirmation', clearable: false),
        ),
        _pair(context, _date(c, 'coverage_start'), _date(c, 'coverage_end')),
        if (c.str('kind') == 'refund')
          FSelect<String>(
            items: {
              for (final p in originals)
                '${formatFlexDate(p.paidAt)}  ${moneyOrUnknown(p.amount, p.currency)}':
                    p.id,
            },
            control: FSelectControl.lifted(
              value: c.str('refund_of_payment_id'),
              onChange: (v) => c.set('refund_of_payment_id', v),
            ),
            label: Text(fieldLabel('refund_of_payment_id')),
            hint: '未指定',
            clearable: true,
            forceErrorText: c.error('refund_of_payment_id'),
          ),
        _multi(c, 'notes'),
      ],
    ),
    save: (context, ref) => _saveRecord(
      context,
      ref,
      c,
      type: RecordType.payments,
      existing: existing,
      required: const {'amount': '请填写金额'},
      data: {
        if (existing == null) 'subscription_id': subscriptionId,
        for (final f in _paymentFields) f: c[f],
        if (c.str('kind') != 'refund') 'refund_of_payment_id': null,
      },
    ),
  );
}

// ---------- 入口 ----------

/// 入口：默认是服务通用入口；打开"仅本订阅"后只属于当前订阅，并覆盖服务的同类入口。
Future<bool?> showLinkEditor(
  BuildContext context, {
  required String serviceId,
  required String subscriptionId,
  LinkItem? existing,
}) {
  final c = FormCtl({
    'kind': existing?.kind ?? 'feature',
    'label': existing?.label,
    'url': existing?.url,
    'instructions': existing?.instructions,
    'only_this': existing == null ? false : existing.subscriptionId != null,
  });
  return showFormSheet<bool>(
    context: context,
    title: existing == null ? '添加入口' : '编辑入口',
    icon: FLucideIcons.link,
    ctl: c,
    body: (context, c) => FieldColumn(
      children: [
        _pair(
          context,
          _enum(c, 'kind', 'link_kind', clearable: false, label: '用途'),
          _text(c, 'label', label: '名称', hint: '如 账单'),
        ),
        _text(c, 'url', label: '链接', hint: 'https://'),
        _multi(c, 'instructions'),
        SwitchField(
          label: '仅本订阅',
          value: c.flag('only_this'),
          onChanged: (v) => c.set('only_this', v),
        ),
      ],
    ),
    save: (context, ref) {
      // 服务通用入口切到"仅本订阅"：新建一条本订阅入口来覆盖它，原服务级入口保留给其他订阅。
      final override =
          existing != null &&
          existing.subscriptionId == null &&
          c.flag('only_this');
      final base = override ? null : existing;
      return _saveRecord(
        context,
        ref,
        c,
        type: RecordType.links,
        existing: base,
        required: const {'label': '请填写名称'},
        data: {
          if (base == null) 'service_id': serviceId,
          'subscription_id': c.flag('only_this') ? subscriptionId : null,
          'kind': c['kind'],
          'label': c['label'],
          'url': c['url'],
          'instructions': c['instructions'],
        },
      );
    },
  );
}

// ---------- 用途 ----------

Future<bool?> showUseCaseEditor(
  BuildContext context, {
  required String serviceId,
  UseCase? existing,
}) {
  final c = FormCtl({
    'title': existing?.title,
    'description': existing?.description,
    'limitations': existing?.limitations,
  });
  return showFormSheet<bool>(
    context: context,
    title: existing == null ? '添加用途' : '编辑用途',
    icon: FLucideIcons.lightbulb,
    ctl: c,
    body: (context, c) => FieldColumn(
      children: [
        _text(c, 'title', hint: '能完成的事，如 代码审查', autofocus: existing == null),
        _multi(c, 'description', label: '说明'),
        _multi(c, 'limitations'),
      ],
    ),
    save: (context, ref) => _saveRecord(
      context,
      ref,
      c,
      type: RecordType.useCases,
      existing: existing,
      required: const {'title': '请填写用途'},
      data: {
        if (existing == null) 'service_id': serviceId,
        'title': c['title'],
        'description': c['description'],
        'limitations': c['limitations'],
      },
    ),
  );
}

// ---------- 提醒规则 ----------

Future<bool?> showRuleEditor(
  BuildContext context, {
  required String subscriptionId,
  ReminderRule? existing,
}) {
  final c = FormCtl({
    'event_type': existing?.eventType ?? 'charge',
    'lead_days': existing?.leadDays ?? 3,
    'channel': existing?.channel ?? 'in_app',
    'enabled': existing?.enabled ?? true,
  });
  return showFormSheet<bool>(
    context: context,
    title: existing == null ? '添加提醒' : '编辑提醒',
    icon: FLucideIcons.bell,
    ctl: c,
    body: (context, c) => FieldColumn(
      children: [
        _pair(
          context,
          _enum(c, 'event_type', 'reminder_event', clearable: false),
          IntField(
            label: fieldLabel('lead_days'),
            value: c.integer('lead_days'),
            error: c.error('lead_days'),
            onChanged: (v) => c.set('lead_days', v),
          ),
        ),
        _enum(c, 'channel', 'reminder_channel', clearable: false),
        SwitchField(
          label: fieldLabel('enabled'),
          value: c.flag('enabled', true),
          onChanged: (v) => c.set('enabled', v),
        ),
      ],
    ),
    save: (context, ref) {
      if (c.integer('lead_days') == null) {
        c.setErrors({'lead_days': '请填写提前天数'});
        return Future.value(null);
      }
      return _saveRecord(
        context,
        ref,
        c,
        type: RecordType.reminderRules,
        existing: existing,
        data: {
          if (existing == null) 'subscription_id': subscriptionId,
          'event_type': c['event_type'],
          'lead_days': c['lead_days'],
          'channel': c['channel'],
          'enabled': c['enabled'],
        },
      );
    },
  );
}
