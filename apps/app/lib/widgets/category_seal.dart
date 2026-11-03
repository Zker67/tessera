import 'package:material_ui/material_ui.dart';

import '../theme/category.dart';
import '../theme/patterns.dart';
import '../theme/tokens.dart';

/// 小方章：分类色方块叠同分类花纹。悬停 / 长按显示分类名。不用竖条色带表达分类。
class CategorySeal extends StatelessWidget {
  const CategorySeal({super.key, required this.category, this.size = 14});

  final String? category;
  final double size;

  @override
  Widget build(BuildContext context) {
    final style = CategoryPalette.of(context).styleOf(category);
    return Tooltip(
      message: category ?? '未分类',
      child: ClipRRect(
        borderRadius: BorderRadius.circular(TesseraTokens.sealRadius),
        child: SizedBox.square(
          dimension: size,
          child: CustomPaint(painter: _SealPainter(style)),
        ),
      ),
    );
  }
}

class _SealPainter extends CustomPainter {
  _SealPainter(this.style);

  final CategoryStyle style;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = style.color);
    PatternPainter(
      pattern: style.pattern,
      color: style.ink.withValues(alpha: 0.38),
    ).paint(canvas, size);
  }

  @override
  bool shouldRepaint(_SealPainter old) => old.style != style;
}
