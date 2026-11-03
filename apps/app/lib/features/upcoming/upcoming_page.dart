import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/fonts.dart';
import '../../theme/tokens.dart';
import '../../util/format.dart';
import '../../widgets/async_view.dart';
import '../../widgets/category_seal.dart';
import '../../widgets/feedback.dart';
import '../../widgets/section.dart';
import '../../widgets/states.dart';
import '../../widgets/ticket_card.dart';
import '../spending/money_lines.dart';
import '../spending/spending_data.dart';
import 'open_subscription.dart';
import 'punch_out.dart';
import 'upcoming_data.dart';
import '../../widgets/ink_tap.dart';

/// ntfy 推送失败、可重试的任务。
const _failedPush = ReminderJobQuery(
  status: ['failed'],
  channel: 'ntfy',
  limit: 20,
);

/// 近期：本月实付、未处理提醒、需核对与余额待更新、未来 30 天的票根。
class UpcomingPage extends ConsumerWidget {
  const UpcomingPage({super.key, this.today});

  /// 测试用的"今天"。
  final DateTime? today;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final day = today ?? _today();
    final desktop = isDesktopLayout(context);
    final async = ref.watch(upcomingProvider);
    final subs = ref
        .watch(allSubscriptionsProvider(const SubscriptionQuery()))
        .value;
    final byId = {for (final s in subs ?? <SubscriptionView>[]) s.id: s};

    Future<void> refresh() async {
      ref.refreshTessera();
      await ref.read(upcomingProvider.future);
    }

    return PageFrame(
      child: AsyncView<UpcomingSummary>(
        value: async,
        onRetry: () => ref.invalidate(upcomingProvider),
        skeleton: () => UpcomingBody(
          summary: skeletonUpcoming(),
          subs: const {},
          today: day,
          desktop: desktop,
          skeleton: true,
        ),
        data: (summary) => RefreshIndicator(
          onRefresh: refresh,
          child: UpcomingBody(
            summary: summary,
            subs: byId,
            today: day,
            desktop: desktop,
          ),
        ),
      ),
    );
  }
}

DateTime _today() => today();

/// 近期页内容。
class UpcomingBody extends StatelessWidget {
  const UpcomingBody({
    super.key,
    required this.summary,
    required this.subs,
    required this.today,
    required this.desktop,
    this.skeleton = false,
  });

  final UpcomingSummary summary;
  final Map<String, SubscriptionView> subs;
  final DateTime today;
  final bool desktop;

  /// 骨架屏：只画布局，不读其他数据。
  final bool skeleton;

  @override
  Widget build(BuildContext context) {
    final side = <Widget>[
      _MonthPaid(today: today, skeleton: skeleton),
      if (!skeleton) _Reminders(subs: subs, today: today),
      if (!skeleton) const _PushFailures(),
      _Attention(summary: summary, subs: subs),
    ];
    final timeline = _Timeline(summary: summary, subs: subs, today: today);

    if (desktop) {
      final t = TesseraTokens.of(context);
      return Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 400,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
              children: side,
            ),
          ),
          VerticalDivider(width: 1, color: t.line),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(24, 20, 24, 32),
              children: [timeline],
            ),
          ),
        ],
      );
    }
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 96),
      children: [...side, timeline],
    );
  }
}

// ---------- 本月实付 ----------

class _MonthPaid extends ConsumerWidget {
  const _MonthPaid({required this.today, required this.skeleton});

  final DateTime today;
  final bool skeleton;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final month = skeleton
        ? null
        : ref.watch(spendingProvider(monthQuery(today))).value;
    return Section(
      title: '本月实付',
      icon: FLucideIcons.receipt,
      trailing: GestureDetector(
        onTap: () => context.go('/spending'),
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          child: Icon(FLucideIcons.chevronRight, size: 16, color: t.ink3),
        ),
      ),
      child: Panel(
        child: month == null
            ? const SizedBox(height: 34)
            : CurrencyLines(
                totals: month.actualTotals,
                converted: month.actualConverted,
                emptyText: '本月没有记录付款',
                size: 26,
              ),
      ),
    );
  }
}

// ---------- 未处理提醒 ----------

class _Reminders extends ConsumerStatefulWidget {
  const _Reminders({required this.subs, required this.today});

  final Map<String, SubscriptionView> subs;
  final DateTime today;

  @override
  ConsumerState<_Reminders> createState() => _RemindersState();
}

class _RemindersState extends ConsumerState<_Reminders> {
  /// 已经打孔提交成功、等待列表刷新的提醒。
  final Set<String> _done = {};

  @override
  Widget build(BuildContext context) {
    final page = ref
        .watch(reminderJobsProvider(ReminderJobQuery.unhandledInApp))
        .value;
    final jobs = [
      for (final j in page?.items ?? const <ReminderJob>[])
        if (!_done.contains(j.id)) j,
    ];
    if (jobs.isEmpty) return const SizedBox.shrink();
    return Section(
      title: '提醒',
      icon: FLucideIcons.bellRing,
      trailing: _Count(jobs.length),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final j in jobs)
            PunchOut(
              key: ValueKey(j.id),
              ticket: TicketCard(
                compact: true,
                data: eventTicket(
                  subscriptionId: j.subscriptionId ?? '',
                  title: j.title,
                  eventType: j.eventType,
                  eventAt: j.eventAt,
                  daysLeft: () {
                    final d = parseFlexDate(j.eventAt);
                    return d == null ? null : daysBetween(widget.today, d);
                  }(),
                  view: widget.subs[j.subscriptionId],
                ),
                onTap: () => openSubscription(context, j.subscriptionId ?? ''),
              ),
              trailing: (punch, busy) => FButton(
                onPress: busy ? null : punch,
                variant: FButtonVariant.outline,
                size: FButtonSizeVariant.sm,
                mainAxisSize: MainAxisSize.min,
                prefix: const Icon(FLucideIcons.check),
                child: const Text('已处理'),
              ),
              onPunch: () async {
                try {
                  await ref
                      .read(requireApiProvider)
                      .acknowledgeReminderJob(j.id);
                  return true;
                } catch (e) {
                  if (context.mounted) showFailure(context, e);
                  return false;
                }
              },
              onPunched: () {
                setState(() => _done.add(j.id));
                ref.refreshTessera();
              },
            ),
        ],
      ),
    );
  }
}

class _Count extends StatelessWidget {
  const _Count(this.n);

  final int n;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 1),
      decoration: BoxDecoration(
        color: t.red,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        '$n',
        style: TextStyle(
          fontFamily: AppFonts.number,
          fontSize: 13,
          fontWeight: FontWeight.w700,
          color: Colors.white,
        ),
      ),
    );
  }
}

// ---------- 推送失败 ----------

class _PushFailures extends ConsumerWidget {
  const _PushFailures();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final jobs =
        ref.watch(reminderJobsProvider(_failedPush)).value?.items ?? const [];
    if (jobs.isEmpty) return const SizedBox.shrink();
    return Section(
      title: '推送失败',
      icon: FLucideIcons.bellOff,
      child: Panel(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Column(
          children: [
            for (final j in jobs)
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 8,
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            j.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 13.5, color: t.ink),
                          ),
                          if (j.lastError != null)
                            Text(
                              j.lastError!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 12, color: t.ink3),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    FButton(
                      onPress: () async {
                        final ok = await runWrite(
                          context,
                          () => ref
                              .read(requireApiProvider)
                              .retryReminderJob(j.id),
                          success: '已重新发送',
                          onConflictRefresh: ref.refreshTessera,
                        );
                        if (ok != null) ref.refreshTessera();
                      },
                      variant: FButtonVariant.outline,
                      size: FButtonSizeVariant.sm,
                      mainAxisSize: MainAxisSize.min,
                      prefix: const Icon(FLucideIcons.refreshCw),
                      child: const Text('重试'),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

// ---------- 需核对、余额待更新 ----------

class _Attention extends StatelessWidget {
  const _Attention({required this.summary, required this.subs});

  final UpcomingSummary summary;
  final Map<String, SubscriptionView> subs;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final review = summary.reviewItems.length;
    final stale = summary.staleBalances;
    if (review == 0 && stale.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (review > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 20),
            child: _EntryRow(
              icon: FLucideIcons.circleAlert,
              iconColor: t.red,
              text: '需核对 $review 个',
              onTap: () => openNeedsReview(context),
            ),
          ),
        if (stale.isNotEmpty)
          Section(
            title: '余额待更新',
            icon: FLucideIcons.hourglass,
            trailing: Text(
              '${stale.length}',
              style: TextStyle(
                fontFamily: AppFonts.number,
                fontSize: 15,
                fontWeight: FontWeight.w600,
                color: t.ink2,
              ),
            ),
            child: Panel(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Column(
                children: [
                  for (final b in stale)
                    _StaleRow(balance: b, view: subs[b.subscriptionId]),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _EntryRow extends StatelessWidget {
  const _EntryRow({
    required this.icon,
    required this.iconColor,
    required this.text,
    required this.onTap,
  });

  final IconData icon;
  final Color iconColor;
  final String text;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Material(
      color: t.card,
      borderRadius: BorderRadius.circular(TesseraTokens.radius),
      child: InkWell(
        borderRadius: BorderRadius.circular(TesseraTokens.radius),
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 48),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Row(
              children: [
                Icon(icon, size: 18, color: iconColor),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    text,
                    style: TextStyle(
                      fontSize: 14.5,
                      fontWeight: FontWeight.w600,
                      color: t.ink,
                    ),
                  ),
                ),
                Icon(FLucideIcons.chevronRight, size: 16, color: t.ink3),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StaleRow extends StatelessWidget {
  const _StaleRow({required this.balance, required this.view});

  final StaleBalance balance;
  final SubscriptionView? view;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final observed = balance.latest?.observedAt;
    return InkTap(
      onTap: () => openSubscription(context, balance.subscriptionId),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          minHeight: isDesktopLayout(context) ? 40 : 48,
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          child: Row(
            children: [
              CategorySeal(category: view?.categoryName),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      balance.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                        color: t.ink,
                      ),
                    ),
                    if (view != null)
                      Text(
                        view!.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12, color: t.ink3),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Text(
                observed == null
                    ? '未记录'
                    : () {
                        final d = parseFlexDate(observed);
                        return d == null ? observed : monthDay(d);
                      }(),
                style: TextStyle(
                  fontFamily: AppFonts.number,
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  color: t.ink3,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ---------- 未来 30 天 ----------

class _Timeline extends StatelessWidget {
  const _Timeline({
    required this.summary,
    required this.subs,
    required this.today,
  });

  final UpcomingSummary summary;
  final Map<String, SubscriptionView> subs;
  final DateTime today;

  @override
  Widget build(BuildContext context) {
    final groups = groupByDay(summary.events);
    final title = '未来 ${summary.windowDays} 天';
    if (groups.isEmpty) {
      return Section(
        title: title,
        icon: FLucideIcons.calendarDays,
        child: EmptyState(
          icon: FLucideIcons.calendarClock,
          message: '$title没有已知事件',
          actionLabel: '查看全部订阅',
          actionIcon: FLucideIcons.ticket,
          onAction: () => context.go('/subscriptions'),
        ),
      );
    }
    // 同一订阅可能有多个事件，共享元素过渡只给第一次出现的票，避免重复的 Hero 标签
    final heroUsed = <String>{};
    return Section(
      title: title,
      icon: FLucideIcons.calendarDays,
      trailing: Text(
        '${summary.events.length}',
        style: TextStyle(
          fontFamily: AppFonts.number,
          fontSize: 15,
          fontWeight: FontWeight.w600,
          color: TesseraTokens.of(context).ink2,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final g in groups)
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _DateStamp(date: g.date, today: today),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (var i = 0; i < g.events.length; i++)
                          Padding(
                            padding: EdgeInsets.only(
                              bottom: i == g.events.length - 1 ? 0 : 10,
                            ),
                            child: Align(
                              alignment: Alignment.topLeft,
                              child: ConstrainedBox(
                                constraints: const BoxConstraints(
                                  maxWidth: 560,
                                ),
                                child: _eventCard(
                                  context,
                                  g.events[i],
                                  heroUsed,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _eventCard(
    BuildContext context,
    UpcomingEvent e,
    Set<String> heroUsed,
  ) {
    final id = e.subscriptionId;
    final hero = id.isNotEmpty && heroUsed.add(id) ? 'ticket-$id' : null;
    return TicketCard(
      heroTag: hero,
      data: eventTicket(
        subscriptionId: id,
        title: e.title,
        eventType: e.eventType,
        eventAt: e.eventAt,
        daysLeft: e.daysLeft,
        view: subs[id],
      ),
      onTap: () => openSubscription(context, id),
    );
  }
}

/// 日期戳：`MM-DD` + 星期 + 相对天数；3 天内用红色。
class _DateStamp extends StatelessWidget {
  const _DateStamp({required this.date, required this.today});

  final DateTime? date;
  final DateTime today;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final d = date;
    final days = d == null ? null : daysBetween(today, d);
    final urgent = days != null && days <= 3;
    final color = urgent ? t.red : t.ink;
    return SizedBox(
      width: 54,
      child: Padding(
        padding: const EdgeInsets.only(top: 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              d == null ? '?' : monthDay(d),
              style: TextStyle(
                fontFamily: AppFonts.number,
                fontSize: 20,
                fontWeight: FontWeight.w700,
                height: 1.1,
                color: color,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
            if (d != null)
              Text(
                weekdayLabel(d),
                style: TextStyle(fontSize: 12, color: t.ink2),
              ),
            if (days != null)
              Text(
                relativeDays(days),
                style: TextStyle(
                  fontSize: 11.5,
                  color: urgent ? t.red : t.ink3,
                ),
              ),
          ],
        ),
      ),
    );
  }
}
