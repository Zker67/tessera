import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/tokens.dart';
import '../../widgets/async_view.dart';
import '../../widgets/badges.dart';
import '../../widgets/category_seal.dart';
import '../../widgets/fields.dart';
import 'library_widgets.dart';
import 'service_editor.dart';

/// 每个服务名下的订阅数（含已归档）。
final serviceSubscriptionCountsProvider =
    FutureProvider.autoDispose<Map<String, int>>((ref) async {
      final subs = await ref.watch(
        allSubscriptionsProvider(const SubscriptionQuery(includeArchived: true))
            .future,
      );
      final counts = <String, int>{};
      for (final s in subs) {
        counts[s.serviceId] = (counts[s.serviceId] ?? 0) + 1;
      }
      return counts;
    });

/// 分类筛选里"未分类"的取值。
const uncategorized = '__none__';

/// 服务列表的筛选条件。
class ServiceFilter {
  const ServiceFilter({
    this.text = '',
    this.categoryId,
    this.showArchived = false,
  });

  final String text;

  /// null = 全部；[uncategorized] = 未分类。
  final String? categoryId;
  final bool showArchived;

  bool get active => text.trim().isNotEmpty || categoryId != null;

  bool matches(Service s) {
    if (!showArchived && s.archived) return false;
    if (categoryId == uncategorized && s.categoryId != null) return false;
    if (categoryId != null &&
        categoryId != uncategorized &&
        s.categoryId != categoryId) {
      return false;
    }
    final q = text.trim().toLowerCase();
    if (q.isEmpty) return true;
    return s.name.toLowerCase().contains(q) ||
        (s.description ?? '').toLowerCase().contains(q) ||
        s.tags.any((t) => t.toLowerCase().contains(q));
  }

  ServiceFilter copyWith({
    String? text,
    String? categoryId,
    bool clearCategory = false,
    bool? showArchived,
  }) => ServiceFilter(
    text: text ?? this.text,
    categoryId: clearCategory ? null : (categoryId ?? this.categoryId),
    showArchived: showArchived ?? this.showArchived,
  );
}

/// `/library/services`：手机为卡片列表，桌面为表格。
class ServicesPage extends ConsumerWidget {
  const ServicesPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => PageFrame(
    actions: [
      if (!isDesktopLayout(context))
        FButton.icon(
          onPress: () => showServiceEditor(context, ref),
          variant: FButtonVariant.ghost,
          child: const Icon(FLucideIcons.plus),
        ),
    ],
    child: const ServicesView(),
  );
}

/// 服务列表主体：桌面"资料"页签和 `/library/services` 共用。
class ServicesView extends ConsumerStatefulWidget {
  const ServicesView({super.key});

  @override
  ConsumerState<ServicesView> createState() => _ServicesViewState();
}

class _ServicesViewState extends ConsumerState<ServicesView> {
  ServiceFilter _filter = const ServiceFilter();

  @override
  Widget build(BuildContext context) {
    final desktop = isDesktopLayout(context);
    final services = ref.watch(servicesProvider(true));
    final categories = ref.watch(categoriesProvider).value ?? const [];
    final counts = ref.watch(serviceSubscriptionCountsProvider).value;
    final categoryName = {for (final c in categories) c.id: c.name};

    void open(Service s) => context.push('/library/services/${s.id}');

    return AsyncView<List<Service>>(
      value: services,
      onRetry: () => ref.invalidate(servicesProvider(true)),
      skeleton: () => _layout(
        context,
        desktop: desktop,
        categories: categories,
        categoryName: const {},
        counts: const {},
        rows: [
          for (var i = 0; i < 6; i++)
            Service({
              'id': 'svc_$i',
              'name': '服务名称占位',
              'tags': ['标签'],
            }),
        ],
        onOpen: (_) {},
      ),
      data: (all) => _layout(
        context,
        desktop: desktop,
        categories: categories,
        categoryName: categoryName,
        counts: counts,
        rows: [
          for (final s in all)
            if (_filter.matches(s)) s,
        ],
        onOpen: open,
      ),
    );
  }

  Widget _filters(
    BuildContext context,
    List<Category> categories, {
    required bool desktop,
  }) {
    final chips = Wrap(
      spacing: 6,
      runSpacing: 6,
      children: [
        TagChip(
          label: '全部',
          icon: FLucideIcons.layers,
          selected: _filter.categoryId == null,
          onTap: () =>
              setState(() => _filter = _filter.copyWith(clearCategory: true)),
        ),
        for (final c in categories)
          TagChip(
            label: c.name,
            selected: _filter.categoryId == c.id,
            onTap: () =>
                setState(() => _filter = _filter.copyWith(categoryId: c.id)),
          ),
        TagChip(
          label: '未分类',
          selected: _filter.categoryId == uncategorized,
          onTap: () => setState(
            () => _filter = _filter.copyWith(categoryId: uncategorized),
          ),
        ),
        TagChip(
          label: '含已归档',
          icon: FLucideIcons.archive,
          selected: _filter.showArchived,
          onTap: () => setState(
            () =>
                _filter = _filter.copyWith(showArchived: !_filter.showArchived),
          ),
        ),
      ],
    );
    final search = FilterSearch(
      value: _filter.text,
      hint: '搜索服务、简介、标签',
      onChanged: (v) => setState(() => _filter = _filter.copyWith(text: v)),
    );
    if (desktop) {
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: 280, child: search),
          const SizedBox(width: 16),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(top: 6),
              child: chips,
            ),
          ),
          const SizedBox(width: 12),
          FButton(
            onPress: () => showServiceEditor(context, ref),
            mainAxisSize: MainAxisSize.min,
            prefix: const Icon(FLucideIcons.plus),
            child: const Text('新建服务'),
          ),
        ],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        search,
        const SizedBox(height: 10),
        chips,
        const SizedBox(height: 6),
      ],
    );
  }

  Widget _layout(
    BuildContext context, {
    required bool desktop,
    required List<Category> categories,
    required Map<String, String> categoryName,
    required Map<String, int>? counts,
    required List<Service> rows,
    required ValueChanged<Service> onOpen,
  }) {
    final t = TesseraTokens.of(context);
    String countText(Service s) =>
        counts == null ? '…' : '${counts[s.id] ?? 0}';

    if (desktop) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _filters(context, categories, desktop: true),
            const SizedBox(height: 14),
            Expanded(
              child: LibTable<Service>(
                rows: rows,
                filtered: _filter.active,
                onClearFilter: () => setState(
                  () => _filter = ServiceFilter(
                    showArchived: _filter.showArchived,
                  ),
                ),
                emptyMessage: '还没有服务',
                emptyIcon: FLucideIcons.package,
                emptyActionLabel: '新建服务',
                onEmptyAction: () => showServiceEditor(context, ref),
                onTap: onOpen,
                muted: (s) => s.archived,
                columns: [
                  LibColumn(
                    label: '服务',
                    icon: FLucideIcons.package,
                    flex: 3,
                    cell: (s) => Row(
                      children: [
                        CategorySeal(category: categoryName[s.categoryId]),
                        const SizedBox(width: 10),
                        Flexible(child: CellText(s.name, bold: true)),
                        if (s.archived) ...[
                          const SizedBox(width: 6),
                          const StatusBadge(
                            label: '已归档',
                            icon: FLucideIcons.archive,
                            tone: BadgeTone.muted,
                          ),
                        ],
                      ],
                    ),
                  ),
                  LibColumn(
                    label: '分类',
                    icon: FLucideIcons.shapes,
                    flex: 2,
                    cell: (s) => CellText(
                      categoryName[s.categoryId] ?? '未分类',
                      secondary: s.categoryId == null,
                    ),
                  ),
                  LibColumn(
                    label: '标签',
                    icon: FLucideIcons.tags,
                    flex: 3,
                    cell: (s) => CellText(
                      s.tags.isEmpty ? '—' : s.tags.join('、'),
                      secondary: true,
                    ),
                  ),
                  LibColumn(
                    label: '订阅',
                    icon: FLucideIcons.ticket,
                    width: 72,
                    cell: (s) => CellText(countText(s)),
                  ),
                ],
                trailing: (s) => RowActions(
                  actions: [
                    RowAction(
                      '编辑',
                      FLucideIcons.pencil,
                      () => showServiceEditor(context, ref, service: s),
                    ),
                    RowAction(
                      s.archived ? '恢复' : '归档',
                      s.archived
                          ? FLucideIcons.archiveRestore
                          : FLucideIcons.archive,
                      () => archiveService(context, ref, s),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      );
    }

    return LibCardList<Service>(
      rows: rows,
      header: Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: _filters(context, categories, desktop: false),
      ),
      filtered: _filter.active,
      onClearFilter: () => setState(
        () => _filter = ServiceFilter(showArchived: _filter.showArchived),
      ),
      emptyMessage: '还没有服务',
      emptyIcon: FLucideIcons.package,
      emptyActionLabel: '新建服务',
      onEmptyAction: () => showServiceEditor(context, ref),
      card: (s) => LibCard(
        leading: CategorySeal(category: categoryName[s.categoryId], size: 18),
        title: s.name,
        subtitle: [
          categoryName[s.categoryId] ?? '未分类',
          if (s.tags.isNotEmpty) s.tags.join('、'),
        ].join('　'),
        muted: s.archived,
        onTap: () => onOpen(s),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(FLucideIcons.ticket, size: 14, color: t.ink3),
            const SizedBox(width: 4),
            Text(countText(s), style: TextStyle(fontSize: 13, color: t.ink2)),
            const SizedBox(width: 6),
            Icon(FLucideIcons.chevronRight, size: 16, color: t.ink3),
          ],
        ),
      ),
    );
  }
}
