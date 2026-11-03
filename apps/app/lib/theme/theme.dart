import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import 'fonts.dart';
import 'tokens.dart';

/// Forui 的颜色从 Tessera token 映射而来，不另起一套。
FColors _colors(TesseraTokens t, Brightness brightness) => FColors(
  brightness: brightness,
  systemOverlayStyle: brightness == Brightness.dark
      ? SystemUiOverlayStyle.light
      : SystemUiOverlayStyle.dark,
  barrier: const Color(0x66000000),
  background: t.bg,
  foreground: t.ink,
  primary: t.ink,
  primaryForeground: t.onInk,
  secondary: t.sunk,
  secondaryForeground: t.ink,
  muted: t.sunk,
  mutedForeground: t.ink2,
  destructive: t.red,
  destructiveForeground: const Color(0xFFFFFFFF),
  error: t.red,
  errorForeground: const Color(0xFFFFFFFF),
  card: t.card,
  border: t.line,
);

/// 手机用 touch 变体，桌面用 desktop 变体（字号和留白不同）。
/// 全部文字样式使用同一个系统字体族，避免中文逐字回退造成字重混杂。
FThemeData foruiTheme({required Brightness brightness, required bool touch}) {
  final tokens = brightness == Brightness.dark
      ? TesseraTokens.dark
      : TesseraTokens.light;
  final colors = _colors(tokens, brightness);
  final typeface = FTypeface.inherit(
    colors: colors,
    touch: touch,
    fontFamily: AppFonts.body,
    fontFamilyFallback: AppFonts.fallback,
  );
  return FThemeData(
    colors: colors,
    typography: FTypography(display: typeface, body: typeface),
    touch: touch,
    debugLabel: 'Tessera ${brightness.name} ${touch ? 'touch' : 'desktop'}',
  );
}

ThemeData materialTheme(FThemeData forui, Brightness brightness) {
  final tokens = brightness == Brightness.dark
      ? TesseraTokens.dark
      : TesseraTokens.light;
  final base = forui.toApproximateMaterialTheme();
  TextTheme family(TextTheme t) =>
      t.apply(fontFamily: AppFonts.body, fontFamilyFallback: AppFonts.fallback);
  return base.copyWith(
    scaffoldBackgroundColor: tokens.bg,
    textTheme: family(base.textTheme),
    primaryTextTheme: family(base.primaryTextTheme),
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        // 手机二级页使用平台默认的推入动画；桌面同样保持系统默认
        TargetPlatform.android: PredictiveBackPageTransitionsBuilder(),
        TargetPlatform.windows: FadeForwardsPageTransitionsBuilder(),
      },
    ),
    extensions: [tokens],
  );
}

bool isTouchPlatform(TargetPlatform platform) =>
    platform == TargetPlatform.android ||
    platform == TargetPlatform.iOS ||
    platform == TargetPlatform.fuchsia;

/// 主题选择的本地存储。抽象出来便于测试替换。
abstract class ThemeModeStore {
  Future<ThemeMode?> load();
  Future<void> save(ThemeMode mode);
}

class SecureThemeModeStore implements ThemeModeStore {
  SecureThemeModeStore([FlutterSecureStorage? storage])
    : _s = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _s;
  static const _key = 'tessera.theme_mode';

  @override
  Future<ThemeMode?> load() async {
    try {
      final v = await _s.read(key: _key);
      return ThemeMode.values.where((m) => m.name == v).firstOrNull;
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> save(ThemeMode mode) async {
    try {
      await _s.write(key: _key, value: mode.name);
    } catch (_) {
      // 保存失败只影响下次启动，不打断当前操作
    }
  }
}

class MemoryThemeModeStore implements ThemeModeStore {
  ThemeMode? value;

  @override
  Future<ThemeMode?> load() async => value;

  @override
  Future<void> save(ThemeMode mode) async => value = mode;
}

final themeModeStoreProvider = Provider<ThemeModeStore>(
  (ref) => SecureThemeModeStore(),
);

/// 亮暗模式：默认跟随系统；用户的选择保存在本机，重启后保留。
class ThemeModeNotifier extends Notifier<ThemeMode> {
  @override
  ThemeMode build() {
    ref.read(themeModeStoreProvider).load().then((saved) {
      if (saved != null && saved != state) state = saved;
    });
    return ThemeMode.system;
  }

  void set(ThemeMode mode) {
    state = mode;
    ref.read(themeModeStoreProvider).save(mode);
  }
}

final themeModeProvider = NotifierProvider<ThemeModeNotifier, ThemeMode>(
  ThemeModeNotifier.new,
);
