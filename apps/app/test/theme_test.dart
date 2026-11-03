import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:tessera_app/theme/category.dart';
import 'package:tessera_app/theme/patterns.dart';
import 'package:tessera_app/theme/tokens.dart';

void main() {
  group('TesseraTokens 与 .ui/tokens.md 一致', () {
    test('亮色', () {
      const t = TesseraTokens.light;
      expect(t.bg, const Color(0xFFE9EDF2));
      expect(t.card, const Color(0xFFFFFFFF));
      expect(t.ink, const Color(0xFF18243D));
      expect(t.line, const Color(0xFFD4DBE5));
      expect(t.green, const Color(0xFF1E9E6A));
      expect(t.red, const Color(0xFFD2353F));
      expect(t.yellow, const Color(0xFFF2C84B));
      expect(t.sel, const Color(0xFFEEF2F8));
    });

    test('暗色', () {
      const t = TesseraTokens.dark;
      expect(t.bg, const Color(0xFF121826));
      expect(t.card, const Color(0xFF1B2335));
      expect(t.ink, const Color(0xFFE6EBF3));
      expect(t.line, const Color(0xFF2C3753));
      expect(t.green, const Color(0xFF3CC48C));
      expect(t.red, const Color(0xFFF0646D));
      expect(t.yellowInk, const Color(0xFF18243D));
    });
  });

  group('分类映射', () {
    test('开发类为铜褐色和坐标网格，不与"可用"的检票绿相同', () {
      final dev = CategoryPalette.light.styleOf('开发');
      expect(dev.color, const Color(0xFF9A6A3A));
      expect(dev.pattern, GuillochePattern.grid);
      expect(dev.color, isNot(TesseraTokens.light.green));
      expect(CategoryPalette.dark.styleOf('开发').color, const Color(0xFFC99A66));
    });

    test('每个已知分类花纹都不同', () {
      const names = ['AI 工具', '开发', '设计', '存储', '影音', '网络', '效率'];
      final patterns = names
          .map((n) => CategoryPalette.light.styleOf(n).pattern)
          .toSet();
      expect(patterns.length, names.length);
      expect(patterns, isNot(contains(GuillochePattern.sparse)));
    });

    test('未知分类和未分类都按"其他"', () {
      final other = CategoryPalette.light.other;
      expect(CategoryPalette.light.styleOf('不存在的分类'), same(other));
      expect(CategoryPalette.light.styleOf(null), same(other));
      expect(other.pattern, GuillochePattern.sparse);
    });

    test('印章红不作为分类色', () {
      const names = ['AI 工具', '开发', '设计', '存储', '影音', '网络', '效率', null];
      for (final n in names) {
        expect(
          CategoryPalette.light.styleOf(n).color,
          isNot(TesseraTokens.light.red),
        );
      }
    });
  });
}
