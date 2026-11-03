import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../../data/providers.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/motion.dart';
import '../../theme/tokens.dart';
import '../../util/format.dart';
import '../../widgets/async_view.dart';
import '../../widgets/states.dart';
import '../../widgets/ticket_card.dart';
import '../../widgets/ticket_data.dart' show TicketData;
import 'detail/detail_view.dart';
import 'subscription_editor.dart';
import 'subscriptions_provider.dart';

/// 订阅页。手机：搜索 + 筛选 + 票根列表；桌面：列表栏 + 详情栏（导航栏由外壳提供）。
///
/// 路由 `?status=<usage_status>` 或 `?status=needs_review` 预选筛选。
/// [selectedId] 来自桌面上的 `/subscriptions/:id`：打开时选中该订阅。
class SubscriptionsPage extends ConsumerStatefulWidget {
  const SubscriptionsPage({super.key, this.selectedId});

  final String? selectedId;

  @override
  ConsumerState<SubscriptionsPage> createState() => _SubscriptionsPageState();
}

class _SubscriptionsPageState extends ConsumerState<SubscriptionsPage> {
  String? _appliedStatus;

  @override
  void initState() {
    super.initState();
    if (widget.selectedId != null) _select(widget.selectedId);
  }

  @override
  void didUpdateWidget(SubscriptionsPage old) {
    super.didUpdateWidget(old);
    if (widget.selectedId != null && widget.selectedId != old.selectedId) {
      _select(widget.selectedId);
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final status = GoRouterState.of(context).uri.queryParameters['status'];
    if (status != null && status != _appliedStatus) {
      _appliedStatus = status;
      // 不能在构建阶段改 provider，放到这一帧之后。
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref
            .read(subscriptionListStateProvider.notifier)
            .setFilter(SubscriptionFilter.fromQuery(status));
      });
    }
  }

  void _select(String? id) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) ref.read(selectedSubscriptionProvider.notifier).select(id);
    });
  }

  @override
  Widget build(BuildContext context) {
    final desktop = isDesktopLayout(context);
    final list = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SubscriptionFilterBar(),
        Expanded(child: _TicketList(desktop: desktop)),
      ],
    );
    if (!desktop) return PageFrame(child: list);

    final t = TesseraTokens.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(width: 400, child: list),
        VerticalDivider(width: 1, color: t.line),
        Expanded(child: _DesktopDetailPane(routeId: widget.selectedId)),
      ],
    );
  }
}

// ---------- 搜索与筛选 ----------

/// 搜索框（防抖）+ 状态筛选胶囊 + 含归档开关。
class SubscriptionFilterBar extends ConsumerStatefulWidget {
  const SubscriptionFilterBar({super.key});

  @override
  ConsumerState<SubscriptionFilterBar> createState() =>
      _SubscriptionFilterBarState();
}

class _SubscriptionFilterBarState extends ConsumerState<SubscriptionFilterBar> {
  late final TextEditingController _controller;
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(
      text: ref.read(subscriptionListStateProvider).search,
    );
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _controller.dispose();
    super.dispose();
  }

  void _onChanged(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 280), () {
      if (mounted) {
        ref.read(subscriptionListStateProvider.notifier).setSearch(v);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(subscriptionListStateProvider);
    final notifier = ref.read(subscriptionListStateProvider.notifier);
    // "清除筛选"会把搜索词清空，这里同步输入框。
    ref.listen(subscriptionListStateProvider.select((s) => s.search), (
      _,
      next,
    ) {
      if (next.isEmpty && _controller.text.isNotEmpty) _controller.clear();
    });

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          FTextField(
            control: FTextFieldControl.managed(
              controller: _controller,
              onChange: (v) => _onChanged(v.text),
            ),
            hint: '搜索名称或用途',
            textInputAction: TextInputAction.search,
            prefixBuilder: (context, style, variants) => const Padding(
              padding: EdgeInsetsDirectional.only(start: 10, end: 4),
              child: Icon(FLucideIcons.search, size: 16),
            ),
          ),
          const SizedBox(height: 10),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final f in SubscriptionFilter.values) ...[
                  FilterPill(
                    icon: filterIcon(f),
                    label: f.label,
                    selected: state.filter == f,
                    onTap: () => notifier.setFilter(f),
                  ),
                  const SizedBox(width: 8),
                ],
                FilterPill(
                  icon: FLucideIcons.archive,
                  label: '含归档',
                  selected: state.includeArchived,
                  outlined: true,
                  onTap: notifier.toggleArchived,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

IconData filterIcon(SubscriptionFilter f) => switch (f) {
  SubscriptionFilter.all => FLucideIcons.ticket,
  SubscriptionFilter.active => FLucideIcons.circlePlay,
  SubscriptionFilter.trial => FLucideIcons.flaskConical,
  SubscriptionFilter.pendingActivation => FLucideIcons.hourglass,
  SubscriptionFilter.expired => FLucideIcons.calendarX,
  SubscriptionFilter.needsReview => FLucideIcons.circleAlert,
};

/// 筛选胶囊：全圆角；选中为墨蓝底白字，切换时颜色过渡（`fast`）。
class FilterPill extends StatelessWidget {
  const FilterPill({
    super.key,
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
    this.outlined = false,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  /// 开关型胶囊（含归档）：选中时只加深描边，不填充。
  final bool outlined;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    final filled = selected && !outlined;
    final fg = filled ? t.onInk : (selected ? t.ink : t.ink2);
    return Semantics(
      button: true,
      selected: selected,
      child: PressScale(
        onTap: onTap,
        child: AnimatedContainer(
          duration: m.fast,
          curve: Motion.standard,
          height: 32,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          decoration: BoxDecoration(
            color: filled ? t.ink : t.card,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
              color: filled ? t.ink : (selected ? t.ink : t.line),
              width: selected && outlined ? 1.5 : 1,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                outlined && selected ? FLucideIcons.check : icon,
                size: 14,
                color: fg,
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: TextStyle(
                  fontSize: 13,
                  color: fg,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ---------- 列表 ----------

class _TicketList extends ConsumerStatefulWidget {
  const _TicketList({required this.desktop});

  final bool desktop;

  @override
  ConsumerState<_TicketList> createState() => _TicketListState();
}

class _TicketListState extends ConsumerState<_TicketList> {
  /// 上一份结果：切换筛选时新结果到达前继续显示它，到达后做增删动画，不闪骨架屏。
  List<SubscriptionView>? _last;

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(subscriptionListStateProvider);
    final provider = allSubscriptionsProvider(state.toQuery());
    final async = ref.watch(provider);
    if (async.hasValue) _last = async.requireValue;
    final items = async.value ?? _last;
    final selected = ref.watch(selectedSubscriptionProvider);
    final m = Motion.of(context);

    final Widget child;
    if (items == null) {
      child = async.hasError
          ? ErrorState(
              error: async.error!,
              onRetry: () => ref.invalidate(provider),
            )
          : TesseraSkeleton(child: _skeleton());
    } else if (items.isEmpty) {
      child = state.narrowed
          ? EmptyState(
              icon: FLucideIcons.searchX,
              message: '没有符合条件的订阅',
              actionLabel: '清除筛选',
              actionIcon: FLucideIcons.funnelX,
              onAction: ref.read(subscriptionListStateProvider.notifier).clear,
            )
          : EmptyState(
              icon: FLucideIcons.ticket,
              message: '还没有订阅',
              actionLabel: '新建订阅',
              actionIcon: FLucideIcons.plus,
              onAction: () => showSubscriptionEditor(context),
            );
    } else {
      final now = today();
      child = RefreshIndicator(
        onRefresh: () => ref.refresh(provider.future),
        child: AnimatedTicketList(
          items: sortForTickets(items),
          padding: EdgeInsets.fromLTRB(16, 2, 16, widget.desktop ? 24 : 96),
          itemBuilder: (context, s) => TicketCard(
            data: TicketData.fromView(s, now),
            compact: widget.desktop,
            selected: widget.desktop && selected == s.id,
            heroTag: widget.desktop ? null : 'ticket-${s.id}',
            onTap: widget.desktop
                ? () => ref
                      .read(selectedSubscriptionProvider.notifier)
                      .select(s.id)
                : () => context.push('/subscriptions/${s.id}', extra: s),
          ),
        ),
      );
    }

    return AnimatedSwitcher(
      duration: m.base,
      switchInCurve: Motion.standard,
      switchOutCurve: Motion.standard,
      layoutBuilder: (current, previous) => Stack(
        alignment: Alignment.topCenter,
        children: [...previous, ?current],
      ),
      child: KeyedSubtree(
        key: ValueKey(
          items == null
              ? (async.hasError ? 'error' : 'loading')
              : items.isEmpty
              ? 'empty-${state.narrowed}'
              : 'list',
        ),
        child: child,
      ),
    );
  }

  Widget _skeleton() {
    final data = TicketData.fromView(placeholderSubscription(), today());
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 2, 16, 24),
      physics: const NeverScrollableScrollPhysics(),
      itemCount: 5,
      separatorBuilder: (_, _) => const SizedBox(height: 10),
      itemBuilder: (_, _) => TicketCard(data: data, compact: widget.desktop),
    );
  }
}

/// 票根列表：按 id 比对新旧结果。离开的项淡出并收起高度，新来的项展开并淡入（`base`），
/// 留下的项随之平滑移位。减少动态效果时直接切换。
class AnimatedTicketList extends StatefulWidget {
  const AnimatedTicketList({
    super.key,
    required this.items,
    required this.itemBuilder,
    this.padding = EdgeInsets.zero,
    this.spacing = 10,
  });

  final List<SubscriptionView> items;
  final Widget Function(BuildContext context, SubscriptionView item)
  itemBuilder;
  final EdgeInsets padding;
  final double spacing;

  @override
  State<AnimatedTicketList> createState() => _AnimatedTicketListState();
}

class _ListEntry {
  _ListEntry(this.item, {this.entering = false});

  SubscriptionView item;
  final bool entering;
  bool leaving = false;
}

class _AnimatedTicketListState extends State<AnimatedTicketList> {
  late List<_ListEntry> _entries = [
    for (final i in widget.items) _ListEntry(i),
  ];

  @override
  void didUpdateWidget(AnimatedTicketList old) {
    super.didUpdateWidget(old);
    final present = {
      for (final e in _entries)
        if (!e.leaving) e.item.id: e,
    };
    final next = <_ListEntry>[
      for (final item in widget.items)
        if (present[item.id] case final e?)
          (e..item = item)
        else
          _ListEntry(item, entering: true),
    ];
    final ids = {for (final i in widget.items) i.id};
    // 被移除的项留在原来的相对位置，播完收起动画再删掉。
    for (var i = 0; i < _entries.length; i++) {
      final e = _entries[i];
      if (ids.contains(e.item.id)) continue;
      e.leaving = true;
      var at = 0;
      for (var j = i - 1; j >= 0; j--) {
        final k = next.indexOf(_entries[j]);
        if (k >= 0) {
          at = k + 1;
          break;
        }
      }
      next.insert(at, e);
    }
    _entries = next;
  }

  void _remove(_ListEntry e) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && e.leaving) setState(() => _entries.remove(e));
    });
  }

  @override
  Widget build(BuildContext context) => ListView.builder(
    padding: widget.padding,
    physics: const AlwaysScrollableScrollPhysics(),
    itemCount: _entries.length,
    itemBuilder: (context, i) {
      final e = _entries[i];
      return _AnimatedEntry(
        key: ValueKey(e.item.id),
        entering: e.entering,
        leaving: e.leaving,
        onGone: () => _remove(e),
        child: Padding(
          padding: EdgeInsets.only(bottom: widget.spacing),
          child: widget.itemBuilder(context, e.item),
        ),
      );
    },
  );
}

class _AnimatedEntry extends StatefulWidget {
  const _AnimatedEntry({
    super.key,
    required this.entering,
    required this.leaving,
    required this.onGone,
    required this.child,
  });

  final bool entering;
  final bool leaving;
  final VoidCallback onGone;
  final Widget child;

  @override
  State<_AnimatedEntry> createState() => _AnimatedEntryState();
}

class _AnimatedEntryState extends State<_AnimatedEntry>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    value: widget.entering || widget.leaving ? 0 : 1,
  );
  late final Animation<double> _curve = CurvedAnimation(
    parent: _c,
    curve: Motion.standard,
  );
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _c.duration = Motion.of(context).base;
    if (!_started) {
      _started = true;
      if (widget.entering && !widget.leaving) _c.forward();
    }
  }

  @override
  void didUpdateWidget(_AnimatedEntry old) {
    super.didUpdateWidget(old);
    if (widget.leaving && !old.leaving) {
      _c.reverse().whenCompleteOrCancel(() {
        if (widget.leaving) widget.onGone();
      });
    } else if (!widget.leaving && old.leaving) {
      _c.forward();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => IgnorePointer(
    ignoring: widget.leaving,
    child: SizeTransition(
      sizeFactor: _curve,
      alignment: Alignment.topCenter,
      child: FadeTransition(opacity: _curve, child: widget.child),
    ),
  );
}

// ---------- 桌面详情栏 ----------

/// 桌面详情栏：切换订阅时内容交叉淡入并上移 8px（`base`）。
class _DesktopDetailPane extends ConsumerWidget {
  const _DesktopDetailPane({this.routeId});

  final String? routeId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final id = ref.watch(selectedSubscriptionProvider) ?? routeId;
    final Widget child;
    if (id == null) {
      child = const EmptyState(icon: FLucideIcons.ticket, message: '选择一张票查看详情');
    } else {
      final listed = ref
          .watch(allSubscriptionsProvider(ref.watch(subscriptionQueryProvider)))
          .value
          ?.where((s) => s.id == id)
          .firstOrNull;
      final s =
          ref.watch(subscriptionDetailProvider(id)).value?.subscription ??
          listed;
      void select(String? next) =>
          ref.read(selectedSubscriptionProvider.notifier).select(next);
      child = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            height: 52,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 8, 16, 0),
              child: Row(
                children: [
                  const Spacer(),
                  if (s != null)
                    SubscriptionMenu(
                      subscription: s,
                      onDeleted: () {
                        select(null);
                        if (GoRouterState.of(context).uri.path !=
                            '/subscriptions') {
                          context.go('/subscriptions');
                        }
                      },
                    ),
                ],
              ),
            ),
          ),
          Expanded(
            child: Align(
              alignment: Alignment.topCenter,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 760),
                child: SubscriptionDetailView(
                  id: id,
                  seed: listed,
                  padding: const EdgeInsets.fromLTRB(24, 0, 24, 40),
                  onOpenSubscription: select,
                ),
              ),
            ),
          ),
        ],
      );
    }
    return FadeSwitch(
      rise: 8,
      child: KeyedSubtree(key: ValueKey(id ?? '_none'), child: child),
    );
  }
}
