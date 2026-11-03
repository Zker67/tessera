import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:tessera_app/widgets/category_seal.dart';
import 'package:tessera_app/widgets/ticket_card.dart';
import 'package:tessera_app/widgets/ticket_data.dart';

import 'helpers.dart';

const _base = TicketData(
  id: 'sub_1',
  title: 'Lumen AI',
  plan: 'Pro',
  category: 'AI 工具',
  tone: TicketTone.normal,
  daysLeft: 13,
  eventShort: '到期',
  eventDate: '11-15',
  price: 'US\$20.00',
);

TicketData _with({
  TicketTone tone = TicketTone.normal,
  TicketStamp? stamp,
  int? daysLeft = 13,
  String? category = 'AI 工具',
  String? endDate,
  bool isPass = false,
}) => TicketData(
  id: _base.id,
  title: _base.title,
  plan: _base.plan,
  category: category,
  tone: tone,
  stamp: stamp,
  daysLeft: daysLeft,
  eventShort: _base.eventShort,
  eventDate: _base.eventDate,
  endDate: endDate,
  price: _base.price,
  isPass: isPass,
);

void main() {
  for (final brightness in Brightness.values) {
    group('TicketCard（${brightness.name}）', () {
      testWidgets('常态：服务名、套餐、倒计时、价格', (tester) async {
        await tester.pumpWidget(
          themed(
            TicketCard(data: _base, onTap: () {}),
            brightness: brightness,
          ),
        );
        expect(find.text('Lumen AI'), findsOneWidget);
        expect(find.text('Pro'), findsOneWidget);
        expect(find.text('13'), findsOneWidget);
        expect(find.text('US\$20.00'), findsOneWidget);
        expect(tester.takeException(), isNull);
      });

      testWidgets('紧急、试用、Pass、未知分类都能渲染', (tester) async {
        await tester.pumpWidget(
          themed(
            Column(
              children: [
                TicketCard(data: _with(tone: TicketTone.urgent, daysLeft: 2)),
                TicketCard(
                  data: _with(
                    tone: TicketTone.trial,
                    category: '没有登记的分类',
                    isPass: true,
                  ),
                ),
              ],
            ),
            brightness: brightness,
          ),
        );
        expect(find.text('2'), findsOneWidget);
        expect(find.text('Pass'), findsOneWidget);
        expect(tester.takeException(), isNull);
      });

      testWidgets('已到期：灰章、破折号、结束日期', (tester) async {
        await tester.pumpWidget(
          themed(
            TicketCard(
              data: _with(
                tone: TicketTone.muted,
                stamp: TicketStamp.expired,
                daysLeft: null,
                endDate: '09-30',
              ),
            ),
            brightness: brightness,
          ),
        );
        expect(find.text('已到期'), findsOneWidget);
        expect(find.text('—'), findsOneWidget);
        expect(find.text('已结束 09-30'), findsOneWidget);
      });

      testWidgets('需核对且日期未知：红章和问号', (tester) async {
        await tester.pumpWidget(
          themed(
            TicketCard(data: _with(stamp: TicketStamp.review, daysLeft: null)),
            brightness: brightness,
          ),
        );
        expect(find.text('需核对'), findsOneWidget);
        expect(find.text('?'), findsOneWidget);
        expect(find.text('日期未知'), findsOneWidget);
      });

      testWidgets('选中态通过描边表达，点击回调生效', (tester) async {
        var taps = 0;
        await tester.pumpWidget(
          themed(
            TicketCard(data: _base, selected: true, onTap: () => taps++),
            brightness: brightness,
          ),
        );
        final painter = tester
            .widgetList<CustomPaint>(find.byType(CustomPaint))
            .map((w) => w.painter)
            .whereType<TicketPainter>()
            .single;
        expect(painter.selected, isTrue);
        await tester.tap(find.byType(TicketCard));
        expect(taps, 1);
      });
    });
  }

  testWidgets('小方章渲染已知和未知分类', (tester) async {
    await tester.pumpWidget(
      themed(
        const Row(
          children: [
            CategorySeal(category: '开发'),
            CategorySeal(category: null),
          ],
        ),
      ),
    );
    expect(find.byType(CategorySeal), findsNWidgets(2));
    expect(tester.takeException(), isNull);
  });

  test('票的轮廓在交界处有上下两个缺口', () {
    final path = TicketPainter.outline(
      const Size(300, 100),
      stubWidth: 84,
      radius: 14,
      notch: 8,
    );
    // 缺口圆心处不在轮廓内，票面中部在轮廓内
    expect(path.contains(const Offset(216, 2)), isFalse);
    expect(path.contains(const Offset(216, 98)), isFalse);
    expect(path.contains(const Offset(216, 50)), isTrue);
    expect(path.contains(const Offset(100, 50)), isTrue);
  });
}
