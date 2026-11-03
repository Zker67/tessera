import 'package:material_ui/material_ui.dart';

import 'patterns.dart';

/// 一个分类的视觉：分类色、色块上的文字色、防伪纹。值来自 `.ui/tokens.md`。
@immutable
class CategoryStyle {
  const CategoryStyle({
    required this.color,
    required this.ink,
    required this.pattern,
  });

  final Color color;
  final Color ink;
  final GuillochePattern pattern;
}

/// 分类名 → 视觉。未登记的分类（包括未分类）一律按"其他"。
class CategoryPalette {
  const CategoryPalette._(this._map, this.other);

  final Map<String, CategoryStyle> _map;
  final CategoryStyle other;

  CategoryStyle styleOf(String? category) => _map[category] ?? other;

  static const light = CategoryPalette._(
    {
      'AI 工具': CategoryStyle(
        color: Color(0xFF2B4170),
        ink: Color(0xFFFFFFFF),
        pattern: GuillochePattern.waves,
      ),
      '开发': CategoryStyle(
        color: Color(0xFF9A6A3A),
        ink: Color(0xFFFFFFFF),
        pattern: GuillochePattern.grid,
      ),
      '设计': CategoryStyle(
        color: Color(0xFF7A3E6E),
        ink: Color(0xFFFFFFFF),
        pattern: GuillochePattern.dots,
      ),
      '存储': CategoryStyle(
        color: Color(0xFF4A6FA5),
        ink: Color(0xFFFFFFFF),
        pattern: GuillochePattern.ledger,
      ),
      '影音': CategoryStyle(
        color: Color(0xFFF2C84B),
        ink: Color(0xFF18243D),
        pattern: GuillochePattern.rings,
      ),
      '网络': CategoryStyle(
        color: Color(0xFF7F9C7A),
        ink: Color(0xFF18243D),
        pattern: GuillochePattern.crosshatch,
      ),
      '效率': CategoryStyle(
        color: Color(0xFF5B6270),
        ink: Color(0xFFFFFFFF),
        pattern: GuillochePattern.chevron,
      ),
    },
    CategoryStyle(
      color: Color(0xFF8A94A6),
      ink: Color(0xFF18243D),
      pattern: GuillochePattern.sparse,
    ),
  );

  static const dark = CategoryPalette._(
    {
      'AI 工具': CategoryStyle(
        color: Color(0xFF6C88C6),
        ink: Color(0xFF121826),
        pattern: GuillochePattern.waves,
      ),
      '开发': CategoryStyle(
        color: Color(0xFFC99A66),
        ink: Color(0xFF121826),
        pattern: GuillochePattern.grid,
      ),
      '设计': CategoryStyle(
        color: Color(0xFFB06AA0),
        ink: Color(0xFF121826),
        pattern: GuillochePattern.dots,
      ),
      '存储': CategoryStyle(
        color: Color(0xFF7D9FD6),
        ink: Color(0xFF121826),
        pattern: GuillochePattern.ledger,
      ),
      '影音': CategoryStyle(
        color: Color(0xFFF5D36B),
        ink: Color(0xFF121826),
        pattern: GuillochePattern.rings,
      ),
      '网络': CategoryStyle(
        color: Color(0xFFA3BE9E),
        ink: Color(0xFF121826),
        pattern: GuillochePattern.crosshatch,
      ),
      '效率': CategoryStyle(
        color: Color(0xFF8C94A3),
        ink: Color(0xFF121826),
        pattern: GuillochePattern.chevron,
      ),
    },
    CategoryStyle(
      color: Color(0xFF9AA3B4),
      ink: Color(0xFF121826),
      pattern: GuillochePattern.sparse,
    ),
  );

  static CategoryPalette of(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? dark : light;
}
