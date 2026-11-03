import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api/models.dart';
import '../../api/subscriptions_api.dart';

/// 订阅页状态筛选（`.ui/layouts.md`「订阅」）。
enum SubscriptionFilter {
  all('全部'),
  active('使用中'),
  trial('试用'),
  pendingActivation('待激活'),
  expired('已到期'),
  needsReview('需核对');

  const SubscriptionFilter(this.label);
  final String label;

  /// 路由查询参数 `?status=` 的值 → 筛选。未知值按"全部"。
  static SubscriptionFilter fromQuery(String? status) => switch (status) {
    'active' => active,
    'trial' => trial,
    'pending_activation' || 'pending_claim' => pendingActivation,
    'expired' => expired,
    'needs_review' || 'needs_attention' => needsReview,
    _ => all,
  };

  /// 对应的路由查询参数值；"全部"为 null。
  String? get queryValue => switch (this) {
    all => null,
    active => 'active',
    trial => 'trial',
    pendingActivation => 'pending_activation',
    expired => 'expired',
    needsReview => 'needs_review',
  };
}

/// 列表条件：状态筛选 + 搜索词 + 是否包含已归档。
class SubscriptionListState {
  const SubscriptionListState({
    this.filter = SubscriptionFilter.all,
    this.search = '',
    this.includeArchived = false,
  });

  final SubscriptionFilter filter;
  final String search;
  final bool includeArchived;

  /// 是否处于"有筛选"状态（空结果时显示"清除筛选"）。
  bool get narrowed =>
      filter != SubscriptionFilter.all || search.trim().isNotEmpty;

  SubscriptionListState copyWith({
    SubscriptionFilter? filter,
    String? search,
    bool? includeArchived,
  }) => SubscriptionListState(
    filter: filter ?? this.filter,
    search: search ?? this.search,
    includeArchived: includeArchived ?? this.includeArchived,
  );

  /// 转成服务端查询。需核对用 `needs_attention=true`。
  SubscriptionQuery toQuery() {
    final q = search.trim();
    return SubscriptionQuery(
      q: q.isEmpty ? null : q,
      usageStatus: switch (filter) {
        SubscriptionFilter.active => 'active',
        SubscriptionFilter.trial => 'trial',
        SubscriptionFilter.pendingActivation => 'pending_activation',
        SubscriptionFilter.expired => 'expired',
        _ => null,
      },
      needsAttention: filter == SubscriptionFilter.needsReview ? true : null,
      includeArchived: includeArchived ? true : null,
    );
  }
}

class SubscriptionListNotifier extends Notifier<SubscriptionListState> {
  @override
  SubscriptionListState build() => const SubscriptionListState();

  void setFilter(SubscriptionFilter f) => state = state.copyWith(filter: f);

  /// 搜索词（页面已做防抖）。
  void setSearch(String q) => state = state.copyWith(search: q);

  void toggleArchived() =>
      state = state.copyWith(includeArchived: !state.includeArchived);

  void clear() =>
      state = SubscriptionListState(includeArchived: state.includeArchived);
}

final subscriptionListStateProvider =
    NotifierProvider<SubscriptionListNotifier, SubscriptionListState>(
      SubscriptionListNotifier.new,
    );

/// 当前条件对应的列表查询，配合 `allSubscriptionsProvider(query)` 使用。
final subscriptionQueryProvider = Provider<SubscriptionQuery>(
  (ref) => ref.watch(subscriptionListStateProvider).toQuery(),
);

class SelectedSubscriptionNotifier extends Notifier<String?> {
  @override
  String? build() => null;

  void select(String? id) => state = id;
}

/// 桌面三栏中选中的订阅。
final selectedSubscriptionProvider =
    NotifierProvider<SelectedSubscriptionNotifier, String?>(
      SelectedSubscriptionNotifier.new,
    );

/// 列表排序：已到期 / 已撤销排最后，其余按下一个事件的日期，日期未知的排在已知之后。
List<SubscriptionView> sortForTickets(List<SubscriptionView> items) {
  const ended = {'expired', 'revoked'};
  final list = [...items];
  int rank(SubscriptionView s) {
    if (s.archived) return 3;
    if (ended.contains(s.usageStatus)) return 2;
    return s.nextEvent == null ? 1 : 0;
  }

  list.sort((a, b) {
    final r = rank(a).compareTo(rank(b));
    if (r != 0) return r;
    final d = (a.nextEvent?.at ?? '').compareTo(b.nextEvent?.at ?? '');
    if (d != 0) return d;
    return a.title.compareTo(b.title);
  });
  return list;
}
