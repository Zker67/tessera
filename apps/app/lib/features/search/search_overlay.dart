import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/motion.dart';
import '../../theme/tokens.dart';
import '../../widgets/badges.dart';
import '../../widgets/feedback.dart';

/// 打开搜索：桌面弹出浮层（Ctrl+K 同此），手机进入全屏搜索页 `/search`。
Future<void> openSearch(BuildContext context) async {
  if (!isDesktopLayout(context)) {
    await context.push('/search');
    return;
  }
  final m = Motion.of(context);
  await showGeneralDialog<void>(
    context: context,
    barrierDismissible: true,
    barrierLabel: '关闭搜索',
    barrierColor: const Color(0x55000000),
    transitionDuration: m.base,
    pageBuilder: (ctx, _, _) => Align(
      alignment: const Alignment(0, -0.55),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 640, maxHeight: 520),
        child: Material(
          color: TesseraTokens.of(ctx).card,
          elevation: 16,
          shadowColor: const Color(0x55000000),
          borderRadius: BorderRadius.circular(TesseraTokens.heroRadius),
          clipBehavior: Clip.antiAlias,
          child: const SearchPanel(overlay: true),
        ),
      ),
    ),
    transitionBuilder: (ctx, animation, _, child) {
      final curved = CurvedAnimation(parent: animation, curve: Motion.standard);
      return FadeTransition(
        opacity: curved,
        child: ScaleTransition(
          scale: Tween(begin: 0.96, end: 1.0).animate(curved),
          alignment: Alignment.topCenter,
          child: child,
        ),
      );
    },
  );
}

/// 手机全屏搜索页。
class SearchPage extends StatelessWidget {
  const SearchPage({super.key});

  @override
  Widget build(BuildContext context) => const FScaffold(
    childPad: false,
    child: SafeArea(child: PageFrame(showSearch: false, child: SearchPanel())),
  );
}

/// 订阅搜索（`/api/subscriptions?q=`，含已归档，最多 20 条）。
final searchSubscriptionsProvider = FutureProvider.autoDispose
    .family<List<SubscriptionView>, String>(
      (ref, q) async =>
          (await ref
                  .watch(requireApiProvider)
                  .subscriptions(
                    SubscriptionQuery(q: q, includeArchived: true, limit: 20),
                  ))
              .items,
    );

enum SearchHitKind { subscription, service }

class SearchHit {
  const SearchHit({
    required this.kind,
    required this.id,
    required this.title,
    this.subtitle,
    this.availability,
    this.muted = false,
  });

  final SearchHitKind kind;
  final String id;
  final String title;
  final String? subtitle;

  /// 订阅的可用性（服务为 null）。
  final String? availability;
  final bool muted;

  String get path => kind == SearchHitKind.subscription
      ? '/subscriptions/$id'
      : '/library/services/$id';
}

/// 搜索主体：输入框 + 分组结果（订阅、服务）。↑↓ 选择，回车打开，Esc 关闭。
class SearchPanel extends ConsumerStatefulWidget {
  const SearchPanel({super.key, this.overlay = false});

  /// 是否在桌面浮层里（打开结果前先关闭浮层）。
  final bool overlay;

  @override
  ConsumerState<SearchPanel> createState() => _SearchPanelState();
}

class _SearchPanelState extends ConsumerState<SearchPanel> {
  static const _debounce = Duration(milliseconds: 250);

  final _controller = TextEditingController();
  final _scroll = ScrollController();
  final _keys = <int, GlobalKey>{};
  Timer? _timer;
  String _query = '';
  int _selected = 0;
  bool _opened = false;
  List<SearchHit> _hits = const [];

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _onChanged(TextEditingValue value) {
    _timer?.cancel();
    _timer = Timer(_debounce, () {
      if (!mounted) return;
      final q = value.text.trim();
      if (q != _query) {
        setState(() {
          _query = q;
          _selected = 0;
        });
      }
    });
  }

  void _move(int delta) {
    if (_hits.isEmpty) return;
    setState(() => _selected = (_selected + delta) % _hits.length);
    final ctx = _keys[_selected]?.currentContext;
    if (ctx != null) {
      Scrollable.ensureVisible(
        ctx,
        duration: Motion.of(context).fast,
        alignmentPolicy: delta > 0
            ? ScrollPositionAlignmentPolicy.keepVisibleAtEnd
            : ScrollPositionAlignmentPolicy.keepVisibleAtStart,
      );
    }
  }

  void _open(SearchHit hit) {
    if (_opened) return;
    _opened = true;
    final router = GoRouter.of(context);
    if (widget.overlay) Navigator.of(context).pop();
    router.go(hit.path);
  }

  void _openSelected() {
    if (_hits.isEmpty) return;
    _open(_hits[_selected.clamp(0, _hits.length - 1)]);
  }

  KeyEventResult _onKey(FocusNode _, KeyEvent event) {
    if (event is KeyUpEvent) return KeyEventResult.ignored;
    switch (event.logicalKey) {
      case LogicalKeyboardKey.arrowDown:
        _move(1);
        return KeyEventResult.handled;
      case LogicalKeyboardKey.arrowUp:
        _move(-1);
        return KeyEventResult.handled;
      case LogicalKeyboardKey.enter || LogicalKeyboardKey.numpadEnter:
        if (event is KeyDownEvent) _openSelected();
        return KeyEventResult.handled;
      case LogicalKeyboardKey.escape:
        if (event is KeyDownEvent) Navigator.of(context).maybePop();
        return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final q = _query;
    final subs = q.isEmpty ? null : ref.watch(searchSubscriptionsProvider(q));
    final services = q.isEmpty ? null : ref.watch(serviceSearchProvider(q));

    final subHits = [
      for (final s in subs?.value ?? const <SubscriptionView>[])
        SearchHit(
          kind: SearchHitKind.subscription,
          id: s.id,
          title: s.title,
          subtitle: [
            if (s.title != s.serviceName) s.serviceName,
            ?s.planName,
            ?s.account?.alias,
          ].join(' · '),
          availability: s.availability,
          muted: s.archived || s.ended,
        ),
    ];
    final serviceHits = [
      for (final r in services?.value?.items ?? const <ServiceSearchResult>[])
        SearchHit(
          kind: SearchHitKind.service,
          id: r.serviceId,
          title: r.serviceName,
          subtitle: [
            ?r.categoryName,
            if (r.matchedUseCases.isNotEmpty) r.matchedUseCases.first.title,
            if (r.subscriptions.isNotEmpty) '${r.subscriptions.length} 个订阅',
          ].join(' · '),
        ),
    ];
    _hits = [...subHits, ...serviceHits];
    if (_selected >= _hits.length) _selected = 0;

    final loading =
        (subs?.isLoading ?? false) || (services?.isLoading ?? false);
    final error = subs?.error ?? services?.error;

    Widget line(IconData icon, String text) => Padding(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 18),
      child: Row(
        children: [
          Icon(icon, size: 15, color: t.ink3),
          const SizedBox(width: 8),
          Expanded(
            child: Text(text, style: TextStyle(fontSize: 13.5, color: t.ink3)),
          ),
        ],
      ),
    );

    Widget? body;
    if (q.isEmpty) {
      body = null;
    } else if (_hits.isNotEmpty) {
      var index = 0;
      final children = <Widget>[];
      void group(String title, IconData icon, List<SearchHit> hits) {
        if (hits.isEmpty) return;
        children.add(_GroupHeader(title: title, icon: icon));
        for (final h in hits) {
          final i = index++;
          children.add(
            _HitRow(
              key: _keys.putIfAbsent(i, GlobalKey.new),
              hit: h,
              selected: i == _selected,
              onHover: () => setState(() => _selected = i),
              onTap: () => _open(h),
            ),
          );
        }
      }

      group('订阅', FLucideIcons.ticket, subHits);
      group('服务', FLucideIcons.package, serviceHits);
      body = ListView(
        controller: _scroll,
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(8, 0, 8, 10),
        children: children,
      );
    } else if (error != null) {
      body = line(FLucideIcons.circleAlert, describeError(error));
    } else if (loading) {
      body = line(FLucideIcons.loaderCircle, '搜索中…');
    } else {
      body = line(FLucideIcons.searchX, '没有找到"$q"');
    }

    return Focus(
      onKeyEvent: _onKey,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.all(12),
            child: FTextField(
              control: FTextFieldControl.managed(
                controller: _controller,
                onChange: _onChanged,
              ),
              hint: '搜索订阅、服务、用途',
              autofocus: true,
              textInputAction: TextInputAction.search,
              onSubmit: (_) => _openSelected(),
              prefixBuilder: (context, style, variants) => const Padding(
                padding: EdgeInsetsDirectional.only(start: 10, end: 4),
                child: Icon(FLucideIcons.search, size: 16),
              ),
            ),
          ),
          if (body != null)
            Flexible(
              child: FadeSwitch(
                child: KeyedSubtree(
                  key: ValueKey(_hits.isEmpty ? 'line' : 'list'),
                  child: body,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _GroupHeader extends StatelessWidget {
  const _GroupHeader({required this.title, required this.icon});

  final String title;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
      child: Row(
        children: [
          Icon(icon, size: 13, color: t.ink3),
          const SizedBox(width: 6),
          Text(
            title,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: t.ink3,
              letterSpacing: 0.4,
            ),
          ),
        ],
      ),
    );
  }
}

class _HitRow extends StatelessWidget {
  const _HitRow({
    super.key,
    required this.hit,
    required this.selected,
    required this.onHover,
    required this.onTap,
  });

  final SearchHit hit;
  final bool selected;
  final VoidCallback onHover;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    final subtitle = hit.subtitle;
    return Semantics(
      selected: selected,
      button: true,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => onHover(),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: onTap,
          child: AnimatedContainer(
            duration: m.fast,
            curve: Motion.standard,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            decoration: BoxDecoration(
              color: selected ? t.sel : t.card.withValues(alpha: 0),
              borderRadius: BorderRadius.circular(TesseraTokens.controlRadius),
            ),
            child: Opacity(
              opacity: hit.muted ? 0.55 : 1,
              child: Row(
                children: [
                  Icon(
                    hit.kind == SearchHitKind.subscription
                        ? FLucideIcons.ticket
                        : FLucideIcons.package,
                    size: 17,
                    color: selected ? t.ink : t.ink2,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          hit.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w600,
                            color: t.ink,
                          ),
                        ),
                        if (subtitle != null && subtitle.isNotEmpty)
                          Text(
                            subtitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 12.5, color: t.ink2),
                          ),
                      ],
                    ),
                  ),
                  if (hit.availability != null) ...[
                    const SizedBox(width: 8),
                    AvailabilityBadge(hit.availability!),
                  ],
                  AnimatedOpacity(
                    opacity: selected ? 1 : 0,
                    duration: m.fast,
                    child: Padding(
                      padding: const EdgeInsets.only(left: 8),
                      child: Icon(
                        FLucideIcons.cornerDownLeft,
                        size: 14,
                        color: t.ink3,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
