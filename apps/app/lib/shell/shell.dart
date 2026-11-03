import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../data/providers.dart';
import '../features/search/search_overlay.dart';
import '../features/subscriptions/subscription_editor.dart';
import '../theme/motion.dart';
import '../theme/tokens.dart';
import 'destinations.dart';
import 'layout.dart';
import 'page_frame.dart';

export 'layout.dart';

/// 自适应外壳：手机底部导航 + 新建按钮；桌面左侧导航 + 顶部栏。
class AdaptiveShell extends StatelessWidget {
  const AdaptiveShell({super.key, required this.location, required this.child});

  final String location;
  final Widget child;

  @override
  Widget build(BuildContext context) => isDesktopLayout(context)
      ? _DesktopShell(location: location, child: child)
      : _PhoneShell(location: location, child: child);
}

class _PhoneShell extends StatelessWidget {
  const _PhoneShell({required this.location, required this.child});

  final String location;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    final top = isTopLevel(location);
    final index = destinationIndex(phoneDestinations, location);
    return FScaffold(
      childPad: false,
      footer: top
          ? FBottomNavigationBar(
              index: index,
              safeAreaBottom: true,
              onChange: (i) => context.go(phoneDestinations[i].path),
              children: [
                for (final d in phoneDestinations)
                  FBottomNavigationBarItem(
                    icon: d.path == '/upcoming'
                        ? _CountDot(child: Icon(d.icon))
                        : Icon(d.icon),
                    label: Text(d.label),
                  ),
              ],
            )
          : null,
      child: Stack(
        children: [
          SafeArea(bottom: !top, child: child),
          Positioned(
            right: 16,
            bottom: 16,
            child: AnimatedScale(
              scale: top ? 1 : 0,
              duration: m.base,
              curve: top ? Motion.emphasized : Motion.standard,
              child: Semantics(
                button: true,
                label: '新建订阅',
                child: Material(
                  color: t.ink,
                  shape: const CircleBorder(),
                  elevation: 3,
                  child: InkWell(
                    customBorder: const CircleBorder(),
                    onTap: top ? () => showSubscriptionEditor(context) : null,
                    child: SizedBox.square(
                      dimension: 56,
                      child: Icon(FLucideIcons.plus, color: t.onInk),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _OpenSearchIntent extends Intent {
  const _OpenSearchIntent();
}

class _NewSubscriptionIntent extends Intent {
  const _NewSubscriptionIntent();
}

class _DesktopShell extends StatelessWidget {
  const _DesktopShell({required this.location, required this.child});

  final String location;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final index = destinationIndex(desktopDestinations, location);
    final top = isTopLevel(location);
    return Shortcuts(
      shortcuts: const {
        SingleActivator(LogicalKeyboardKey.keyK, control: true):
            _OpenSearchIntent(),
        SingleActivator(LogicalKeyboardKey.keyN, control: true):
            _NewSubscriptionIntent(),
      },
      child: Actions(
        actions: {
          _OpenSearchIntent: CallbackAction<_OpenSearchIntent>(
            onInvoke: (_) => openSearch(context),
          ),
          _NewSubscriptionIntent: CallbackAction<_NewSubscriptionIntent>(
            onInvoke: (_) => showSubscriptionEditor(context),
          ),
        },
        child: Focus(
          autofocus: true,
          child: FScaffold(
            childPad: false,
            sidebar: _Sidebar(index: index),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  height: 56,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  decoration: BoxDecoration(
                    border: Border(bottom: BorderSide(color: t.line)),
                  ),
                  child: Row(
                    children: [
                      AnimatedSize(
                        duration: Motion.of(context).fast,
                        child: top
                            ? const SizedBox(width: 4)
                            : Padding(
                                padding: const EdgeInsets.only(right: 6),
                                child: FButton.icon(
                                  onPress: () => goBack(context),
                                  variant: FButtonVariant.ghost,
                                  child: const Icon(FLucideIcons.chevronLeft),
                                ),
                              ),
                      ),
                      Expanded(
                        child: FadeSwitch(
                          rise: 4,
                          child: Align(
                            key: ValueKey(routeTitle(location)),
                            alignment: Alignment.centerLeft,
                            child: Text(
                              routeTitle(location),
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 20,
                                fontWeight: FontWeight.w600,
                                color: t.ink,
                              ),
                            ),
                          ),
                        ),
                      ),
                      _SearchButton(onTap: () => openSearch(context)),
                      const SizedBox(width: 10),
                      FButton(
                        onPress: () => showSubscriptionEditor(context),
                        mainAxisSize: MainAxisSize.min,
                        size: FButtonSizeVariant.sm,
                        prefix: const Icon(FLucideIcons.plus),
                        child: const Text('新建'),
                      ),
                    ],
                  ),
                ),
                Expanded(child: child),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// 桌面侧边导航。选中：`sel` 底色 + 加粗，不用竖条（设计合同）。
class _Sidebar extends StatelessWidget {
  const _Sidebar({required this.index});

  final int index;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Container(
      width: 208,
      decoration: BoxDecoration(
        color: t.bg,
        border: Border(right: BorderSide(color: t.line)),
      ),
      child: SafeArea(
        right: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 16, 18),
              child: Row(
                children: [
                  Icon(FLucideIcons.ticket, color: t.ink, size: 20),
                  const SizedBox(width: 8),
                  Text(
                    'Tessera',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 16,
                      color: t.ink,
                    ),
                  ),
                ],
              ),
            ),
            for (var i = 0; i < desktopDestinations.length; i++)
              _NavItem(
                destination: desktopDestinations[i],
                selected: i == index,
                showCount: desktopDestinations[i].path == '/upcoming',
              ),
          ],
        ),
      ),
    );
  }
}

class _NavItem extends StatefulWidget {
  const _NavItem({
    required this.destination,
    required this.selected,
    required this.showCount,
  });

  final Destination destination;
  final bool selected;
  final bool showCount;

  @override
  State<_NavItem> createState() => _NavItemState();
}

class _NavItemState extends State<_NavItem> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    final d = widget.destination;
    final selected = widget.selected;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
      child: Semantics(
        button: true,
        selected: selected,
        label: d.label,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hover = true),
          onExit: (_) => setState(() => _hover = false),
          child: PressScale(
            onTap: () => context.go(d.path),
            child: AnimatedContainer(
              duration: m.fast,
              curve: Motion.standard,
              height: 40,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: selected
                    ? t.sel
                    : (_hover ? t.sunk : t.sunk.withValues(alpha: 0)),
                borderRadius: BorderRadius.circular(
                  TesseraTokens.controlRadius,
                ),
              ),
              child: Row(
                children: [
                  Icon(d.icon, size: 18, color: selected ? t.ink : t.ink2),
                  const SizedBox(width: 10),
                  Expanded(
                    child: AnimatedDefaultTextStyle(
                      duration: m.fast,
                      style: TextStyle(
                        fontSize: 14,
                        color: selected ? t.ink : t.ink2,
                        fontWeight: selected
                            ? FontWeight.w700
                            : FontWeight.w400,
                        fontFamily: DefaultTextStyle.of(context)
                            .style
                            .fontFamily,
                        fontFamilyFallback: DefaultTextStyle.of(context)
                            .style
                            .fontFamilyFallback,
                      ),
                      child: Text(d.label),
                    ),
                  ),
                  if (widget.showCount) const _CountPill(),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// 未处理的应用内提醒数（桌面导航"近期"右侧）。没有或加载失败时不显示。
class _CountPill extends ConsumerWidget {
  const _CountPill();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final count = ref.watch(unhandledReminderCountProvider).value ?? 0;
    return AnimatedScale(
      scale: count > 0 ? 1 : 0,
      duration: Motion.of(context).base,
      curve: Motion.emphasized,
      child: Container(
        constraints: const BoxConstraints(minWidth: 20),
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
        decoration: BoxDecoration(
          color: t.red,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(
          count > 99 ? '99+' : '$count',
          textAlign: TextAlign.center,
          style: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w600,
            color: Color(0xFFFFFFFF),
            fontFamily: TesseraTokens.numberFont,
          ),
        ),
      ),
    );
  }
}

/// 手机底部导航"近期"图标上的红点。
class _CountDot extends ConsumerWidget {
  const _CountDot({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final count = ref.watch(unhandledReminderCountProvider).value ?? 0;
    return Stack(
      clipBehavior: Clip.none,
      children: [
        child,
        if (count > 0)
          Positioned(
            right: -3,
            top: -2,
            child: Container(
              width: 8,
              height: 8,
              decoration: BoxDecoration(color: t.red, shape: BoxShape.circle),
            ),
          ),
      ],
    );
  }
}

/// 顶栏搜索入口：看起来像输入框，点开搜索浮层；右侧提示 Ctrl K。
class _SearchButton extends StatelessWidget {
  const _SearchButton({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return HoverLift(
      lift: 0,
      builder: (context, hovered) => GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: Motion.of(context).fast,
          width: 220,
          height: 34,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          decoration: BoxDecoration(
            color: hovered ? t.sel : t.sunk,
            borderRadius: BorderRadius.circular(TesseraTokens.controlRadius),
            border: Border.all(color: t.line),
          ),
          child: Row(
            children: [
              Icon(FLucideIcons.search, size: 15, color: t.ink3),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '搜索',
                  style: TextStyle(fontSize: 13, color: t.ink3),
                ),
              ),
              Text(
                'Ctrl K',
                style: TextStyle(
                  fontSize: 12,
                  color: t.ink3,
                  fontFamily: TesseraTokens.numberFont,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
