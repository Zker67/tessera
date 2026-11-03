import 'package:material_ui/material_ui.dart';

/// 分类防伪纹。每种花纹是一个可平铺的单元，几何来自 `.ui/tokens.md`
/// （与原型 CSS 的 `--p-*` 一致）。
enum GuillochePattern {
  /// AI 工具：交织波纹
  waves(Size(28, 14)),

  /// 开发：坐标网格
  grid(Size(7, 7)),

  /// 设计：错位圆点
  dots(Size(8, 8)),

  /// 存储：账本横线
  ledger(Size(4, 4)),

  /// 影音：唱片纹圈
  rings(Size(14, 14)),

  /// 网络：斜交叉网
  crosshatch(Size(8, 8)),

  /// 效率：人字纹
  chevron(Size(12, 8)),

  /// 其他：稀疏点
  sparse(Size(10, 10));

  const GuillochePattern(this.cell);
  final Size cell;

  void _paintCell(Canvas canvas, Paint stroke, Paint fill) {
    switch (this) {
      case GuillochePattern.waves:
        canvas.drawPath(
          Path()
            ..moveTo(0, 7)
            ..cubicTo(7, 0, 7, 0, 14, 7)
            ..cubicTo(21, 14, 21, 14, 28, 7),
          stroke,
        );
        canvas.drawPath(
          Path()
            ..moveTo(0, 7)
            ..cubicTo(7, 14, 7, 14, 14, 7)
            ..cubicTo(21, 0, 21, 0, 28, 7),
          stroke,
        );
      case GuillochePattern.grid:
        canvas.drawPath(
          Path()
            ..moveTo(7, 0)
            ..lineTo(7, 7)
            ..lineTo(0, 7),
          stroke,
        );
      case GuillochePattern.dots:
        canvas.drawCircle(const Offset(2, 2), 1.2, fill);
        canvas.drawCircle(const Offset(6, 6), 1.2, fill);
      case GuillochePattern.ledger:
        canvas.drawLine(const Offset(0, 0.5), const Offset(4, 0.5), stroke);
      case GuillochePattern.rings:
        final thin = Paint()
          ..color = stroke.color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 0.9;
        canvas.drawCircle(const Offset(7, 7), 2.4, thin);
        canvas.drawCircle(const Offset(7, 7), 5.4, thin);
      case GuillochePattern.crosshatch:
        final thin = Paint()
          ..color = stroke.color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 0.8;
        canvas.drawLine(Offset.zero, const Offset(8, 8), thin);
        canvas.drawLine(const Offset(8, 0), const Offset(0, 8), thin);
      case GuillochePattern.chevron:
        canvas.drawPath(
          Path()
            ..moveTo(0, 6)
            ..lineTo(6, 2)
            ..lineTo(12, 6),
          stroke,
        );
      case GuillochePattern.sparse:
        canvas.drawCircle(const Offset(5, 5), 1, fill);
    }
  }

  /// 在 [rect] 内平铺花纹。调用方负责裁剪。
  void paintTiled(Canvas canvas, Rect rect, Color color) {
    final stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1
      ..isAntiAlias = true;
    final fill = Paint()
      ..color = color
      ..style = PaintingStyle.fill
      ..isAntiAlias = true;
    final w = cell.width;
    final h = cell.height;
    // 花纹以画布原点对齐，这样相邻区域的纹路连续
    final startX = (rect.left / w).floorToDouble() * w;
    final startY = (rect.top / h).floorToDouble() * h;
    for (var y = startY; y < rect.bottom; y += h) {
      for (var x = startX; x < rect.right; x += w) {
        canvas.save();
        canvas.translate(x, y);
        _paintCell(canvas, stroke, fill);
        canvas.restore();
      }
    }
  }
}

/// 把一种花纹平铺满整个区域，用于小方章、拼图色块等。
class PatternPainter extends CustomPainter {
  const PatternPainter({required this.pattern, required this.color});

  final GuillochePattern pattern;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    canvas.save();
    canvas.clipRect(rect);
    pattern.paintTiled(canvas, rect, color);
    canvas.restore();
  }

  @override
  bool shouldRepaint(PatternPainter oldDelegate) =>
      oldDelegate.pattern != pattern || oldDelegate.color != color;
}
