import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import 'router.dart';
import 'theme/theme.dart';

class TesseraApp extends ConsumerWidget {
  const TesseraApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(routerProvider);
    final mode = ref.watch(themeModeProvider);
    final touch = isTouchPlatform(defaultTargetPlatform);
    final light = foruiTheme(brightness: Brightness.light, touch: touch);
    final dark = foruiTheme(brightness: Brightness.dark, touch: touch);

    return MaterialApp.router(
      title: 'Tessera',
      debugShowCheckedModeBanner: false,
      routerConfig: router,
      locale: const Locale('zh'),
      supportedLocales: FLocalizations.supportedLocales,
      localizationsDelegates: const [...FLocalizations.localizationsDelegates],
      themeMode: mode,
      theme: materialTheme(light, Brightness.light),
      darkTheme: materialTheme(dark, Brightness.dark),
      builder: (context, child) => FTheme(
        data: Theme.of(context).brightness == Brightness.dark ? dark : light,
        // 外壳是 Forui，不提供 Material 祖先；根部垫一层透明 Material，
        // 防止任何 InkWell 报 "No Material widget found"。
        child: Material(
          type: MaterialType.transparency,
          child: FToaster(child: FTooltipGroup(child: child!)),
        ),
      ),
    );
  }
}
