import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../l10n/labels.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/tokens.dart';
import '../../widgets/async_view.dart';
import '../../widgets/badges.dart';
import '../../widgets/fields.dart';
import 'library_widgets.dart';
import '../../util/patch.dart';

const ({String? serviceId, bool includeArchived}) _allAccounts = (
  serviceId: null,
  includeArchived: true,
);

/// 新建 / 编辑账号。[serviceId] 给定时服务固定（服务详情页里新建）；编辑时服务不能改。
Future<bool> showAccountEditor(
  BuildContext context,
  WidgetRef ref, {
  Account? account,
  String? serviceId,
}) async {
  final services = await ref.read(servicesProvider(false).future);
  if (!context.mounted) return false;
  final editing = account != null;
  final fixedService = account?.serviceId ?? serviceId;
  return showRecordForm(
    context: context,
    ref: ref,
    title: editing ? '编辑账号' : '新建账号',
    icon: FLucideIcons.userRound,
    initial: {
      'service_id': fixedService,
      'alias': account?.alias,
      'identifier_hint': account?.identifierHint,
      'workspace_name': account?.workspaceName,
      'notes': account?.notes,
    },
    success: editing ? '已保存' : '已新建账号',
    fields: (context, d) => FieldColumn(
      children: [
        if (fixedService == null)
          RefSelect(
            label: fieldLabel('service_id'),
            options: {for (final s in services) s.name: s.id},
            value: d.get<String>('service_id'),
            hint: '选择服务',
            clearable: false,
            error: d.error('service_id'),
            onChanged: (v) => d.set('service_id', v),
          ),
        TextFieldX(
          label: fieldLabel('alias'),
          value: d.get<String>('alias'),
          hint: '如 工作、家庭',
          autofocus: !editing,
          error: d.error('alias'),
          onChanged: (v) => d.set('alias', v),
        ),
        TextFieldX(
          label: fieldLabel('identifier_hint'),
          value: d.get<String>('identifier_hint'),
          hint: '如 w***@example.com',
          error: d.error('identifier_hint'),
          onChanged: (v) => d.set('identifier_hint', v),
        ),
        TextFieldX(
          label: fieldLabel('workspace_name'),
          value: d.get<String>('workspace_name'),
          error: d.error('workspace_name'),
          onChanged: (v) => d.set('workspace_name', v),
        ),
        TextFieldX.multiline(
          label: fieldLabel('notes'),
          value: d.get<String>('notes'),
          error: d.error('notes'),
          onChanged: (v) => d.set('notes', v),
        ),
      ],
    ),
    submit: (d) async {
      final api = ref.read(requireApiProvider);
      final data = <String, dynamic>{
        'alias': d.get<String>('alias') ?? '',
        'identifier_hint': d.get<String>('identifier_hint'),
        'workspace_name': d.get<String>('workspace_name'),
        'notes': d.get<String>('notes'),
      };
      if (account == null) {
        data['service_id'] = d.get<String>('service_id') ?? '';
        data.removeWhere((_, v) => v == null);
        await api.createRecord(
          RecordType.accounts,
          data,
          idempotencyKey: d.idempotencyKey,
        );
      } else {
        // 只提交改动过的字段，不对没动的空字段发显式 null
        final patch = changedFields(account.raw, data);
        if (patch.isNotEmpty) {
          await api.updateRecord(
            RecordType.accounts,
            account.id,
            version: account.version,
            data: patch,
          );
        }
      }
    },
  );
}

Future<bool> archiveAccount(BuildContext context, WidgetRef ref, Account a) =>
    runDelete(
      context,
      ref,
      type: RecordType.accounts,
      id: a.id,
      version: a.version,
      mode: a.archived ? DeleteMode.restore : DeleteMode.archive,
      success: a.archived ? '已恢复' : '已归档',
    );

/// `/library/accounts`：按服务分组的账号。
class AccountsPage extends ConsumerWidget {
  const AccountsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => PageFrame(
    actions: [
      if (!isDesktopLayout(context))
        FButton.icon(
          onPress: () => showAccountEditor(context, ref),
          variant: FButtonVariant.ghost,
          child: const Icon(FLucideIcons.plus),
        ),
    ],
    child: const AccountsView(),
  );
}

class AccountsView extends ConsumerStatefulWidget {
  const AccountsView({super.key});

  @override
  ConsumerState<AccountsView> createState() => _AccountsViewState();
}

class _AccountsViewState extends ConsumerState<AccountsView> {
  String _text = '';
  bool _showArchived = false;

  bool _matches(Account a, String serviceName) {
    if (!_showArchived && a.archived) return false;
    final q = _text.trim().toLowerCase();
    if (q.isEmpty) return true;
    return a.alias.toLowerCase().contains(q) ||
        serviceName.toLowerCase().contains(q) ||
        (a.identifierHint ?? '').toLowerCase().contains(q) ||
        (a.workspaceName ?? '').toLowerCase().contains(q);
  }

  @override
  Widget build(BuildContext context) {
    final desktop = isDesktopLayout(context);
    final accounts = ref.watch(accountsProvider(_allAccounts));
    final services = ref.watch(servicesProvider(true)).value ?? const [];
    final serviceName = {for (final s in services) s.id: s.name};

    List<Account> sorted(List<Account> all) {
      final rows = [
        for (final a in all)
          if (_matches(a, serviceName[a.serviceId] ?? '')) a,
      ];
      rows.sort((a, b) {
        final c = (serviceName[a.serviceId] ?? '').compareTo(
          serviceName[b.serviceId] ?? '',
        );
        return c != 0 ? c : a.alias.compareTo(b.alias);
      });
      return rows;
    }

    return AsyncView<List<Account>>(
      value: accounts,
      onRetry: () => ref.invalidate(accountsProvider(_allAccounts)),
      skeleton: () => _layout(
        context,
        desktop: desktop,
        serviceName: const {},
        rows: [
          for (var i = 0; i < 5; i++)
            Account({'id': 'acc_$i', 'service_id': 'svc', 'alias': '账号别名'}),
        ],
      ),
      data: (all) => _layout(
        context,
        desktop: desktop,
        serviceName: serviceName,
        rows: sorted(all),
      ),
    );
  }

  Widget _toolbar(BuildContext context, {required bool desktop}) {
    final search = FilterSearch(
      value: _text,
      hint: '搜索账号、服务',
      onChanged: (v) => setState(() => _text = v),
    );
    final archived = TagChip(
      label: '含已归档',
      icon: FLucideIcons.archive,
      selected: _showArchived,
      onTap: () => setState(() => _showArchived = !_showArchived),
    );
    if (!desktop) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            search,
            const SizedBox(height: 10),
            Align(alignment: Alignment.centerLeft, child: archived),
          ],
        ),
      );
    }
    return Row(
      children: [
        SizedBox(width: 280, child: search),
        const SizedBox(width: 16),
        archived,
        const Spacer(),
        FButton(
          onPress: () => showAccountEditor(context, ref),
          mainAxisSize: MainAxisSize.min,
          prefix: const Icon(FLucideIcons.plus),
          child: const Text('新建账号'),
        ),
      ],
    );
  }

  Widget _layout(
    BuildContext context, {
    required bool desktop,
    required Map<String, String> serviceName,
    required List<Account> rows,
  }) {
    final t = TesseraTokens.of(context);
    final filtered = _text.trim().isNotEmpty;
    void clear() => setState(() => _text = '');
    void openService(Account a) =>
        context.push('/library/services/${a.serviceId}');

    if (desktop) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _toolbar(context, desktop: true),
            const SizedBox(height: 14),
            Expanded(
              child: LibTable<Account>(
                rows: rows,
                filtered: filtered,
                onClearFilter: clear,
                emptyMessage: '还没有账号',
                emptyIcon: FLucideIcons.userRound,
                emptyActionLabel: '新建账号',
                onEmptyAction: () => showAccountEditor(context, ref),
                muted: (a) => a.archived,
                onTap: openService,
                columns: [
                  LibColumn(
                    label: '服务',
                    icon: FLucideIcons.package,
                    flex: 2,
                    cell: (a) => CellText(serviceName[a.serviceId], bold: true),
                  ),
                  LibColumn(
                    label: '账号别名',
                    icon: FLucideIcons.userRound,
                    flex: 2,
                    cell: (a) => Row(
                      children: [
                        Flexible(child: CellText(a.alias)),
                        if (a.archived)
                          const StatusBadge(
                            label: '已归档',
                            icon: FLucideIcons.archive,
                            tone: BadgeTone.muted,
                          ),
                      ],
                    ),
                  ),
                  LibColumn(
                    label: '邮箱或账号提示',
                    icon: FLucideIcons.atSign,
                    flex: 2,
                    cell: (a) =>
                        CellText(a.identifierHint ?? '—', secondary: true),
                  ),
                  LibColumn(
                    label: '工作区',
                    icon: FLucideIcons.building2,
                    flex: 2,
                    cell: (a) =>
                        CellText(a.workspaceName ?? '—', secondary: true),
                  ),
                ],
                trailing: (a) => RowActions(
                  actions: [
                    RowAction(
                      '编辑',
                      FLucideIcons.pencil,
                      () => showAccountEditor(context, ref, account: a),
                    ),
                    RowAction(
                      a.archived ? '恢复' : '归档',
                      a.archived
                          ? FLucideIcons.archiveRestore
                          : FLucideIcons.archive,
                      () => archiveAccount(context, ref, a),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      );
    }

    // 手机：按服务分组，组名作为小标题
    final items = <Object>[];
    String? last;
    for (final a in rows) {
      final name = serviceName[a.serviceId] ?? '未知服务';
      if (name != last) {
        items.add(name);
        last = name;
      }
      items.add(a);
    }
    return LibCardList<Object>(
      rows: items,
      header: _toolbar(context, desktop: false),
      filtered: filtered,
      onClearFilter: clear,
      emptyMessage: '还没有账号',
      emptyIcon: FLucideIcons.userRound,
      emptyActionLabel: '新建账号',
      onEmptyAction: () => showAccountEditor(context, ref),
      card: (item) {
        if (item is String) {
          return Padding(
            padding: const EdgeInsets.only(top: 8, left: 2),
            child: Row(
              children: [
                Icon(FLucideIcons.package, size: 14, color: t.ink3),
                const SizedBox(width: 6),
                Text(
                  item,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: t.ink2,
                  ),
                ),
              ],
            ),
          );
        }
        final a = item as Account;
        return LibCard(
          leading: const IconTile(FLucideIcons.userRound),
          title: a.alias,
          subtitle: [?a.identifierHint, ?a.workspaceName].join('　'),
          muted: a.archived,
          onTap: () => showAccountEditor(context, ref, account: a),
          trailing: RowIconButton(
            icon: a.archived
                ? FLucideIcons.archiveRestore
                : FLucideIcons.archive,
            tooltip: a.archived ? '恢复' : '归档',
            onPress: () => archiveAccount(context, ref, a),
          ),
        );
      },
    );
  }
}
