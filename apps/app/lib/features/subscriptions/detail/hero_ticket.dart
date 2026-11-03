import 'dart:math' as math;

import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../l10n/labels.dart';
import '../../../theme/category.dart';
import '../../../theme/motion.dart';
import '../../../theme/tokens.dart';
import '../../../util/format.dart';
import '../../../widgets/badges.dart';
import '../../../widgets/category_seal.dart';
import '../../../widgets/ticket_card.dart' show TicketPainter;
import '../../../widgets/ticket_data.dart';

/// 订阅详情头部：大号票根（圆角 18、缺口 10、票根宽 104），票根上平铺分类防伪纹。
///
/// 手机上用 [heroTag] 与列表里的票根组成共享元素过渡（`slow`），票从列表飞到这里。
class HeroTicket extends StatelessWidget {
  const HeroTicket({super.key, required this.subscription, this.heroTag});

  final SubscriptionView subscription;
  final Object? heroTag;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    final s = subscription;
    final d = TicketData.fromView(s, today());
    final cat = CategoryPalette.of(context).styleOf(s.categoryName);
    const stub = TesseraTokens.heroStubWidth;

    final ticket = CustomPaint(
      painter: TicketPainter(
        tokens: t,
        category: cat,
        tone: d.tone,
        selected: false,
        raised: true,
        stubWidth: stub,
        radius: TesseraTokens.heroRadius,
        notch: TesseraTokens.heroNotch,
      ),
      child: Stack(
        children: [
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: _Main(s: s, d: d),
                ),
                SizedBox(
                  width: stub,
                  child: _Stub(d: d),
                ),
              ],
            ),
          ),
          if (d.stamp != null)
            Positioned(
              top: 14,
              right: stub + 14,
              child: DetailStamp(expired: d.stamp == TicketStamp.expired),
            ),
        ],
      ),
    );

    if (heroTag == null || m.reduced) return ticket;
    return Hero(
      tag: heroTag!,
      flightShuttleBuilder: ticketFlightShuttle,
      child: Material(type: MaterialType.transparency, child: ticket),
    );
  }
}

/// 票根飞行：列表票和详情票各自按原尺寸冻结后拉伸到飞行矩形，二者交叉淡入。
/// 这样飞行中不会因为尺寸变化重新排版（不会溢出），字形只做短暂的平滑缩放。
Widget ticketFlightShuttle(
  BuildContext context,
  Animation<double> animation,
  HeroFlightDirection direction,
  BuildContext fromContext,
  BuildContext toContext,
) {
  Widget frozen(BuildContext c) {
    final child = (c.widget as Hero).child;
    final box = c.findRenderObject();
    final size = box is RenderBox && box.hasSize ? box.size : null;
    if (size == null || size.isEmpty) return child;
    return FittedBox(
      fit: BoxFit.fill,
      child: SizedBox.fromSize(size: size, child: child),
    );
  }

  final push = direction == HeroFlightDirection.push;
  final detail = CurvedAnimation(parent: animation, curve: Motion.emphasized);
  return Stack(
    fit: StackFit.expand,
    children: [
      FadeTransition(
        opacity: ReverseAnimation(detail),
        child: frozen(push ? fromContext : toContext),
      ),
      FadeTransition(
        opacity: detail,
        child: frozen(push ? toContext : fromContext),
      ),
    ],
  );
}

class _Main extends StatelessWidget {
  const _Main({required this.s, required this.d});

  final SubscriptionView s;
  final TicketData d;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final muted = d.tone == TicketTone.muted;
    final price = formatMoney(s.currentPriceAmount, s.currentPriceCurrency);
    final cycle = s.billingCycle == 'unknown'
        ? null
        : label('billing_cycle', s.billingCycle);
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 18, 14, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              CategorySeal(category: s.categoryName, size: 16),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  s.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 20,
                    height: 1.25,
                    fontWeight: FontWeight.w600,
                    color: muted ? t.ink3 : t.ink,
                  ),
                ),
              ),
            ],
          ),
          if ((s.planName ?? '').isNotEmpty || s.account != null) ...[
            const SizedBox(height: 4),
            Text(
              [
                if ((s.planName ?? '').isNotEmpty) s.planName!,
                if (s.account != null) s.account!.alias,
              ].join('，'),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 13.5, color: t.ink2),
            ),
          ],
          const SizedBox(height: 12),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              AvailabilityBadge(s.availability),
              UsageBadge(s.usageStatus),
              RenewBadge(s.autoRenew),
              if (s.isPass)
                const StatusBadge(label: 'Pass', icon: FLucideIcons.layers),
              if (s.archived)
                const StatusBadge(
                  label: '已归档',
                  icon: FLucideIcons.archive,
                  tone: BadgeTone.muted,
                ),
            ],
          ),
          if (price != null || s.nextEvent != null) ...[
            const SizedBox(height: 12),
            Wrap(
              spacing: 14,
              runSpacing: 6,
              children: [
                if (s.nextEvent != null)
                  _Fact(
                    icon: FLucideIcons.calendarClock,
                    text:
                        '${s.nextEvent!.label} ${formatFlexDate(s.nextEvent!.at)}',
                  ),
                if (price != null)
                  _Fact(
                    icon: FLucideIcons.banknote,
                    text: cycle == null
                        ? price
                        : '$price / ${cycle.replaceFirst('按', '')}',
                    numeric: true,
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact({required this.icon, required this.text, this.numeric = false});

  final IconData icon;
  final String text;
  final bool numeric;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 14, color: t.ink3),
        const SizedBox(width: 6),
        Text(
          text,
          style: TextStyle(
            fontSize: 13.5,
            color: t.ink,
            fontFeatures: numeric ? const [FontFeature.tabularFigures()] : null,
          ),
        ),
      ],
    );
  }
}

class _Stub extends StatelessWidget {
  const _Stub({required this.d});

  final TicketData d;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final color = switch (d.tone) {
      TicketTone.urgent => t.red,
      TicketTone.trial => t.yellowInk,
      TicketTone.muted => t.ink3,
      TicketTone.normal => t.ink,
    };
    final (big, small, caption) = d.tone == TicketTone.muted
        ? ('—', null, d.endDate == null ? '已结束' : '已结束 ${d.endDate}')
        : d.daysLeft == null
        ? ('?', null, '日期未知')
        : (
            d.daysLeft! <= 0 ? '今' : '${d.daysLeft}',
            '天',
            '${d.eventShort ?? ''}${d.eventDate == null ? '' : ' ${d.eventDate}'}',
          );
    final size = MediaQuery.sizeOf(context).width >= 720 ? 44.0 : 48.0;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 6),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              big,
              style: TextStyle(
                fontFamily: TesseraTokens.numberFont,
                fontSize: size,
                height: 1,
                fontWeight: FontWeight.w700,
                color: color,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
          ),
          if (small != null)
            Text(
              small,
              style: TextStyle(
                fontSize: 12,
                color: color.withValues(alpha: 0.8),
              ),
            ),
          const SizedBox(height: 6),
          Text(
            caption,
            textAlign: TextAlign.center,
            maxLines: 2,
            style: TextStyle(
              fontSize: 12,
              height: 1.3,
              color: color.withValues(
                alpha: d.tone == TicketTone.urgent ? 1 : 0.75,
              ),
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ],
      ),
    );
  }
}

/// 印章：双线边框、旋转 −9°、透明度 0.82。只有"需核对"（红）和"已到期"（灰）。
class DetailStamp extends StatelessWidget {
  const DetailStamp({super.key, required this.expired});

  final bool expired;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final color = expired ? t.ink3 : t.red;
    return IgnorePointer(
      child: Opacity(
        opacity: 0.82,
        child: Transform.rotate(
          angle: -9 * math.pi / 180,
          child: Container(
            padding: const EdgeInsets.all(2),
            decoration: BoxDecoration(
              border: Border.all(color: color, width: 1),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 1),
              decoration: BoxDecoration(
                border: Border.all(color: color, width: 2),
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(
                expired ? '已到期' : '需核对',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 2.2,
                  color: color,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
