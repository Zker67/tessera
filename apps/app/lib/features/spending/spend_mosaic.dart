import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart' show unknownCurrencyKey;
import '../../l10n/labels.dart';
import '../../theme/category.dart';
import '../../theme/fonts.dart';
import '../../theme/motion.dart';
import '../../theme/patterns.dart';
import '../../theme/tokens.dart';
import '../../util/format.dart';
import 'spending_data.dart';
import 'treemap.dart';

/// 每次启动只播放一次的入场：按币种记录已经播放过的拼图。
class MosaicIntro {
  MosaicIntro._();
  static final Set<String> _played = {};

  /// 第一次调用返回 true 并记下；之后都返回 false。
  static bool consume(String key) => _played.add(key);

  /// 测试用：重置记录。
  static void reset() => _played.clear();
}

/// 入场动画的标记（测试用来确认是否播放）。
const mosaicIntroKey = ValueKey('mosaic-intro');

/// 色块之间的灰缝（`.ui/components.md` 月均拼图：3px）。
const double _grout = 3;

/// 月均拼图：一个币种一块。面积 = 月均金额，颜色 = 分类色 + 同分类花纹。
class SpendMosaic extends StatefulWidget {
  const SpendMosaic({
    super.key,
    required this.currency,
    required this.entries,
    required this.height,
    required this.onOpen,
  });

  final String currency;
  final List<MosaicEntry> entries;
  final double height;
  final void Function(String subscriptionId) onOpen;

  @override
  State<SpendMosaic> createState() => _SpendMosaicState();
}

class _SpendMosaicState extends State<SpendMosaic>
    with SingleTickerProviderStateMixin {
  AnimationController? _intro;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_intro != null) return;
    final m = Motion.of(context);
    if (m.reduced || !MosaicIntro.consume(widget.currency)) return;
    _intro = AnimationController(vsync: this, duration: m.staggerMax + m.slow)
      ..forward();
  }

  @override
  void dispose() {
    _intro?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    final palette = CategoryPalette.of(context);
    final entries = widget.entries;
    return Semantics(
      label: '${currencyName(widget.currency)} 月均拼图，${entries.length} 项',
      child: Container(
        height: widget.height,
        padding: const EdgeInsets.all(_grout / 2),
        decoration: BoxDecoration(
          color: t.grout,
          borderRadius: BorderRadius.circular(8),
        ),
        child: LayoutBuilder(
          builder: (context, box) {
            final rects = squarify([
              for (final e in entries) e.weight,
            ], Offset.zero & box.biggest);
            final total = m.staggerMax + m.slow;
            return Stack(
              children: [
                for (var i = 0; i < entries.length; i++)
                  AnimatedPositioned(
                    key: ValueKey(entries[i].subscriptionId),
                    duration: m.slow,
                    curve: Motion.emphasized,
                    left: rects[i].left,
                    top: rects[i].top,
                    width: rects[i].width,
                    height: rects[i].height,
                    child: Padding(
                      padding: const EdgeInsets.all(_grout / 2),
                      child: _introWrap(
                        i,
                        entries.length,
                        total,
                        m,
                        _Tile(
                          entry: entries[i],
                          style: palette.styleOf(entries[i].category),
                          onTap: () => widget.onOpen(entries[i].subscriptionId),
                        ),
                      ),
                    ),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }

  /// 首次出现：色块从各自中心放大到位，依次错开（`stagger`）。
  Widget _introWrap(int i, int count, Duration total, Motion m, Widget child) {
    final c = _intro;
    if (c == null || total == Duration.zero) return child;
    final start =
        m.staggerDelay(i, count).inMicroseconds / total.inMicroseconds;
    final end =
        (m.staggerDelay(i, count) + m.slow).inMicroseconds /
        total.inMicroseconds;
    final anim = CurvedAnimation(
      parent: c,
      curve: Interval(
        start.clamp(0, 1),
        end.clamp(0, 1),
        curve: Motion.emphasized,
      ),
    );
    return ScaleTransition(
      key: mosaicIntroKey,
      scale: anim,
      child: FadeTransition(opacity: anim, child: child),
    );
  }
}

class _Tile extends StatefulWidget {
  const _Tile({required this.entry, required this.style, required this.onTap});

  final MosaicEntry entry;
  final CategoryStyle style;
  final VoidCallback onTap;

  @override
  State<_Tile> createState() => _TileState();
}

class _TileState extends State<_Tile> {
  bool _hover = false;
  bool _down = false;

  @override
  Widget build(BuildContext context) {
    final m = Motion.of(context);
    final e = widget.entry;
    final s = widget.style;
    final amount = e.currency == unknownCurrencyKey
        ? trimDecimal(e.amount)
        : (formatMoney(e.amount, e.currency) ?? '未知');
    final tip = '${e.title}  $amount/月  ${label('monthly_basis', e.basis)}';

    final tile = LayoutBuilder(
      builder: (context, box) {
        final roomy = box.maxWidth >= 76 && box.maxHeight >= 46;
        final tiny = box.maxWidth < 18 || box.maxHeight < 18;
        return ClipRRect(
          borderRadius: BorderRadius.circular(3),
          child: Stack(
            fit: StackFit.expand,
            children: [
              ColoredBox(color: s.color),
              CustomPaint(
                painter: PatternPainter(
                  pattern: s.pattern,
                  color: s.ink.withValues(alpha: 0.13),
                ),
              ),
              if (e.legacy)
                CustomPaint(
                  painter: HatchPainter(color: s.ink.withValues(alpha: 0.22)),
                ),
              AnimatedContainer(
                duration: m.fast,
                color: _hover
                    ? Colors.white.withValues(alpha: 0.08)
                    : Colors.transparent,
              ),
              if (!tiny)
                Padding(
                  padding: EdgeInsets.all(roomy ? 8 : 2),
                  child: roomy
                      ? Column(
                          mainAxisAlignment: MainAxisAlignment.end,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              e.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: s.ink,
                              ),
                            ),
                            Text(
                              amount,
                              maxLines: 1,
                              overflow: TextOverflow.clip,
                              style: TextStyle(
                                fontFamily: AppFonts.number,
                                fontSize: 15,
                                fontWeight: FontWeight.w600,
                                color: s.ink,
                                fontFeatures: const [
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                            ),
                          ],
                        )
                      : Center(
                          child: Text(
                            e.title.isEmpty
                                ? '?'
                                : e.title.characters.first.toUpperCase(),
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: s.ink,
                            ),
                          ),
                        ),
                ),
            ],
          ),
        );
      },
    );

    return FTooltip(
      hover: true,
      tipBuilder: (_, _) => Text(tip),
      child: Semantics(
        button: true,
        label: tip,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hover = true),
          onExit: (_) => setState(() => _hover = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (_) => setState(() => _down = true),
            onTapUp: (_) => setState(() => _down = false),
            onTapCancel: () => setState(() => _down = false),
            onTap: widget.onTap,
            child: AnimatedScale(
              scale: _down && !m.reduced ? 0.97 : 1,
              duration: m.fast,
              curve: Motion.standard,
              child: tile,
            ),
          ),
        ),
      ),
    );
  }
}

/// 135° 斜纹：按原台账月费用估算的色块。
class HatchPainter extends CustomPainter {
  const HatchPainter({required this.color});

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 4
      ..style = PaintingStyle.stroke;
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    const gap = 11.0;
    for (var x = -size.height; x < size.width + size.height; x += gap) {
      canvas.drawLine(
        Offset(x, 0),
        Offset(x + size.height, size.height),
        paint,
      );
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(HatchPainter oldDelegate) => oldDelegate.color != color;
}

/// 斜纹的小方块（图例用）。
class HatchSeal extends StatelessWidget {
  const HatchSeal({super.key, this.size = 14});

  final double size;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(TesseraTokens.sealRadius),
      child: SizedBox.square(
        dimension: size,
        child: CustomPaint(
          foregroundPainter: HatchPainter(color: t.card.withValues(alpha: 0.6)),
          child: ColoredBox(color: t.ink3.withValues(alpha: 0.85)),
        ),
      ),
    );
  }
}
