import 'package:material_ui/material_ui.dart';

/// 动效 token（`.ui/components.md`「动效」）。
///
/// 用法：`final m = Motion.of(context);` 然后用 `m.fast` / `m.base` / `m.slow` 和对应曲线。
/// 系统开启"减少动态效果"时所有时长为 0，[Motion.reduced] 为 true，调用方应取消依次出现和飞行过渡。
@immutable
class Motion {
  const Motion._(this.reduced);

  /// 是否减少动态效果。
  final bool reduced;

  static const Duration _fast = Duration(milliseconds: 120);
  static const Duration _base = Duration(milliseconds: 200);
  static const Duration _slow = Duration(milliseconds: 320);
  static const Duration _stagger = Duration(milliseconds: 30);
  static const Duration _staggerMax = Duration(milliseconds: 400);

  /// 选中描边、悬停、按压回弹。
  Duration get fast => reduced ? Duration.zero : _fast;

  /// 页面切换、展开收起、toast、对话框。
  Duration get base => reduced ? Duration.zero : _base;

  /// 详情打开、底部面板、拼图重排。
  Duration get slow => reduced ? Duration.zero : _slow;

  /// 依次出现时每项的间隔（只用于月均拼图首次出现）。
  Duration get stagger => reduced ? Duration.zero : _stagger;

  /// 依次出现的总时长上限。
  Duration get staggerMax => reduced ? Duration.zero : _staggerMax;

  /// 第 [index] 项依次出现的延迟，总长不超过 [staggerMax]。
  Duration staggerDelay(int index, int count) {
    if (reduced || count <= 1) return Duration.zero;
    final step = Duration(
      microseconds: (_staggerMax.inMicroseconds / count)
          .clamp(0, _stagger.inMicroseconds)
          .round(),
    );
    return step * index;
  }

  /// `fast` / `base` 的曲线。
  static const Curve standard = Curves.easeOutCubic;

  /// `slow` 的曲线。
  static const Curve emphasized = Cubic(0.2, 0.7, 0.2, 1);

  static Motion of(BuildContext context) =>
      Motion._(MediaQuery.maybeDisableAnimationsOf(context) ?? false);

  /// 不依赖上下文的完整动效（测试或无 MediaQuery 时）。
  static const Motion full = Motion._(false);
}

/// 按压回弹（手机）：按下缩放到 [scale]，松开回弹，时长 `fast`。
class PressScale extends StatefulWidget {
  const PressScale({
    super.key,
    required this.child,
    this.onTap,
    this.scale = 0.985,
    this.enabled = true,
  });

  final Widget child;
  final VoidCallback? onTap;
  final double scale;
  final bool enabled;

  @override
  State<PressScale> createState() => _PressScaleState();
}

class _PressScaleState extends State<PressScale> {
  bool _down = false;

  void _set(bool v) {
    if (widget.enabled && _down != v) setState(() => _down = v);
  }

  @override
  Widget build(BuildContext context) {
    final m = Motion.of(context);
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: (_) => _set(true),
      onTapUp: (_) => _set(false),
      onTapCancel: () => _set(false),
      onTap: widget.enabled ? widget.onTap : null,
      child: AnimatedScale(
        scale: _down && !m.reduced ? widget.scale : 1,
        duration: m.fast,
        curve: Motion.standard,
        child: widget.child,
      ),
    );
  }
}

/// 悬停上移（桌面）：鼠标悬停时上移 [lift] 像素，时长 `fast`。
/// [builder] 拿到当前是否悬停，用来切换阴影等。
class HoverLift extends StatefulWidget {
  const HoverLift({
    super.key,
    required this.builder,
    this.lift = 2,
    this.enabled = true,
    this.cursor = SystemMouseCursors.click,
  });

  final Widget Function(BuildContext context, bool hovered) builder;
  final double lift;
  final bool enabled;
  final MouseCursor cursor;

  @override
  State<HoverLift> createState() => _HoverLiftState();
}

class _HoverLiftState extends State<HoverLift> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final m = Motion.of(context);
    final up = widget.enabled && _hover && !m.reduced;
    return MouseRegion(
      cursor: widget.cursor,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: TweenAnimationBuilder<double>(
        tween: Tween(end: up ? -widget.lift : 0),
        duration: m.fast,
        curve: Motion.standard,
        builder: (context, dy, child) =>
            Transform.translate(offset: Offset(0, dy), child: child),
        child: widget.builder(context, widget.enabled && _hover),
      ),
    );
  }
}

/// 交叉淡入切换：内容变化时旧内容淡出、新内容淡入并上移 [rise] 像素（桌面详情栏用 8）。
/// 子组件需要带不同的 [Key] 才会触发切换。
class FadeSwitch extends StatelessWidget {
  const FadeSwitch({
    super.key,
    required this.child,
    this.rise = 0,
    this.slow = false,
  });

  final Widget child;
  final double rise;
  final bool slow;

  @override
  Widget build(BuildContext context) {
    final m = Motion.of(context);
    return AnimatedSwitcher(
      duration: slow ? m.slow : m.base,
      switchInCurve: slow ? Motion.emphasized : Motion.standard,
      switchOutCurve: Motion.standard,
      layoutBuilder: (current, previous) => Stack(
        alignment: Alignment.topCenter,
        children: [...previous, ?current],
      ),
      transitionBuilder: (child, animation) {
        final fade = FadeTransition(opacity: animation, child: child);
        if (rise == 0 || m.reduced) return fade;
        return AnimatedBuilder(
          animation: animation,
          builder: (context, child) => Transform.translate(
            offset: Offset(0, rise * (1 - animation.value)),
            child: child,
          ),
          child: fade,
        );
      },
      child: child,
    );
  }
}
