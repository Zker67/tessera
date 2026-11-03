import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../l10n/labels.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/motion.dart';
import '../../theme/tokens.dart';
import '../../widgets/async_view.dart';
import '../../widgets/category_seal.dart';
import '../../widgets/fields.dart';
import 'form_sheet.dart';
import 'subscription_actions.dart';
import '../../widgets/ink_tap.dart';

/// 订阅表单里会提交给服务端的订阅字段（`subscriptionCreate`，除 `service_id` / `account_id`）。
const _subscriptionFields = [
  'display_name',
  'plan_name',
  'source_type',
  'source_name',
  'parent_subscription_id',
  'parent_dependency',
  'usage_status',
  'auto_renew',
  'auto_renew_checked_at',
  'credit_based',
  'claim_deadline',
  'activation_deadline',
  'activated_at',
  'start_at',
  'end_at',
  'validity_kind',
  'next_charge_at',
  'cancel_deadline',
  'billing_cycle',
  'billing_cycle_months',
  'cycle_anchor',
  'current_price_amount',
  'current_price_currency',
  'renewal_price_amount',
  'renewal_price_currency',
  'list_price_amount',
  'list_price_currency',
  'legacy_monthly_fee',
  'legacy_actual_fee',
  'legacy_currency',
  'legacy_status',
  'legacy_rollover_months',
  'legacy_url',
  'status_basis',
  'notes',
];

/// "更多"里的字段：编辑时其中有值就默认展开。
const _moreFields = [
  'display_name',
  'source_type',
  'source_name',
  'parent_subscription_id',
  'parent_dependency',
  'credit_based',
  'validity_kind',
  'start_at',
  'end_at',
  'claim_deadline',
  'activation_deadline',
  'activated_at',
  'cancel_deadline',
  'auto_renew_checked_at',
  'cycle_anchor',
  'renewal_price_amount',
  'list_price_amount',
  'legacy_monthly_fee',
  'legacy_actual_fee',
  'legacy_currency',
  'legacy_status',
  'legacy_rollover_months',
  'legacy_url',
  'status_basis',
  'notes',
];

const _newAccount = '__new_account__';

/// 订阅表单的状态：表单字段 + 服务 / 账号选择 + 跨重试保留的草稿。
class SubscriptionFormCtl extends FormCtl {
  SubscriptionFormCtl({this.existing})
    : super({
        // 不替用户预设事实：使用状态、自动续费由用户自己选（可以选"未知"）
        for (final f in _subscriptionFields) f: existing?.raw[f],
      }) {
    final s = existing;
    if (s != null) {
      serviceId = s.serviceId;
      serviceName = s.serviceName;
      accountId = s.accountId;
      more = _moreFields.any((f) => (s.raw[f] ?? '') != '');
    }
  }

  final SubscriptionView? existing;

  String? serviceId;
  String? serviceName;
  int? serviceVersion;
  String? categoryId;
  String? originalCategoryId;
  List<String> tags = [];
  List<String> originalTags = const [];
  bool serviceMetaLoaded = false;

  /// 账号：已有账号 id，或 [_newAccount] 表示新建（别名在 [newAccountAlias]）。
  String? accountId;
  String? newAccountAlias;
  bool more = false;

  SubscriptionDraft? _draft;

  bool get editing => existing != null;
  bool get creatingAccount => accountId == _newAccount;

  /// 选中已有服务（或清空为新服务名）。
  void pickService(Service? service, {String? typedName}) {
    if (service == null) {
      serviceId = null;
      serviceName = typedName;
      serviceVersion = null;
      if (serviceMetaLoaded) {
        categoryId = null;
        tags = [];
      }
      originalCategoryId = null;
      originalTags = const [];
      serviceMetaLoaded = false;
    } else {
      serviceId = service.id;
      serviceName = service.name;
      _applyService(service);
    }
    if (!editing) {
      accountId = null;
      newAccountAlias = null;
    }
    errors.remove('service_id');
    notifyListeners();
  }

  void _applyService(Service service) {
    serviceVersion = service.version;
    categoryId = service.categoryId;
    originalCategoryId = service.categoryId;
    tags = [...service.tags];
    originalTags = [...service.tags];
    serviceMetaLoaded = true;
  }

  /// 编辑时补上服务的分类与标签（来自服务列表）。
  void ensureServiceMeta(List<Service> services) {
    if (serviceMetaLoaded || serviceId == null) return;
    final s = services.where((e) => e.id == serviceId).firstOrNull;
    if (s != null) _applyService(s);
  }

  void setAccount(String? id) {
    accountId = id;
    if (id != _newAccount) newAccountAlias = null;
    errors.remove('account_id');
    notifyListeners();
  }

  void setNewAccountAlias(String? alias) {
    newAccountAlias = alias;
    notifyListeners();
  }

  void setCategory(String? id) {
    categoryId = id;
    notifyListeners();
  }

  void setTags(List<String> next) {
    tags = next;
    notifyListeners();
  }

  void toggleMore() {
    more = !more;
    notifyListeners();
  }

  /// 同一个表单的多次保存共用一份草稿（幂等键、已新建的服务和账号 id 都保留）。
  SubscriptionDraft draft() {
    final d = _draft ??= SubscriptionDraft(
      originalCategoryId: originalCategoryId,
      originalTags: originalTags,
    );
    if (d.serviceId == null || serviceId != null) {
      d.serviceId = serviceId ?? d.serviceId;
    }
    d.serviceName = serviceName;
    d.serviceVersion = serviceVersion ?? d.serviceVersion;
    d.serviceCategoryId = categoryId;
    d.tags = [...tags];
    if (creatingAccount) {
      d.newAccountAlias = newAccountAlias;
      if ((newAccountAlias ?? '').trim().isEmpty) d.accountId = null;
    } else {
      d.accountId = accountId;
      d.newAccountAlias = null;
    }
    d.fields = {for (final f in _subscriptionFields) f: values[f]};
    return d;
  }
}

/// 新建 / 编辑订阅。外壳的"新建"按钮、Ctrl+N 和详情页的"编辑"都调用这里。
///
/// - [existing] 为空时新建，否则编辑；
/// - 保存成功返回订阅 id，取消返回 null。
Future<String?> showSubscriptionEditor(
  BuildContext context, {
  SubscriptionView? existing,
}) {
  final ctl = SubscriptionFormCtl(existing: existing);
  return showFormSheet<String>(
    context: context,
    title: existing == null ? '新建订阅' : '编辑订阅',
    icon: existing == null ? FLucideIcons.ticketPlus : FLucideIcons.squarePen,
    desktopWidth: 640,
    ctl: ctl,
    body: (context, _) => SubscriptionEditorForm(ctl: ctl),
    save: (context, ref) => _save(context, ref, ctl),
  );
}

Future<String?> _save(
  BuildContext context,
  WidgetRef ref,
  SubscriptionFormCtl ctl,
) {
  final api = ref.read(requireApiProvider);
  final draft = ctl.draft();
  return guardedWrite<String>(
    context,
    ref,
    ctl,
    () => saveSubscription(api, draft, existing: ctl.existing),
    success: ctl.editing ? '已保存' : '已新建订阅',
  );
}

/// 编辑表单主体（弹出层与全屏页共用）。
class SubscriptionEditorForm extends ConsumerWidget {
  const SubscriptionEditorForm({super.key, required this.ctl});

  final SubscriptionFormCtl ctl;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final services = ref.watch(servicesProvider(false)).value ?? const [];
    ctl.ensureServiceMeta(services);
    final wide = isDesktopLayout(context);
    final m = Motion.of(context);

    Widget pair(Widget a, Widget b) => wide
        ? Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: a),
              const SizedBox(width: 12),
              Expanded(child: b),
            ],
          )
        : FieldColumn(children: [a, b]);

    return ListenableBuilder(
      listenable: ctl,
      builder: (context, _) => FieldColumn(
        children: [
          _ServiceField(ctl: ctl, services: services),
          _AccountField(ctl: ctl),
          TextFieldX(
            label: '套餐',
            value: ctl.str('plan_name'),
            hint: '如 Pro、家庭版',
            error: ctl.error('plan_name'),
            onChanged: (v) => ctl.set('plan_name', v),
          ),
          MoneyField(
            label: '价格',
            amount: ctl.str('current_price_amount'),
            currency: ctl.str('current_price_currency'),
            error:
                ctl.error('current_price_amount') ??
                ctl.error('current_price_currency'),
            onChanged: (a, c) => ctl.setAll({
              'current_price_amount': a,
              'current_price_currency': c,
            }),
          ),
          pair(
            CycleField(
              cycle: ctl.str('billing_cycle'),
              months: ctl.integer('billing_cycle_months'),
              error:
                  ctl.error('billing_cycle') ??
                  ctl.error('billing_cycle_months'),
              onChanged: (c, months) => ctl.setAll({
                'billing_cycle': c,
                'billing_cycle_months': months,
              }),
            ),
            DateField(
              label: '下次扣费',
              value: ctl.str('next_charge_at'),
              error: ctl.error('next_charge_at'),
              onChanged: (v) => ctl.set('next_charge_at', v),
            ),
          ),
          pair(
            EnumSelect(
              group: 'auto_renew',
              value: ctl.str('auto_renew'),
              error: ctl.error('auto_renew'),
              onChanged: (v) => ctl.set('auto_renew', v),
            ),
            EnumSelect(
              group: 'usage_status',
              value: ctl.str('usage_status'),
              error: ctl.error('usage_status'),
              onChanged: (v) => ctl.set('usage_status', v),
            ),
          ),
          _MoreToggle(open: ctl.more, onTap: ctl.toggleMore),
          AnimatedSize(
            duration: m.base,
            curve: Motion.standard,
            alignment: Alignment.topCenter,
            child: ctl.more
                ? _MoreFields(ctl: ctl, pair: pair)
                : const SizedBox(width: double.infinity),
          ),
        ],
      ),
    );
  }
}

/// 服务：输入名称，匹配已有服务时直接选用，否则保存时新建服务。编辑时不能换服务。
class _ServiceField extends StatelessWidget {
  const _ServiceField({required this.ctl, required this.services});

  final SubscriptionFormCtl ctl;
  final List<Service> services;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    if (ctl.editing) {
      return Row(
        children: [
          Icon(FLucideIcons.boxes, size: 15, color: t.ink3),
          const SizedBox(width: 8),
          Text('服务', style: TextStyle(fontSize: 13, color: t.ink2)),
          const SizedBox(width: 12),
          CategorySeal(category: ctl.existing?.categoryName),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              ctl.serviceName ?? '',
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w600,
                color: t.ink,
              ),
            ),
          ),
        ],
      );
    }
    final typed = (ctl.serviceName ?? '').trim().toLowerCase();
    final matches = typed.isEmpty
        ? services.take(8).toList()
        : services
              .where((s) => s.name.toLowerCase().contains(typed))
              .take(8)
              .toList();
    final isNew = ctl.serviceId == null && typed.isNotEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        TextFieldX(
          label: '服务',
          value: ctl.serviceName,
          hint: '搜索已有服务或输入新服务名',
          error: ctl.error('service_id'),
          onChanged: (v) {
            final exact = services
                .where(
                  (s) => s.name.toLowerCase() == (v ?? '').trim().toLowerCase(),
                )
                .firstOrNull;
            ctl.pickService(exact, typedName: v);
          },
        ),
        if (matches.isNotEmpty || isNew) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (isNew)
                TagChip(
                  label: '新服务',
                  selected: true,
                  icon: FLucideIcons.sparkles,
                ),
              for (final s in matches)
                TagChip(
                  label: s.name,
                  icon: FLucideIcons.boxes,
                  selected: s.id == ctl.serviceId,
                  onTap: () => ctl.pickService(
                    s.id == ctl.serviceId ? null : s,
                    typedName: s.id == ctl.serviceId ? '' : null,
                  ),
                ),
            ],
          ),
        ],
      ],
    );
  }
}

/// 账号（可选）：已有账号或新建。
class _AccountField extends ConsumerWidget {
  const _AccountField({required this.ctl});

  final SubscriptionFormCtl ctl;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final m = Motion.of(context);
    final serviceId = ctl.serviceId;
    final accounts = serviceId == null
        ? const <Account>[]
        : ref
                  .watch(
                    accountsProvider((
                      serviceId: serviceId,
                      includeArchived: false,
                    )),
                  )
                  .value ??
              const <Account>[];
    final select = serviceId == null
        ? TextFieldX(
            label: '账号',
            value: ctl.newAccountAlias,
            hint: '可选，如 工作账号',
            error: ctl.error('account_id'),
            onChanged: (v) {
              ctl.accountId = v == null ? null : _newAccount;
              ctl.setNewAccountAlias(v);
            },
          )
        : FSelect<String>(
            items: {
              ...uniqueSelectItems([
                for (final a in accounts)
                  (
                    a.workspaceName == null
                        ? a.alias
                        : '${a.alias}（${a.workspaceName}）',
                    a.id,
                    null,
                  ),
              ]),
              '新建账号…': _newAccount,
            },
            control: FSelectControl.lifted(
              value: ctl.accountId,
              onChange: ctl.setAccount,
            ),
            label: const Text('账号'),
            hint: '可选',
            clearable: true,
            forceErrorText: ctl.error('account_id'),
          );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        select,
        AnimatedSize(
          duration: m.base,
          curve: Motion.standard,
          alignment: Alignment.topCenter,
          child: serviceId != null && ctl.creatingAccount
              ? Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: TextFieldX(
                    label: '新账号别名',
                    value: ctl.newAccountAlias,
                    autofocus: true,
                    onChanged: ctl.setNewAccountAlias,
                  ),
                )
              : const SizedBox(width: double.infinity),
        ),
      ],
    );
  }
}

class _MoreToggle extends StatelessWidget {
  const _MoreToggle({required this.open, required this.onTap});

  final bool open;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    return Semantics(
      button: true,
      expanded: open,
      child: InkTap(
        onTap: onTap,
        borderRadius: BorderRadius.circular(TesseraTokens.controlRadius),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Row(
            children: [
              Icon(FLucideIcons.slidersHorizontal, size: 15, color: t.ink2),
              const SizedBox(width: 8),
              Text(
                '更多',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  color: t.ink2,
                ),
              ),
              const SizedBox(width: 4),
              AnimatedRotation(
                turns: open ? 0.5 : 0,
                duration: m.base,
                curve: Motion.standard,
                child: Icon(FLucideIcons.chevronDown, size: 16, color: t.ink2),
              ),
              const SizedBox(width: 10),
              Expanded(child: Divider(color: t.line, height: 1)),
            ],
          ),
        ),
      ),
    );
  }
}

class _MoreFields extends ConsumerWidget {
  const _MoreFields({required this.ctl, required this.pair});

  final SubscriptionFormCtl ctl;
  final Widget Function(Widget a, Widget b) pair;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final categories =
        ref.watch(categoriesProvider).value ?? const <Category>[];
    final tags = ref.watch(tagsProvider).value ?? const <Tag>[];
    final parents =
        ref.watch(allSubscriptionsProvider(const SubscriptionQuery())).value ??
        const <SubscriptionView>[];
    final selfId = ctl.existing?.id;

    Widget date(String field) => DateField(
      label: fieldLabel(field),
      value: ctl.str(field),
      error: ctl.error(field),
      onChanged: (v) => ctl.set(field, v),
    );
    Widget text(String field, {String? label, String? hint}) => TextFieldX(
      label: label ?? fieldLabel(field),
      value: ctl.str(field),
      hint: hint,
      error: ctl.error(field),
      onChanged: (v) => ctl.set(field, v),
    );
    Widget enumOf(String field, String group, {bool clearable = true}) =>
        EnumSelect(
          group: group,
          label: fieldLabel(field),
          value: ctl.str(field),
          error: ctl.error(field),
          clearable: clearable,
          onChanged: (v) => ctl.set(field, v),
        );

    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: FieldColumn(
        children: [
          text('display_name', hint: '默认用服务名'),
          pair(
            enumOf('source_type', 'source_type'),
            text('source_name', hint: '如 Lenny\'s Product Pass'),
          ),
          FSelect<String>(
            items: uniqueSelectItems([
              for (final p in parents)
                if (p.id != selfId)
                  (
                    p.planName == null ? p.title : '${p.title}（${p.planName}）',
                    p.id,
                    p.account?.alias,
                  ),
            ]),
            control: FSelectControl.lifted(
              value: ctl.str('parent_subscription_id'),
              onChange: (v) => ctl.set('parent_subscription_id', v),
            ),
            label: Text(fieldLabel('parent_subscription_id')),
            hint: '无',
            clearable: true,
            forceErrorText: ctl.error('parent_subscription_id'),
          ),
          pair(
            enumOf('parent_dependency', 'parent_dependency'),
            enumOf('credit_based', 'credit_based'),
          ),
          pair(date('start_at'), date('end_at')),
          pair(
            enumOf('validity_kind', 'validity_kind'),
            enumOf('cycle_anchor', 'cycle_anchor'),
          ),
          pair(date('claim_deadline'), date('activation_deadline')),
          pair(date('activated_at'), date('cancel_deadline')),
          date('auto_renew_checked_at'),
          MoneyField(
            label: '预计续费价格',
            amount: ctl.str('renewal_price_amount'),
            currency: ctl.str('renewal_price_currency'),
            error: ctl.error('renewal_price_amount'),
            onChanged: (a, c) => ctl.setAll({
              'renewal_price_amount': a,
              'renewal_price_currency': c,
            }),
          ),
          MoneyField(
            label: '参考标价',
            amount: ctl.str('list_price_amount'),
            currency: ctl.str('list_price_currency'),
            error: ctl.error('list_price_amount'),
            onChanged: (a, c) =>
                ctl.setAll({'list_price_amount': a, 'list_price_currency': c}),
          ),
          FSelect<String>(
            items: {for (final c in categories) c.name: c.id},
            control: FSelectControl.lifted(
              value: ctl.categoryId,
              onChange: ctl.setCategory,
            ),
            label: const Text('分类'),
            hint: '未分类',
            clearable: true,
          ),
          TagPicker(
            label: '标签',
            options: [for (final t in tags) t.name],
            selected: ctl.tags,
            onChanged: ctl.setTags,
          ),
          pair(text('legacy_monthly_fee'), text('legacy_actual_fee')),
          pair(text('legacy_currency'), text('legacy_status')),
          pair(text('legacy_rollover_months'), text('legacy_url')),
          text('status_basis'),
          TextFieldX.multiline(
            label: fieldLabel('notes'),
            value: ctl.str('notes'),
            error: ctl.error('notes'),
            onChanged: (v) => ctl.set('notes', v),
          ),
        ],
      ),
    );
  }
}

/// 全屏编辑页：`/subscriptions/new` 与 `/subscriptions/:id/edit`（深链接、手机返回栈）。
class SubscriptionEditorPage extends ConsumerWidget {
  const SubscriptionEditorPage({super.key, this.id});

  /// 编辑时的订阅 id；新建时为 null。
  final String? id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final id = this.id;
    if (id == null) return const _EditorPageBody(existing: null);
    return PageFrame(
      child: AsyncView(
        value: ref.watch(subscriptionDetailProvider(id)),
        onRetry: () => ref.invalidate(subscriptionDetailProvider(id)),
        data: (d) => _EditorPageBody(
          key: ValueKey('${d.subscription.id}@${d.subscription.version}'),
          existing: d.subscription,
          framed: false,
        ),
      ),
    );
  }
}

class _EditorPageBody extends StatefulWidget {
  const _EditorPageBody({
    super.key,
    required this.existing,
    this.framed = true,
  });

  final SubscriptionView? existing;
  final bool framed;

  @override
  State<_EditorPageBody> createState() => _EditorPageBodyState();
}

class _EditorPageBodyState extends State<_EditorPageBody> {
  late final ctl = SubscriptionFormCtl(existing: widget.existing);

  @override
  void dispose() {
    ctl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final body = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
            child: Align(
              alignment: Alignment.topCenter,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 640),
                child: SubscriptionEditorForm(ctl: ctl),
              ),
            ),
          ),
        ),
        Container(
          padding: EdgeInsets.fromLTRB(
            20,
            12,
            20,
            12 + MediaQuery.paddingOf(context).bottom,
          ),
          decoration: BoxDecoration(
            border: Border(top: BorderSide(color: t.line)),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              FButton(
                onPress: () => goBack(context),
                variant: FButtonVariant.outline,
                mainAxisSize: MainAxisSize.min,
                prefix: const Icon(FLucideIcons.x),
                child: const Text('取消'),
              ),
              const SizedBox(width: 10),
              SaveButton<String>(
                ctl: ctl,
                closeOnSuccess: false,
                save: (context, ref) => _save(context, ref, ctl),
                onSaved: (id) => context.go('/subscriptions/$id'),
              ),
            ],
          ),
        ),
      ],
    );
    return widget.framed ? PageFrame(child: body) : body;
  }
}

/// FSelect 以显示文字作 key：重名的选项会互相覆盖，导致其中一个选不到。
/// 这里给重名项附上区分信息（[extra]，没有时用 id 末尾几位），值仍是 id。
Map<String, String> uniqueSelectItems(
  Iterable<(String label, String id, String? extra)> entries,
) {
  final list = entries.toList();
  final counts = <String, int>{};
  for (final e in list) {
    counts[e.$1] = (counts[e.$1] ?? 0) + 1;
  }
  String short(String id) => id.length <= 6 ? id : id.substring(id.length - 6);
  final out = <String, String>{};
  for (final (label, id, extra) in list) {
    var text = counts[label]! > 1 ? '$label（${extra ?? short(id)}）' : label;
    if (out.containsKey(text)) text = '$label（${short(id)}）';
    out[text] = id;
  }
  return out;
}
