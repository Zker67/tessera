import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../features/search/search_overlay.dart';
import '../theme/tokens.dart';
import 'destinations.dart';
import 'layout.dart';

/// 每个页面的外框。
///
/// - 手机：顶部标题栏（顶层页：大标题 + 搜索；子页：返回 + 标题）+ 内容；
/// - 桌面：标题和返回在外壳顶栏里，这里只放 [actions] 工具条（有的话）+ 内容。
///
/// [title] 为空时用 [routeTitle]。[actions] 是页面级按钮（如"编辑""归档"）。
class PageFrame extends StatelessWidget {
  const PageFrame({
    super.key,
    this.title,
    this.actions = const [],
    required this.child,
    this.showSearch = true,
  });

  final String? title;
  final List<Widget> actions;
  final Widget child;

  /// 手机顶层页标题栏是否显示搜索按钮。
  final bool showSearch;

  @override
  Widget build(BuildContext context) {
    final location = GoRouterState.of(context).uri.path;
    final text = title ?? routeTitle(location);
    final t = TesseraTokens.of(context);

    if (isDesktopLayout(context)) {
      if (actions.isEmpty) return child;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: _spaced(actions),
            ),
          ),
          Expanded(child: child),
        ],
      );
    }

    final top = isTopLevel(location);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: 56,
          child: Padding(
            padding: EdgeInsets.fromLTRB(top ? 16 : 4, 0, 8, 0),
            child: Row(
              children: [
                if (!top)
                  FButton.icon(
                    onPress: () => goBack(context),
                    variant: FButtonVariant.ghost,
                    child: const Icon(FLucideIcons.chevronLeft),
                  ),
                if (!top) const SizedBox(width: 4),
                Expanded(
                  child: Text(
                    text,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: top ? 22 : 17,
                      fontWeight: FontWeight.w600,
                      color: t.ink,
                    ),
                  ),
                ),
                ..._spaced(actions),
                if (top && showSearch)
                  FButton.icon(
                    onPress: () => openSearch(context),
                    variant: FButtonVariant.ghost,
                    child: const Icon(FLucideIcons.search),
                  ),
              ],
            ),
          ),
        ),
        Expanded(child: child),
      ],
    );
  }
}

List<Widget> _spaced(List<Widget> items) => [
  for (var i = 0; i < items.length; i++) ...[
    if (i > 0) const SizedBox(width: 8),
    items[i],
  ],
];

/// 返回：能 pop 就 pop，否则去上一级路径。
void goBack(BuildContext context) {
  if (context.canPop()) {
    context.pop();
  } else {
    final location = GoRouterState.of(context).uri.path;
    var parent = parentLocation(location);
    if (!isDesktopLayout(context) &&
        (parent == '/library' || parent == '/settings')) {
      parent = '/me';
    }
    context.go(parent);
  }
}
