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
import '../../widgets/badges.dart';
import '../../widgets/category_seal.dart';
import '../../widgets/feedback.dart';
import '../../widgets/fields.dart';
import '../../widgets/section.dart';
import '../../widgets/states.dart';
import 'accounts_page.dart';
import 'library_widgets.dart';
import 'service_editor.dart';
import '../../util/patch.dart';

/// 入口类型的图标。
IconData linkKindIcon(String kind) => switch (kind) {
  'feature' => FLucideIcons.squareArrowOutUpRight,
  'manage' => FLucideIcons.creditCard,
  'cancel' => FLucideIcons.circleSlash,
  'pricing' => FLucideIcons.tag,
  'website' => FLucideIcons.globe,
  'legacy' => FLucideIcons.history,
  _ => FLucideIcons.link,
};

/// `/library/services/:id`：服务详情。
class ServiceDetailPage extends ConsumerWidget {
  const ServiceDetailPage({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final services = ref.watch(servicesProvider(true));
    Service? service;
    for (final s in services.value ?? const <Service>[]) {
      if (s.id == id) service = s;
    }
    final desktop = isDesktopLayout(context);
    final s = service;

    final actions = s == null
        ? const <Widget>[]
        : desktop
        ? [
            FButton(
              onPress: () => showServiceEditor(context, ref, service: s),
              variant: FButtonVariant.outline,
              size: FButtonSizeVariant.sm,
              mainAxisSize: MainAxisSize.min,
              prefix: const Icon(FLucideIcons.pencil),
              child: const Text('编辑'),
            ),
            FButton(
              onPress: () => archiveService(context, ref, s),
              variant: FButtonVariant.outline,
              size: FButtonSizeVariant.sm,
              mainAxisSize: MainAxisSize.min,
              prefix: Icon(
                s.archived ? FLucideIcons.archiveRestore : FLucideIcons.archive,
              ),
              child: Text(s.archived ? '恢复' : '归档'),
            ),
            FButton(
              onPress: () async {
                if (await deleteService(context, ref, s) && context.mounted) {
                  goBack(context);
                }
              },
              variant: FButtonVariant.ghost,
              size: FButtonSizeVariant.sm,
              mainAxisSize: MainAxisSize.min,
              prefix: const Icon(FLucideIcons.trash2),
              child: const Text('删除'),
            ),
          ]
        : [
            FButton.icon(
              onPress: () => showServiceEditor(context, ref, service: s),
              variant: FButtonVariant.ghost,
              child: const Icon(FLucideIcons.pencil),
            ),
            FButton.icon(
              onPress: () => _phoneMenu(context, ref, s),
              variant: FButtonVariant.ghost,
              child: const Icon(FLucideIcons.ellipsis),
            ),
          ];

    return PageFrame(
      title: s?.name,
      actions: actions,
      child: AsyncView<List<Service>>(
        value: services,
        onRetry: () => ref.invalidate(servicesProvider(true)),
        skeleton: () => _ServiceBody(
          service: Service({
            'id': id,
            'name': '服务名称',
            'tags': ['标签'],
          }),
          skeleton: true,
        ),
        data: (_) => s == null
            ? EmptyState(
                icon: FLucideIcons.packageX,
                message: '找不到这个服务',
                actionLabel: '返回服务列表',
                actionIcon: FLucideIcons.package,
                onAction: () => context.go('/library/services'),
              )
            : _ServiceBody(service: s),
      ),
    );
  }

  Future<void> _phoneMenu(
    BuildContext context,
    WidgetRef ref,
    Service s,
  ) async {
    final choice = await showAdaptiveSheetMenu(context, [
      (
        s.archived ? '恢复' : '归档',
        s.archived ? FLucideIcons.archiveRestore : FLucideIcons.archive,
        'archive',
      ),
      ('删除', FLucideIcons.trash2, 'delete'),
    ]);
    if (!context.mounted) return;
    if (choice == 'archive') {
      await archiveService(context, ref, s);
      return;
    }
    if (choice != 'delete') return;
    final deleted = await deleteService(context, ref, s);
    if (deleted && context.mounted) goBack(context);
  }
}

/// 手机上的操作菜单（底部面板里的一列按钮）。返回选中项的 key。
Future<String?> showAdaptiveSheetMenu(
  BuildContext context,
  List<(String, IconData, String)> items,
) => showModalBottomSheet<String>(
  context: context,
  showDragHandle: true,
  backgroundColor: TesseraTokens.of(context).card,
  builder: (ctx) => SafeArea(
    child: Padding(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final (label, icon, key) in items)
            FItem(
              prefix: Icon(icon),
              title: Text(label),
              onPress: () => Navigator.of(ctx).pop(key),
            ),
        ],
      ),
    ),
  ),
);

class _ServiceBody extends ConsumerWidget {
  const _ServiceBody({required this.service, this.skeleton = false});

  final Service service;
  final bool skeleton;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final desktop = isDesktopLayout(context);
    final s = service;
    final categories = ref.watch(categoriesProvider).value ?? const [];
    String? categoryName;
    for (final c in categories) {
      if (c.id == s.categoryId) categoryName = c.name;
    }

    final header = _Header(service: s, categoryName: categoryName);
    final overview = _Overview(service: s, categoryName: categoryName);
    final subs = skeleton
        ? const SizedBox.shrink()
        : _Subscriptions(serviceId: s.id);
    final accounts = skeleton
        ? const SizedBox.shrink()
        : _Accounts(serviceId: s.id);
    final links = skeleton ? const SizedBox.shrink() : _Links(serviceId: s.id);
    final useCases = skeleton
        ? const SizedBox.shrink()
        : _UseCases(serviceId: s.id);

    if (desktop) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.only(bottom: 24, right: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    header,
                    const SizedBox(height: 16),
                    overview,
                    subs,
                  ],
                ),
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.only(bottom: 24, left: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [links, useCases, accounts],
                ),
              ),
            ),
          ],
        ),
      );
    }
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          header,
          const SizedBox(height: 16),
          overview,
          subs,
          links,
          useCases,
          accounts,
        ],
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.service, required this.categoryName});

  final Service service;
  final String? categoryName;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final s = service;
    return Panel(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CategorySeal(category: categoryName, size: 28),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  s.name,
                  style: TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w600,
                    color: t.ink,
                  ),
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    StatusBadge(
                      label: categoryName ?? '未分类',
                      icon: FLucideIcons.shapes,
                    ),
                    for (final tag in s.tags)
                      StatusBadge(label: tag, icon: FLucideIcons.tag),
                    if (s.archived)
                      const StatusBadge(
                        label: '已归档',
                        icon: FLucideIcons.archive,
                        tone: BadgeTone.muted,
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Overview extends StatelessWidget {
  const _Overview({required this.service, required this.categoryName});

  final Service service;
  final String? categoryName;

  Widget _url(BuildContext context, String? url) {
    final t = TesseraTokens.of(context);
    if (url == null || url.isEmpty) {
      return Text('未记录', style: TextStyle(fontSize: 14, color: t.ink3));
    }
    return Row(
      children: [
        Expanded(
          child: Text(
            url,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 14, color: t.ink),
          ),
        ),
        if (isWebUrl(url))
          RowIconButton(
            icon: FLucideIcons.externalLink,
            tooltip: '打开',
            onPress: () => openExternal(context, url),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = service;
    return Section(
      title: '概况',
      icon: FLucideIcons.info,
      child: Panel(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
        child: Column(
          children: [
            PropertyRow(
              icon: FLucideIcons.globe,
              label: fieldLabel('website_url'),
              valueWidget: _url(context, s.websiteUrl),
            ),
            PropertyRow(
              icon: FLucideIcons.tag,
              label: fieldLabel('pricing_url'),
              valueWidget: _url(context, s.pricingUrl),
            ),
            PropertyRow(
              icon: FLucideIcons.text,
              label: fieldLabel('description'),
              value: s.description,
            ),
            PropertyRow(
              icon: FLucideIcons.notebookPen,
              label: fieldLabel('notes'),
              value: s.notes,
            ),
          ],
        ),
      ),
    );
  }
}

/// 名下订阅：点进订阅详情。
class _Subscriptions extends ConsumerWidget {
  const _Subscriptions({required this.serviceId});

  final String serviceId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final subs = ref.watch(
      allSubscriptionsProvider(
        SubscriptionQuery(serviceId: serviceId, includeArchived: true),
      ),
    );
    return Section(
      title: '订阅',
      icon: FLucideIcons.ticket,
      child: AsyncView<List<SubscriptionView>>(
        value: subs,
        data: (list) => list.isEmpty
            ? _InlineEmpty(icon: FLucideIcons.ticket, message: '还没有订阅')
            : Column(
                children: [
                  for (final sub in list)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: LibCard(
                        leading: CategorySeal(
                          category: sub.categoryName,
                          size: 18,
                        ),
                        title: sub.title,
                        subtitle: [
                          ?sub.planName,
                          ?sub.account?.alias,
                          label('usage_status', sub.usageStatus),
                        ].join('　'),
                        muted: sub.archived || sub.ended,
                        onTap: () => context.go('/subscriptions/${sub.id}'),
                        trailing: AvailabilityBadge(sub.availability),
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}

class _Accounts extends ConsumerWidget {
  const _Accounts({required this.serviceId});

  final String serviceId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final accounts = ref.watch(
      accountsProvider((serviceId: serviceId, includeArchived: true)),
    );
    return Section(
      title: '账号',
      icon: FLucideIcons.userRound,
      trailing: RowIconButton(
        icon: FLucideIcons.plus,
        tooltip: '新建账号',
        onPress: () => showAccountEditor(context, ref, serviceId: serviceId),
      ),
      child: AsyncView<List<Account>>(
        value: accounts,
        data: (list) => list.isEmpty
            ? _InlineEmpty(icon: FLucideIcons.userRound, message: '还没有账号')
            : Column(
                children: [
                  for (final a in list)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: LibCard(
                        leading: const IconTile(
                          FLucideIcons.userRound,
                          size: 32,
                        ),
                        title: a.alias,
                        subtitle: [
                          ?a.identifierHint,
                          ?a.workspaceName,
                        ].join('　'),
                        muted: a.archived,
                        onTap: () =>
                            showAccountEditor(context, ref, account: a),
                        trailing: RowIconButton(
                          icon: a.archived
                              ? FLucideIcons.archiveRestore
                              : FLucideIcons.archive,
                          tooltip: a.archived ? '恢复' : '归档',
                          onPress: () => archiveAccount(context, ref, a),
                        ),
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}

// ---------- 入口 ----------

Future<bool> showLinkEditor(
  BuildContext context,
  WidgetRef ref, {
  required String serviceId,
  LinkItem? link,
}) async {
  final subs = await ref.read(
    allSubscriptionsProvider(
      SubscriptionQuery(serviceId: serviceId, includeArchived: true),
    ).future,
  );
  if (!context.mounted) return false;
  final editing = link != null;
  return showRecordForm(
    context: context,
    ref: ref,
    title: editing ? '编辑入口' : '新建入口',
    icon: FLucideIcons.link,
    initial: {
      'kind': link?.kind ?? 'feature',
      'label': link?.label,
      'url': link?.url,
      'instructions': link?.instructions,
      'subscription_id': link?.subscriptionId,
    },
    success: editing ? '已保存' : '已新建入口',
    fields: (context, d) => FieldColumn(
      children: [
        EnumSelect(
          group: 'link_kind',
          label: fieldLabel('kind'),
          value: d.get<String>('kind'),
          error: d.error('kind'),
          exclude: const {'legacy'},
          onChanged: (v) => d.set('kind', v),
        ),
        TextFieldX(
          label: fieldLabel('label'),
          value: d.get<String>('label'),
          hint: '如 打开网页版、账单页',
          error: d.error('label'),
          onChanged: (v) => d.set('label', v),
        ),
        TextFieldX(
          label: fieldLabel('url'),
          value: d.get<String>('url'),
          hint: 'https://',
          keyboardType: TextInputType.url,
          error: d.error('url'),
          onChanged: (v) => d.set('url', v),
        ),
        TextFieldX.multiline(
          label: fieldLabel('instructions'),
          value: d.get<String>('instructions'),
          error: d.error('instructions'),
          onChanged: (v) => d.set('instructions', v),
        ),
        if (subs.isNotEmpty)
          RefSelect(
            label: '只属于订阅',
            options: {for (final s in subs) s.title: s.id},
            value: d.get<String>('subscription_id'),
            hint: '服务通用',
            error: d.error('subscription_id'),
            onChanged: (v) => d.set('subscription_id', v),
          ),
      ],
    ),
    submit: (d) async {
      final api = ref.read(requireApiProvider);
      final data = <String, dynamic>{
        'kind': d.get<String>('kind') ?? 'other',
        'label': d.get<String>('label') ?? '',
        'url': d.get<String>('url'),
        'instructions': d.get<String>('instructions'),
        'subscription_id': d.get<String>('subscription_id'),
      };
      if (link == null) {
        data['service_id'] = serviceId;
        data.removeWhere((_, v) => v == null);
        await api.createRecord(
          RecordType.links,
          data,
          idempotencyKey: d.idempotencyKey,
        );
      } else {
        // 只提交改动过的字段，不对没动的空字段发显式 null
        final patch = changedFields(link.raw, data);
        if (patch.isNotEmpty) {
          await api.updateRecord(
            RecordType.links,
            link.id,
            version: link.version,
            data: patch,
          );
        }
      }
    },
  );
}

class _Links extends ConsumerWidget {
  const _Links({required this.serviceId});

  final String serviceId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final links = ref.watch(linkRecordsProvider(serviceId));
    final subs = ref
        .watch(
          allSubscriptionsProvider(
            SubscriptionQuery(serviceId: serviceId, includeArchived: true),
          ),
        )
        .value;
    final subTitle = {
      for (final s in subs ?? const <SubscriptionView>[]) s.id: s.title,
    };
    return Section(
      title: '入口',
      icon: FLucideIcons.link,
      trailing: RowIconButton(
        icon: FLucideIcons.plus,
        tooltip: '新建入口',
        onPress: () => showLinkEditor(context, ref, serviceId: serviceId),
      ),
      child: AsyncView<List<LinkItem>>(
        value: links,
        data: (list) => list.isEmpty
            ? _InlineEmpty(icon: FLucideIcons.link, message: '还没有入口')
            : Column(
                children: [
                  for (final l in list)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: LibCard(
                        leading: IconTile(linkKindIcon(l.kind), size: 32),
                        title: l.label,
                        subtitle: [
                          label('link_kind', l.kind),
                          if (l.subscriptionId != null)
                            '只属于 ${subTitle[l.subscriptionId] ?? '某订阅'}',
                          ?l.url,
                        ].join('　'),
                        onTap: isWebUrl(l.url)
                            ? () => openExternal(context, l.url)
                            : null,
                        trailing: RowActions(
                          actions: [
                            RowAction(
                              '编辑',
                              FLucideIcons.pencil,
                              () => showLinkEditor(
                                context,
                                ref,
                                serviceId: serviceId,
                                link: l,
                              ),
                            ),
                            RowAction(
                              '删除',
                              FLucideIcons.trash2,
                              () => _deleteSimple(
                                context,
                                ref,
                                type: RecordType.links,
                                rec: l,
                                title: '删除入口"${l.label}"',
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}

// ---------- 用途 ----------

Future<bool> showUseCaseEditor(
  BuildContext context,
  WidgetRef ref, {
  required String serviceId,
  UseCase? useCase,
}) {
  final editing = useCase != null;
  return showRecordForm(
    context: context,
    ref: ref,
    title: editing ? '编辑用途' : '新建用途',
    icon: FLucideIcons.lightbulb,
    initial: {
      'title': useCase?.title,
      'description': useCase?.description,
      'limitations': useCase?.limitations,
    },
    success: editing ? '已保存' : '已新建用途',
    fields: (context, d) => FieldColumn(
      children: [
        TextFieldX(
          label: fieldLabel('title'),
          value: d.get<String>('title'),
          hint: '能完成的任务，如 长文翻译',
          autofocus: !editing,
          error: d.error('title'),
          onChanged: (v) => d.set('title', v),
        ),
        TextFieldX.multiline(
          label: fieldLabel('description'),
          value: d.get<String>('description'),
          error: d.error('description'),
          onChanged: (v) => d.set('description', v),
        ),
        TextFieldX.multiline(
          label: fieldLabel('limitations'),
          value: d.get<String>('limitations'),
          error: d.error('limitations'),
          onChanged: (v) => d.set('limitations', v),
        ),
      ],
    ),
    submit: (d) async {
      final api = ref.read(requireApiProvider);
      final data = <String, dynamic>{
        'title': d.get<String>('title') ?? '',
        'description': d.get<String>('description'),
        'limitations': d.get<String>('limitations'),
      };
      if (useCase == null) {
        data['service_id'] = serviceId;
        data.removeWhere((_, v) => v == null);
        await api.createRecord(
          RecordType.useCases,
          data,
          idempotencyKey: d.idempotencyKey,
        );
      } else {
        // 只提交改动过的字段，不对没动的空字段发显式 null
        final patch = changedFields(useCase.raw, data);
        if (patch.isNotEmpty) {
          await api.updateRecord(
            RecordType.useCases,
            useCase.id,
            version: useCase.version,
            data: patch,
          );
        }
      }
    },
  );
}

class _UseCases extends ConsumerWidget {
  const _UseCases({required this.serviceId});

  final String serviceId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final useCases = ref.watch(useCasesProvider(serviceId));
    return Section(
      title: '用途',
      icon: FLucideIcons.lightbulb,
      trailing: RowIconButton(
        icon: FLucideIcons.plus,
        tooltip: '新建用途',
        onPress: () => showUseCaseEditor(context, ref, serviceId: serviceId),
      ),
      child: AsyncView<List<UseCase>>(
        value: useCases,
        data: (list) => list.isEmpty
            ? _InlineEmpty(icon: FLucideIcons.lightbulb, message: '还没有用途')
            : Column(
                children: [
                  for (final u in list)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: LibCard(
                        leading: const IconTile(
                          FLucideIcons.lightbulb,
                          size: 32,
                        ),
                        title: u.title,
                        subtitle: [
                          ?u.description,
                          if (u.limitations != null) '限制：${u.limitations}',
                        ].join('　'),
                        onTap: () => showUseCaseEditor(
                          context,
                          ref,
                          serviceId: serviceId,
                          useCase: u,
                        ),
                        trailing: RowIconButton(
                          icon: FLucideIcons.trash2,
                          tooltip: '删除',
                          onPress: () => _deleteSimple(
                            context,
                            ref,
                            type: RecordType.useCases,
                            rec: u,
                            title: '删除用途"${u.title}"',
                          ),
                        ),
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}

/// 删除不可归档的小记录（入口、用途）：确认后删除。
Future<void> _deleteSimple(
  BuildContext context,
  WidgetRef ref, {
  required String type,
  required Rec rec,
  required String title,
}) async {
  final ok = await showConfirm(
    context,
    title: title,
    confirmLabel: '删除',
    confirmIcon: FLucideIcons.trash2,
    destructive: true,
  );
  if (!ok || !context.mounted) return;
  await runDelete(
    context,
    ref,
    type: type,
    id: rec.id,
    version: rec.version,
    mode: DeleteMode.delete,
    success: '已删除',
  );
}

class _InlineEmpty extends StatelessWidget {
  const _InlineEmpty({required this.icon, required this.message});

  final IconData icon;
  final String message;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    return AnimatedOpacity(
      duration: m.base,
      opacity: 1,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        decoration: BoxDecoration(
          color: t.sunk,
          borderRadius: BorderRadius.circular(TesseraTokens.radius),
          border: Border.all(color: t.line),
        ),
        child: Row(
          children: [
            Icon(icon, size: 15, color: t.ink3),
            const SizedBox(width: 10),
            Text(message, style: TextStyle(fontSize: 13.5, color: t.ink2)),
          ],
        ),
      ),
    );
  }
}
