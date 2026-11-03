import 'package:material_ui/material_ui.dart';

/// Tessera 的设计 token，数值来自 `.ui/tokens.md`，亮暗各一份。
/// 组件只从这里取颜色和尺寸，不硬编码。
@immutable
class TesseraTokens extends ThemeExtension<TesseraTokens> {
  const TesseraTokens({
    required this.page,
    required this.bg,
    required this.card,
    required this.sunk,
    required this.sel,
    required this.ink,
    required this.ink2,
    required this.ink3,
    required this.line,
    required this.onInk,
    required this.green,
    required this.red,
    required this.yellow,
    required this.yellowInk,
    required this.grout,
    required this.drop,
    required this.dropHi,
  });

  final Color page;
  final Color bg;
  final Color card;
  final Color sunk;
  final Color sel;
  final Color ink;
  final Color ink2;
  final Color ink3;
  final Color line;
  final Color onInk;
  final Color green;
  final Color red;
  final Color yellow;
  final Color yellowInk;

  /// 月均拼图色块之间的灰缝。
  final Color grout;

  /// 票的常态阴影与抬高阴影，沿票的真实轮廓绘制。
  final List<BoxShadow> drop;
  final List<BoxShadow> dropHi;

  // 形状与尺寸（两套主题相同）
  static const double radius = 14;
  static const double heroRadius = 18;
  static const double notch = 8;
  static const double heroNotch = 10;
  static const double stubWidth = 84;
  static const double heroStubWidth = 104;
  static const double sealRadius = 4;
  static const double controlRadius = 8;

  /// 数字字体（随 App 打包）。中文与正文使用系统字体。
  static const String numberFont = 'BarlowCondensed';

  static const light = TesseraTokens(
    page: Color(0xFFDCE2EA),
    bg: Color(0xFFE9EDF2),
    card: Color(0xFFFFFFFF),
    sunk: Color(0xFFF2F5F8),
    sel: Color(0xFFEEF2F8),
    ink: Color(0xFF18243D),
    ink2: Color(0xFF56637B),
    ink3: Color(0xFF8994A7),
    line: Color(0xFFD4DBE5),
    onInk: Color(0xFFFFFFFF),
    green: Color(0xFF1E9E6A),
    red: Color(0xFFD2353F),
    yellow: Color(0xFFF2C84B),
    yellowInk: Color(0xFF18243D),
    grout: Color(0xFFCDD5DF),
    drop: [
      BoxShadow(color: Color(0x0F18243D), offset: Offset(0, 1)),
      BoxShadow(color: Color(0x1218243D), offset: Offset(0, 4), blurRadius: 10),
    ],
    dropHi: [
      BoxShadow(color: Color(0x1418243D), offset: Offset(0, 1)),
      BoxShadow(
        color: Color(0x2418243D),
        offset: Offset(0, 10),
        blurRadius: 18,
      ),
    ],
  );

  static const dark = TesseraTokens(
    page: Color(0xFF0D121C),
    bg: Color(0xFF121826),
    card: Color(0xFF1B2335),
    sunk: Color(0xFF161D2D),
    sel: Color(0xFF232D44),
    ink: Color(0xFFE6EBF3),
    ink2: Color(0xFFA5B0C3),
    ink3: Color(0xFF6E7A91),
    line: Color(0xFF2C3753),
    onInk: Color(0xFF121826),
    green: Color(0xFF3CC48C),
    red: Color(0xFFF0646D),
    yellow: Color(0xFFF5D36B),
    yellowInk: Color(0xFF18243D),
    grout: Color(0xFF0B0F17),
    drop: [
      BoxShadow(color: Color(0x59000000), offset: Offset(0, 1)),
      BoxShadow(color: Color(0x40000000), offset: Offset(0, 4), blurRadius: 10),
    ],
    dropHi: [
      BoxShadow(color: Color(0x66000000), offset: Offset(0, 1)),
      BoxShadow(
        color: Color(0x66000000),
        offset: Offset(0, 10),
        blurRadius: 18,
      ),
    ],
  );

  static TesseraTokens of(BuildContext context) =>
      Theme.of(context).extension<TesseraTokens>() ?? light;

  @override
  TesseraTokens copyWith() => this;

  @override
  TesseraTokens lerp(TesseraTokens? other, double t) {
    if (other == null) return this;
    Color c(Color a, Color b) => Color.lerp(a, b, t)!;
    return TesseraTokens(
      page: c(page, other.page),
      bg: c(bg, other.bg),
      card: c(card, other.card),
      sunk: c(sunk, other.sunk),
      sel: c(sel, other.sel),
      ink: c(ink, other.ink),
      ink2: c(ink2, other.ink2),
      ink3: c(ink3, other.ink3),
      line: c(line, other.line),
      onInk: c(onInk, other.onInk),
      green: c(green, other.green),
      red: c(red, other.red),
      yellow: c(yellow, other.yellow),
      yellowInk: c(yellowInk, other.yellowInk),
      grout: c(grout, other.grout),
      drop: t < 0.5 ? drop : other.drop,
      dropHi: t < 0.5 ? dropHi : other.dropHi,
    );
  }
}
