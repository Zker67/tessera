import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../shell/layout.dart';

/// 从近期页、花费页打开一条订阅。
///
/// - 手机：推入详情页 `/subscriptions/:id`，返回回到原页面；
/// - 桌面：切到订阅页并定位到这条订阅（同一路由，由订阅页决定三栏中选中哪一项）。
void openSubscription(BuildContext context, String id) {
  if (id.isEmpty) return;
  if (isDesktopLayout(context)) {
    context.go('/subscriptions/$id');
  } else {
    context.push('/subscriptions/$id');
  }
}

/// 订阅页"需核对"筛选。
void openNeedsReview(BuildContext context) =>
    context.go('/subscriptions?status=needs_review');
