import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/client.dart';
import '../../../data/providers.dart';
import '../../../l10n/labels.dart';
import '../../../theme/tokens.dart';
import '../../../util/format.dart';
import '../../../widgets/badges.dart';
import '../../../widgets/feedback.dart';
import '../../../widgets/section.dart';
import '../subscription_actions.dart';
import 'child_editors.dart';
import 'detail_parts.dart';

/// 更多：用途场景、入口、提醒规则与任务、操作历史。
class MoreTab extends StatelessWidget {
  const MoreTab({super.key, required this.detail});

  final SubscriptionDetail detail;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      _UseCases(detail: detail),
      _Links(detail: detail),
      _Reminders(detail: detail),
      _History(detail: detail),
    ],
  );
}

// ---------- 用途场景 ----------

class _UseCases extends ConsumerWidget {
  const _UseCases({required this.detail});

  final SubscriptionDetail detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final serviceId = detail.subscription.serviceId;
    void add() => showUseCaseEditor(context, serviceId: serviceId);
    return Section(
      title: '用途场景',
      icon: FLucideIcons.lightbulb,
      trailing: detail.useCases.isEmpty
          ? null
          : AddButton(label: '用途', onPress: add),
      child: detail.useCases.isEmpty
          ? InlineEmpty(
              icon: FLucideIcons.lightbulb,
              message: '还没有记录用途',
              actionLabel: '添加用途',
              onAction: add,
            )
          : Panel(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
              child: RowGroup(
                children: [
                  for (final u in detail.useCases)
                    DetailRow(
                      icon: FLucideIcons.lightbulb,
                      title: u.title,
                      subtitle: [
                        if ((u.description ?? '').isNotEmpty) u.description!,
                        if ((u.limitations ?? '').isNotEmpty)
                          '限制：${u.limitations}',
                      ].join('\n'),
                      onTap: () => showUseCaseEditor(
                        context,
                        serviceId: serviceId,
                        existing: u,
                      ),
                      trailing: [
                        IconAction(
                          icon: FLucideIcons.trash2,
                          tooltip: '删除',
                          destructive: true,
                          onPress: () => confirmDeleteChild(
                            context,
                            ref,
                            type: RecordType.useCases,
                            record: u,
                            what: '用途',
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ),
    );
  }
}

// ---------- 入口 ----------

IconData linkIcon(String kind) => switch (kind) {
  'feature' => FLucideIcons.squareArrowOutUpRight,
  'manage' => FLucideIcons.creditCard,
  'cancel' => FLucideIcons.circleX,
  'pricing' => FLucideIcons.tag,
  'website' => FLucideIcons.globe,
  'legacy' => FLucideIcons.scrollText,
  _ => FLucideIcons.link,
};

class _Links extends ConsumerWidget {
  const _Links({required this.detail});

  final SubscriptionDetail detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final s = detail.subscription;
    final records = ref.watch(linkRecordsProvider(s.serviceId)).value;
    // 服务级入口 + 本订阅专属入口（其他订阅的专属入口不显示）；加载中先用详情里的生效入口。
    final links = <LinkItem>[
      ...?records?.where(
        (l) => l.subscriptionId == null || l.subscriptionId == s.id,
      ),
      ...detail.links.where((l) => l.virtual || records == null),
    ];
    final ownKinds = {
      for (final l in links)
        if (l.subscriptionId == s.id) l.kind,
    };
    void add() =>
        showLinkEditor(context, serviceId: s.serviceId, subscriptionId: s.id);

    return Section(
      title: '入口',
      icon: FLucideIcons.link,
      trailing: links.isEmpty ? null : AddButton(label: '入口', onPress: add),
      child: links.isEmpty
          ? InlineEmpty(
              icon: FLucideIcons.link,
              message: '还没有记录入口',
              actionLabel: '添加入口',
              onAction: add,
            )
          : Panel(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
              child: RowGroup(
                children: [
                  for (final l in links)
                    DetailRow(
                      icon: linkIcon(l.kind),
                      title: l.label.isEmpty
                          ? label('link_kind', l.kind)
                          : l.label,
                      subtitle: [
                        if ((l.url ?? '').isNotEmpty) l.url!,
                        if ((l.instructions ?? '').isNotEmpty) l.instructions!,
                      ].join('\n'),
                      extra: Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          StatusBadge(label: label('link_kind', l.kind)),
                          if (l.virtual)
                            const StatusBadge(
                              label: '原台账',
                              icon: FLucideIcons.scrollText,
                              tone: BadgeTone.muted,
                            )
                          else if (l.subscriptionId != null)
                            const StatusBadge(
                              label: '仅本订阅',
                              icon: FLucideIcons.ticket,
                            )
                          else if (ownKinds.contains(l.kind))
                            const StatusBadge(
                              label: '已被本订阅覆盖',
                              icon: FLucideIcons.eyeOff,
                              tone: BadgeTone.muted,
                            )
                          else
                            const StatusBadge(
                              label: '服务通用',
                              icon: FLucideIcons.box,
                              tone: BadgeTone.muted,
                            ),
                        ],
                      ),
                      iconColor: l.kind == 'cancel' ? t.red : null,
                      onTap: l.virtual
                          ? null
                          : () => showLinkEditor(
                              context,
                              serviceId: s.serviceId,
                              subscriptionId: s.id,
                              existing: l,
                            ),
                      trailing: [
                        IconAction(
                          icon: FLucideIcons.externalLink,
                          tooltip: '打开',
                          onPress: (l.url ?? '').isEmpty
                              ? null
                              : () => openExternal(context, l.url),
                        ),
                        if (!l.virtual)
                          IconAction(
                            icon: FLucideIcons.trash2,
                            tooltip: '删除',
                            destructive: true,
                            onPress: () => confirmDeleteChild(
                              context,
                              ref,
                              type: RecordType.links,
                              record: l,
                              what: '入口',
                            ),
                          ),
                      ],
                    ),
                ],
              ),
            ),
    );
  }
}

// ---------- 提醒 ----------

class _Reminders extends ConsumerWidget {
  const _Reminders({required this.detail});

  final SubscriptionDetail detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final s = detail.subscription;
    final rules = detail.reminderRules
        .where((r) => r.subscriptionId == s.id)
        .toList();
    final globalCount = detail.reminderRules.length - rules.length;
    final jobs = [...detail.reminderJobs]
      ..sort((a, b) => a.fireAt.compareTo(b.fireAt));
    void add() => showRuleEditor(context, subscriptionId: s.id);

    Future<void> toggle(ReminderRule r, bool v) async {
      final api = ref.read(requireApiProvider);
      final res = await runWrite(
        context,
        () => saveRecord(api, RecordType.reminderRules, {
          'enabled': v,
        }, existing: r),
        success: v ? '已启用' : '已停用',
        onConflictRefresh: ref.refreshTessera,
      );
      if (res != null) ref.refreshTessera();
    }

    Future<void> retry(ReminderJob j) async {
      final api = ref.read(requireApiProvider);
      final res = await runWrite(
        context,
        () => api.retryReminderJob(j.id),
        success: '已重新排队',
      );
      if (res != null) ref.refreshTessera();
    }

    return Section(
      title: '提醒',
      icon: FLucideIcons.bell,
      trailing: AddButton(label: '规则', onPress: add),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (rules.isEmpty)
            InlineEmpty(
              icon: FLucideIcons.bellOff,
              message: globalCount > 0 ? '按全局规则提醒（$globalCount 条）' : '没有专属提醒规则',
            )
          else
            Panel(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
              child: RowGroup(
                children: [
                  for (final r in rules)
                    DetailRow(
                      icon: r.enabled
                          ? FLucideIcons.bellRing
                          : FLucideIcons.bellOff,
                      iconColor: r.enabled ? null : t.ink3,
                      title:
                          '${label('reminder_event', r.eventType)} 提前 ${r.leadDays} 天',
                      subtitle: label('reminder_channel', r.channel),
                      onTap: () => showRuleEditor(
                        context,
                        subscriptionId: s.id,
                        existing: r,
                      ),
                      trailing: [
                        Tooltip(
                          message: r.enabled ? '停用' : '启用',
                          child: FSwitch(
                            value: r.enabled,
                            onChange: (v) => toggle(r, v),
                          ),
                        ),
                        IconAction(
                          icon: FLucideIcons.trash2,
                          tooltip: '删除',
                          destructive: true,
                          onPress: () => confirmDeleteChild(
                            context,
                            ref,
                            type: RecordType.reminderRules,
                            record: r,
                            what: '提醒规则',
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ),
          if (jobs.isNotEmpty) ...[
            const SizedBox(height: 12),
            Panel(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
              child: RowGroup(
                children: [
                  for (final j in jobs)
                    DetailRow(
                      icon: switch (j.status) {
                        'sent' => FLucideIcons.circleCheck,
                        'failed' => FLucideIcons.circleAlert,
                        'cancelled' => FLucideIcons.circleSlash,
                        _ => FLucideIcons.clock,
                      },
                      iconColor: j.status == 'failed' ? t.red : null,
                      title: j.title.isEmpty
                          ? label('reminder_event', j.eventType)
                          : j.title,
                      subtitle: [
                        '${formatFlexDate(j.fireAt)} 提醒',
                        label('reminder_channel', j.channel),
                        if (j.status == 'failed' && j.lastError != null)
                          j.lastError!,
                      ].join('，'),
                      extra: StatusBadge(
                        label: label('job_status', j.status),
                        tone: switch (j.status) {
                          'failed' => BadgeTone.danger,
                          'sent' => BadgeTone.good,
                          'cancelled' => BadgeTone.muted,
                          _ => BadgeTone.neutral,
                        },
                      ),
                      trailing: [
                        if (j.status == 'failed')
                          IconAction(
                            icon: FLucideIcons.rotateCw,
                            tooltip: '重试',
                            onPress: () => retry(j),
                          ),
                      ],
                    ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

// ---------- 历史 ----------

class _History extends ConsumerWidget {
  const _History({required this.detail});

  final SubscriptionDetail detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final s = detail.subscription;
    final audit = ref
        .watch(
          auditLogProvider((
            entityType: RecordType.subscriptions,
            entityId: s.id,
          )),
        )
        .value;
    final entries = [...(audit ?? detail.history)]
      ..sort((a, b) => b.at.compareTo(a.at));
    if (entries.isEmpty) return const SizedBox.shrink();
    return Section(
      title: '操作历史',
      icon: FLucideIcons.history,
      child: Panel(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
        child: RowGroup(
          children: [
            for (final h in entries.take(30))
              DetailRow(
                icon: switch (h.action) {
                  'create' => FLucideIcons.plus,
                  'delete' => FLucideIcons.trash2,
                  'archive' => FLucideIcons.archive,
                  'restore' => FLucideIcons.archiveRestore,
                  _ => FLucideIcons.pencil,
                },
                iconColor: t.ink3,
                title: [
                  label('audit_action', h.action),
                  if (h.entityType != RecordType.subscriptions)
                    label('entity_type', h.entityType),
                ].join(' '),
                subtitle: [
                  '${formatFlexDate(h.at)}，${label('channel', h.channel)}',
                  ?changeSummary(h),
                ].join('\n'),
              ),
          ],
        ),
      ),
    );
  }
}

/// 修改记录里改动的字段名（`{field: [before, after]}`）。
String? changeSummary(AuditEntry h) {
  final c = h.changes;
  if (h.action != 'update' || c is! Map) return null;
  final fields = [
    for (final k in c.keys)
      if (k is String && k != 'version' && k != 'updated_at') fieldLabel(k),
  ];
  return fields.isEmpty ? null : fields.join('、');
}
