import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../../data/providers.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import 'detail/detail_view.dart';
import 'subscriptions_page.dart';

/// 订阅详情（`/subscriptions/:id`）。数据：`subscriptionDetailProvider(id)`。
///
/// - 手机：二级页面。列表通过 `extra` 传入已有的视图，首帧就有票根头部，Hero 从列表飞到这里；
/// - 桌面：订阅页三栏，选中这个订阅（详情在右栏）。
class SubscriptionDetailPage extends ConsumerWidget {
  const SubscriptionDetailPage({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (isDesktopLayout(context)) return SubscriptionsPage(selectedId: id);

    final extra = GoRouterState.of(context).extra;
    final seed = extra is SubscriptionView && extra.id == id ? extra : null;
    final s =
        ref.watch(subscriptionDetailProvider(id)).value?.subscription ?? seed;
    return PageFrame(
      actions: [
        if (s != null)
          SubscriptionMenu(subscription: s, onDeleted: () => goBack(context)),
      ],
      child: SubscriptionDetailView(
        id: id,
        seed: seed,
        heroTag: 'ticket-$id',
        onOpenSubscription: (other) => context.push('/subscriptions/$other'),
      ),
    );
  }
}
