import 'package:flutter/foundation.dart';

/// 正文与中文字体：不打包中文字体，使用系统字体（`.ui/tokens.md`「字体」）。
///
/// 必须给全部文字样式指定**同一个**字体族：Forui 默认字体是只含拉丁字形的 Inter，
/// 中文会逐字回退到系统字体，导致同一行里字重忽粗忽细。
class AppFonts {
  const AppFonts._();

  /// 当前平台的正文字体族。
  static String get body => switch (defaultTargetPlatform) {
    TargetPlatform.windows => 'Microsoft YaHei UI',
    TargetPlatform.android => 'Roboto',
    _ => 'Roboto',
  };

  /// 正文字体缺字时的回退顺序。
  static List<String> get fallback => switch (defaultTargetPlatform) {
    TargetPlatform.windows => const ['Microsoft YaHei', 'Segoe UI'],
    TargetPlatform.android => const ['Noto Sans CJK SC', 'sans-serif'],
    _ => const ['Noto Sans CJK SC', 'sans-serif'],
  };

  /// 数字字体：日期、天数、金额、余额（随 App 打包）。
  static const String number = 'BarlowCondensed';
}
