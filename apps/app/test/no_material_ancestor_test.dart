import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';
import 'package:tessera_app/features/subscriptions/detail/detail_parts.dart';
import 'package:tessera_app/theme/theme.dart';

/// 回归：App 外壳是 Forui，没有 Scaffold / Material 祖先。
/// 详情页的分段栏和页签栏曾因直接使用 InkWell 在桌面上渲染成
/// "No Material widget found" 红块；这里在完全没有 Material 祖先的环境里渲染它们。
Widget bare(Widget child) {
  final forui = foruiTheme(brightness: Brightness.dark, touch: false);
  return Directionality(
    textDirection: TextDirection.ltr,
    child: MediaQuery(
      data: const MediaQueryData(size: Size(900, 600)),
      child: Theme(
        data: materialTheme(forui, Brightness.dark),
        child: FTheme(
          data: forui,
          child: Center(child: SizedBox(width: 600, child: child)),
        ),
      ),
    ),
  );
}

const _items = [
  (FLucideIcons.info, '概况'),
  (FLucideIcons.coins, '权益与余额'),
  (FLucideIcons.receipt, '付款'),
  (FLucideIcons.ellipsis, '更多'),
];

void main() {
  testWidgets('分段栏在没有 Material 祖先时正常渲染并可点击', (tester) async {
    var picked = -1;
    await tester.pumpWidget(
      bare(SegmentBar(items: _items, index: 0, onChanged: (i) => picked = i)),
    );
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('付款'));
    expect(picked, 2);
  });

  testWidgets('页签栏在没有 Material 祖先时正常渲染并可点击', (tester) async {
    var picked = -1;
    await tester.pumpWidget(
      bare(TabStrip(items: _items, index: 0, onChanged: (i) => picked = i)),
    );
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('更多'));
    expect(picked, 3);
  });
}
