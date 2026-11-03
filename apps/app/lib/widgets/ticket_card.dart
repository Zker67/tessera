import 'dart:math' as math;

import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/category.dart';
import '../theme/motion.dart';
import '../theme/tokens.dart';
import 'ticket_data.dart';

/// 票根卡片：左侧票面 + 右侧票根，交界处上下半圆缺口和打孔虚线，
/// 票根平铺分类防伪纹。规则见 `.ui/components.md`「票根」。
class TicketCard extends StatefulWidget {
  const TicketCard({
    super.key,
    required this.data,
    this.selected = false,
    this.onTap,
    this.compact = false,
    this.heroTag,
  });

  final TicketData data;

  /// 给定时包一层 [Hero]，用于手机端"票根飞到详情头部"（`.ui/components.md` 动效）。
  /// 减少动态效果时不包 Hero。
  final Object? heroTag;
  final bool selected;
  final VoidCallback? onTap;

  /// 桌面三栏里的紧凑版（内边距和数字更小）。
  final bool compact;

  @override
  State<TicketCard> createState() => _TicketCardState();
}

class _TicketCardState extends State<TicketCard> {
  bool _hover = false;
  bool _pressed = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final cat = CategoryPalette.of(context).styleOf(widget.data.category);
    final touch = isTouch(context);
    final m = Motion.of(context);
    final d = widget.data;
    final stubWidth = TesseraTokens.stubWidth;
    final selected = widget.selected || _focused;
    final raised = widget.selected || (_hover && !touch);
    final lift = !touch && _hover && !widget.selected && !m.reduced;

    final content = Stack(
      children: [
        // 票根高度跟随票面内容，列表里没有固定高度，所以用 IntrinsicHeight
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                child: _Main(data: d, compact: widget.compact),
              ),
              SizedBox(
                width: stubWidth,
                child: _Stub(data: d, compact: widget.compact),
              ),
            ],
          ),
        ),
        if (d.stamp != null)
          Positioned(
            top: 9,
            right: stubWidth + 12,
            child: _Stamp(stamp: d.stamp!),
          ),
      ],
    );

    // 选中描边与抬高阴影按 `fast` 淡入；悬停上移 2px；按压缩放到 0.985
    final card = TweenAnimationBuilder<double>(
      tween: Tween(end: selected ? 1 : 0),
      duration: m.fast,
      curve: Motion.standard,
      builder: (context, sel, child) => TweenAnimationBuilder<double>(
        tween: Tween(end: raised ? 1 : 0),
        duration: m.fast,
        curve: Motion.standard,
        builder: (context, up, child) => CustomPaint(
          painter: TicketPainter(
            tokens: t,
            category: cat,
            tone: d.tone,
            selected: selected,
            raised: raised,
            selection: sel,
            elevation: up,
            stubWidth: stubWidth,
            radius: TesseraTokens.radius,
            notch: TesseraTokens.notch,
          ),
          child: child,
        ),
        child: child,
      ),
      child: content,
    );
    final visual = widget.heroTag == null || m.reduced
        ? card
        : Hero(
            tag: widget.heroTag!,
            child: Material(type: MaterialType.transparency, child: card),
          );

    return Semantics(
      button: widget.onTap != null,
      selected: widget.selected,
      label: _semanticLabel(d),
      child: FocusableActionDetector(
        enabled: widget.onTap != null,
        mouseCursor: widget.onTap != null
            ? SystemMouseCursors.click
            : MouseCursor.defer,
        onShowHoverHighlight: (v) => setState(() => _hover = v),
        onShowFocusHighlight: (v) => setState(() => _focused = v),
        actions: {
          ActivateIntent: CallbackAction<ActivateIntent>(
            onInvoke: (_) {
              widget.onTap?.call();
              return null;
            },
          ),
        },
        child: GestureDetector(
          onTap: widget.onTap,
          onTapDown: touch ? (_) => setState(() => _pressed = true) : null,
          onTapUp: touch ? (_) => setState(() => _pressed = false) : null,
          onTapCancel: touch ? () => setState(() => _pressed = false) : null,
          child: TweenAnimationBuilder<double>(
            tween: Tween(end: lift ? -2 : 0),
            duration: m.fast,
            curve: Motion.standard,
            builder: (context, dy, child) =>
                Transform.translate(offset: Offset(0, dy), child: child),
            child: AnimatedScale(
              duration: m.fast,
              curve: Motion.standard,
              scale: touch && _pressed && !m.reduced ? 0.985 : 1,
              child: visual,
            ),
          ),
        ),
      ),
    );
  }

  String _semanticLabel(TicketData d) {
    final when = d.daysLeft == null
        ? '日期未知'
        : '${d.daysLeft} 天后${d.eventShort ?? ''}';
    return '${d.title} ${d.plan ?? ''} $when';
  }
}

/// 当前是否使用触屏布局（Forui touch 变体）。
bool isTouch(BuildContext context) {
  final p = Theme.of(context).platform;
  return p == TargetPlatform.android ||
      p == TargetPlatform.iOS ||
      p == TargetPlatform.fuchsia;
}

class _Main extends StatelessWidget {
  const _Main({required this.data, required this.compact});

  final TicketData data;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final muted = data.tone == TicketTone.muted;
    final chips = <Widget>[
      if (data.eventShort != null && data.eventDate != null)
        _Chip(
          icon: FLucideIcons.calendar,
          text: data.eventShort!,
          number: data.eventDate,
        ),
      if (data.price != null)
        _Chip(icon: FLucideIcons.banknote, number: data.price),
      if (data.isPass) const _Chip(icon: FLucideIcons.layers, text: 'Pass'),
    ];
    return Padding(
      padding: compact
          ? const EdgeInsets.fromLTRB(14, 11, 10, 11)
          : const EdgeInsets.fromLTRB(16, 14, 12, 14),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 34,
                height: 34,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: t.sunk,
                  borderRadius: BorderRadius.circular(9),
                ),
                child: Text(
                  data.title.isEmpty
                      ? '?'
                      : data.title.characters.first.toUpperCase(),
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 15,
                    color: muted ? t.ink3 : t.ink,
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      data.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                        color: muted ? t.ink3 : t.ink,
                      ),
                    ),
                    if (data.plan != null && data.plan!.isNotEmpty)
                      Text(
                        data.plan!,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12.5, color: t.ink2),
                      ),
                  ],
                ),
              ),
            ],
          ),
          if (chips.isNotEmpty) ...[
            SizedBox(height: compact ? 6 : 8),
            Wrap(spacing: 6, runSpacing: 6, children: chips),
          ],
        ],
      ),
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({required this.icon, this.text, this.number});

  final IconData icon;
  final String? text;

  /// 用数字字体显示的部分（日期、金额）。
  final String? number;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: t.sunk,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: t.ink2),
          const SizedBox(width: 4),
          if (text != null)
            Flexible(
              child: Text(
                text!,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 12.5, color: t.ink2),
              ),
            ),
          if (text != null && number != null) const SizedBox(width: 4),
          if (number != null)
            Text(
              number!,
              maxLines: 1,
              style: TextStyle(
                fontFamily: TesseraTokens.numberFont,
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: t.ink,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
        ],
      ),
    );
  }
}

class _Stub extends StatelessWidget {
  const _Stub({required this.data, required this.compact});

  final TicketData data;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final color = switch (data.tone) {
      TicketTone.urgent => t.red,
      TicketTone.trial => t.yellowInk,
      TicketTone.muted => t.ink3,
      TicketTone.normal => t.ink,
    };
    final sub = data.tone == TicketTone.urgent
        ? t.red
        : data.tone == TicketTone.trial
        ? t.yellowInk.withValues(alpha: 0.8)
        : t.ink2;
    final big = compact ? 34.0 : 40.0;

    String days;
    String? unit;
    String caption;
    if (data.expired) {
      days = '—';
      caption = data.endDate == null ? '已结束' : '已结束 ${data.endDate}';
    } else if (data.daysLeft == null) {
      days = '?';
      caption = '日期未知';
    } else if (data.daysLeft! < 0) {
      // 事件已经过去（如提醒还没处理）：写"已过 N 天"，不出现负数
      days = '${-data.daysLeft!}';
      unit = '天前';
      caption = '${data.eventShort ?? '事件'}已过';
    } else {
      days = data.daysLeft == 0 ? '今' : '${data.daysLeft}';
      unit = '天';
      caption = data.eventShort ?? '';
    }

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            days,
            style: TextStyle(
              fontFamily: TesseraTokens.numberFont,
              fontSize: big,
              height: 1,
              fontWeight: FontWeight.w700,
              color: color,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
          if (unit != null)
            Text(
              unit,
              style: TextStyle(fontSize: 12, color: color, height: 1.4),
            ),
          Text(
            caption,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 12, color: sub),
          ),
        ],
      ),
    );
  }
}

class _Stamp extends StatelessWidget {
  const _Stamp({required this.stamp});

  final TicketStamp stamp;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final color = stamp == TicketStamp.review ? t.red : t.ink3;
    final text = stamp == TicketStamp.review ? '需核对' : '已到期';
    return IgnorePointer(
      child: Opacity(
        opacity: 0.82,
        child: Transform.rotate(
          angle: -9 * math.pi / 180,
          // 双线边框：外框 1px，间隔 2px，内框 2px
          child: Container(
            padding: const EdgeInsets.all(2),
            decoration: BoxDecoration(
              border: Border.all(color: color),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 1),
              decoration: BoxDecoration(
                border: Border.all(color: color, width: 2),
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(
                text,
                style: TextStyle(
                  color: color,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 2.2,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// 画票的轮廓、阴影、底色、防伪纹、打孔线和选中描边。阴影与描边都沿同一条 Path。
class TicketPainter extends CustomPainter {
  TicketPainter({
    required this.tokens,
    required this.category,
    required this.tone,
    required this.selected,
    required this.raised,
    double? selection,
    double? elevation,
    required this.stubWidth,
    required this.radius,
    required this.notch,
  }) : selection = selection ?? (selected ? 1 : 0),
       elevation = elevation ?? (raised ? 1 : 0);

  final TesseraTokens tokens;
  final CategoryStyle category;
  final TicketTone tone;
  final bool selected;
  final bool raised;

  /// 选中过渡进度 0–1（描边、底色、防伪纹浓度随之变化）。
  final double selection;

  /// 抬高过渡进度 0–1（阴影在 drop 与 dropHi 之间插值）。
  final double elevation;
  final double stubWidth;
  final double radius;
  final double notch;

  /// 票的外轮廓：圆角矩形减去交界处上下两个半圆缺口。
  static Path outline(
    Size size, {
    required double stubWidth,
    required double radius,
    required double notch,
  }) {
    final rect = Offset.zero & size;
    final body = Path()
      ..addRRect(RRect.fromRectAndRadius(rect, Radius.circular(radius)));
    final x = size.width - stubWidth;
    final holes = Path()
      ..addOval(Rect.fromCircle(center: Offset(x, 0), radius: notch))
      ..addOval(Rect.fromCircle(center: Offset(x, size.height), radius: notch));
    return Path.combine(PathOperation.difference, body, holes);
  }

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final path = outline(
      size,
      stubWidth: stubWidth,
      radius: radius,
      notch: notch,
    );
    final split = size.width - stubWidth;

    // 阴影
    final shadows =
        BoxShadow.lerpList(tokens.drop, tokens.dropHi, elevation) ??
        tokens.drop;
    for (final s in shadows) {
      final p = Paint()..color = s.color;
      if (s.blurRadius > 0) {
        p.maskFilter = MaskFilter.blur(BlurStyle.normal, s.blurSigma);
      }
      canvas.drawPath(path.shift(s.offset), p);
    }

    // 选中：沿轮廓描边（画在底色之前，3px 描边的外侧一半露出来 = 1.5px）
    if (selection > 0) {
      canvas.drawPath(
        path,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 3
          ..color = tokens.ink.withValues(alpha: 0.78 * selection),
      );
    }

    canvas.save();
    canvas.clipPath(path);
    final mainColor = Color.lerp(tokens.card, tokens.sel, selection)!;
    final stubColor = tone == TicketTone.trial ? tokens.yellow : mainColor;
    canvas.drawRect(
      Rect.fromLTRB(0, 0, split, size.height),
      Paint()..color = mainColor,
    );
    final stubRect = Rect.fromLTRB(split, 0, size.width, size.height);
    canvas.drawRect(stubRect, Paint()..color = stubColor);

    // 防伪纹：从打孔线向外缘由淡到浓
    final (patternColor, opacity) = switch (tone) {
      TicketTone.trial => (tokens.yellowInk, 0.16),
      TicketTone.muted => (tokens.ink3, 0.18),
      _ => (category.color, 0.42 + 0.13 * selection),
    };
    canvas.saveLayer(stubRect, Paint());
    category.pattern.paintTiled(
      canvas,
      stubRect,
      patternColor.withValues(alpha: opacity),
    );
    canvas.drawRect(
      stubRect,
      Paint()
        ..blendMode = BlendMode.dstIn
        ..shader = const LinearGradient(
          begin: Alignment(-1, -0.18),
          end: Alignment(1, 0.18),
          colors: [Color(0x00000000), Color(0xFF000000)],
          stops: [0.08, 0.92],
        ).createShader(stubRect),
    );
    canvas.restore();

    // 打孔虚线
    final dash = Paint()
      ..color = tone == TicketTone.trial
          ? tokens.yellowInk.withValues(alpha: 0.25)
          : tokens.line
      ..strokeWidth = 2;
    for (var y = notch + 2; y < size.height - notch - 2; y += 10) {
      canvas.drawLine(
        Offset(split, y),
        Offset(split, math.min(y + 6, size.height - notch - 2)),
        dash,
      );
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(TicketPainter old) =>
      old.tokens != tokens ||
      old.category != category ||
      old.tone != tone ||
      old.selection != selection ||
      old.elevation != elevation ||
      old.stubWidth != stubWidth;
}
