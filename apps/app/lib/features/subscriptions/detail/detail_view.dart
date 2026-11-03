import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/client.dart';
import '../../../data/providers.dart';
import '../../../shell/layout.dart';
import '../../../theme/motion.dart';
import '../../../theme/tokens.dart';
import '../../../widgets/async_view.dart';
import '../../../widgets/feedback.dart';
import '../subscription_actions.dart';
import '../subscription_editor.dart';
import 'detail_parts.dart';
import 'entitlements_tab.dart';
import 'hero_ticket.dart';
import 'more_tab.dart';
import 'overview_tab.dart';
import 'payments_tab.dart';

const _segments = <(IconData, String)>[
  (FLucideIcons.layoutList, '概况'),
  (FLucideIcons.coins, '权益与余额'),
  (FLucideIcons.receipt, '付款'),
  (FLucideIcons.ellipsis, '更多'),
];

/// 订阅详情内容（手机二级页和桌面右栏共用）：票根头部 + 常用操作 + 分段。
///
/// [seed] 是列表里已有的视图：首帧就能画出头部，手机上的 Hero 才有落点。
class SubscriptionDetailView extends ConsumerStatefulWidget {
  const SubscriptionDetailView({
    super.key,
    required this.id,
    this.seed,
    this.heroTag,
    required this.onOpenSubscription,
    this.padding = const EdgeInsets.fromLTRB(16, 8, 16, 40),
  });

  final String id;
  final SubscriptionView? seed;
  final Object? heroTag;
  final ValueChanged<String> onOpenSubscription;
  final EdgeInsets padding;

  @override
  ConsumerState<SubscriptionDetailView> createState() =>
      _SubscriptionDetailViewState();
}

class _SubscriptionDetailViewState
    extends ConsumerState<SubscriptionDetailView> {
  int _segment = 0;

  @override
  Widget build(BuildContext context) {
    final provider = subscriptionDetailProvider(widget.id);
    final async = ref.watch(provider);
    final detail = async.value;
    final s = detail?.subscription ?? widget.seed;
    final desktop = isDesktopLayout(context);

    if (s == null) {
      return AsyncView<SubscriptionDetail>(
        value: async,
        onRetry: () => ref.invalidate(provider),
        skeleton: () =>
            _body(context, placeholderSubscription(), null, skeleton: true),
        data: (d) => _body(context, d.subscription, d),
      );
    }

    return _body(
      context,
      s,
      detail,
      tabs: AsyncView<SubscriptionDetail>(
        value: async,
        onRetry: () => ref.invalidate(provider),
        skeleton: () => OverviewTab(
          detail: SubscriptionDetail.fromJson({'subscription': s.raw}),
          onOpenSubscription: (_) {},
        ),
        data: (d) => FadeSwitch(
          child: KeyedSubtree(key: ValueKey(_segment), child: _tab(d)),
        ),
      ),
      desktop: desktop,
    );
  }

  Widget _tab(SubscriptionDetail d) => switch (_segment) {
    0 => OverviewTab(detail: d, onOpenSubscription: widget.onOpenSubscription),
    1 => EntitlementsTab(detail: d),
    2 => PaymentsTab(detail: d),
    _ => MoreTab(detail: d),
  };

  Widget _body(
    BuildContext context,
    SubscriptionView s,
    SubscriptionDetail? detail, {
    Widget? tabs,
    bool skeleton = false,
    bool desktop = false,
  }) {
    final header = HeroTicket(
      subscription: s,
      heroTag: skeleton ? null : widget.heroTag,
    );
    final content = ListView(
      padding: widget.padding,
      children: [
        header,
        const SizedBox(height: 14),
        QuickActions(subscription: s, detail: detail),
        const SizedBox(height: 18),
        if (desktop)
          TabStrip(
            items: _segments,
            index: _segment,
            onChanged: (i) => setState(() => _segment = i),
          )
        else
          SegmentBar(
            items: _segments,
            index: _segment,
            onChanged: (i) => setState(() => _segment = i),
          ),
        const SizedBox(height: 18),
        tabs ??
            (detail == null
                ? const SizedBox.shrink()
                : OverviewTab(
                    detail: detail,
                    onOpenSubscription: widget.onOpenSubscription,
                  )),
      ],
    );
    return skeleton ? TesseraSkeleton(child: content) : content;
  }
}

/// 加载占位用的假订阅（只用于骨架屏，按真实布局渲染成灰块）。
SubscriptionView placeholderSubscription() => SubscriptionView({
  'id': '_placeholder',
  'title': '占位订阅名称',
  'plan_name': '占位套餐',
  'usage_status': 'active',
  'auto_renew': 'on',
  'availability': 'available',
  'current_price_amount': '20',
  'current_price_currency': 'USD',
  'billing_cycle': 'monthly',
  'service': {'id': '_', 'name': '占位服务'},
  'monthly_equivalent': {'basis': 'unknown'},
});

// ---------- 常用操作 ----------

/// 常用操作一排：功能入口、管理 / 账单、取消入口、关闭续费。没有入口时置灰，tooltip 写"未记录"。
class QuickActions extends ConsumerWidget {
  const QuickActions({super.key, required this.subscription, this.detail});

  final SubscriptionView subscription;
  final SubscriptionDetail? detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = subscription;
    LinkItem? link(String kind) => detail?.linkOf(kind);
    final feature = link('feature');
    final manage = link('manage');
    final cancel = link('cancel');
    final canClose =
        !s.archived && (s.autoRenew == 'on' || s.autoRenew == 'unknown');

    return Row(
      children: [
        Expanded(
          child: _QuickAction(
            icon: FLucideIcons.squareArrowOutUpRight,
            label: '功能入口',
            tooltip: feature == null ? '未记录' : feature.url!,
            onTap: feature == null
                ? null
                : () => openExternal(context, feature.url),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _QuickAction(
            icon: FLucideIcons.creditCard,
            label: '管理账单',
            tooltip: manage == null ? '未记录' : manage.url!,
            onTap: manage == null
                ? null
                : () => openExternal(context, manage.url),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _QuickAction(
            icon: FLucideIcons.circleX,
            label: '取消入口',
            tooltip: cancel == null ? '未记录' : cancel.url!,
            onTap: cancel == null
                ? null
                : () => openExternal(context, cancel.url),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _QuickAction(
            icon: FLucideIcons.repeat2,
            label: '关闭续费',
            tooltip: canClose ? '在 Tessera 里记录已关闭续费' : '续费已关闭',
            onTap: canClose ? () => confirmCloseRenewal(context, ref, s) : null,
          ),
        ),
      ],
    );
  }
}

/// 确认后记录"关闭续费"。只改本系统的记录，提示文案明确供应商侧需自行取消。
Future<void> confirmCloseRenewal(
  BuildContext context,
  WidgetRef ref,
  SubscriptionView s,
) async {
  final ok = await showConfirm(
    context,
    title: '关闭续费',
    message: '只在 Tessera 里记录续费已关闭，不会替你向服务商取消。',
    confirmLabel: '记录关闭',
    confirmIcon: FLucideIcons.repeat2,
  );
  if (!ok || !context.mounted) return;
  final api = ref.read(requireApiProvider);
  final r = await runWrite(
    context,
    () => closeRenewal(api, s),
    success: '已记录关闭续费，供应商侧需自行取消',
    onConflictRefresh: ref.refreshTessera,
  );
  if (r != null) ref.refreshTessera();
}

class _QuickAction extends StatelessWidget {
  const _QuickAction({
    required this.icon,
    required this.label,
    required this.tooltip,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final String tooltip;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final enabled = onTap != null;
    final color = enabled ? t.ink : t.ink3.withValues(alpha: 0.7);
    return Tooltip(
      message: tooltip,
      child: Semantics(
        button: true,
        enabled: enabled,
        label: label,
        child: PressScale(
          enabled: enabled,
          onTap: onTap,
          child: HoverLift(
            enabled: enabled,
            cursor: enabled
                ? SystemMouseCursors.click
                : SystemMouseCursors.forbidden,
            builder: (context, hovered) => Container(
              padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
              decoration: BoxDecoration(
                color: enabled ? t.card : t.sunk,
                borderRadius: BorderRadius.circular(TesseraTokens.radius),
                border: Border.all(
                  color: enabled ? t.line : Colors.transparent,
                ),
                boxShadow: enabled && hovered ? t.drop : null,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, size: 18, color: color),
                  const SizedBox(height: 6),
                  Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12.5,
                      color: color,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ---------- 更多菜单 ----------

/// 详情的"更多"菜单：编辑、归档 / 恢复、删除。[onDeleted] 在删除成功后调用（离开详情）。
class SubscriptionMenu extends ConsumerWidget {
  const SubscriptionMenu({
    super.key,
    required this.subscription,
    required this.onDeleted,
  });

  final SubscriptionView subscription;
  final VoidCallback onDeleted;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = subscription;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        IconAction(
          icon: FLucideIcons.pencil,
          tooltip: '编辑',
          onPress: () => showSubscriptionEditor(context, existing: s),
        ),
        FPopoverMenu(
          menuAnchor: Alignment.topRight,
          childAnchor: Alignment.bottomRight,
          menuBuilder: (context, controller, _) => [
            FItemGroup(
              children: [
                FItem(
                  prefix: const Icon(FLucideIcons.pencil),
                  title: const Text('编辑'),
                  onPress: () {
                    controller.hide();
                    showSubscriptionEditor(context, existing: s);
                  },
                ),
                FItem(
                  prefix: Icon(
                    s.archived
                        ? FLucideIcons.archiveRestore
                        : FLucideIcons.archive,
                  ),
                  title: Text(s.archived ? '恢复' : '归档'),
                  onPress: () {
                    controller.hide();
                    _archive(context, ref, s, restore: s.archived);
                  },
                ),
                FItem(
                  variant: FItemVariant.destructive,
                  prefix: const Icon(FLucideIcons.trash2),
                  title: const Text('删除'),
                  onPress: () {
                    controller.hide();
                    _delete(context, ref, s);
                  },
                ),
              ],
            ),
          ],
          builder: (context, controller, _) => Tooltip(
            message: '更多',
            child: FButton.icon(
              onPress: controller.toggle,
              variant: FButtonVariant.ghost,
              child: const Icon(FLucideIcons.ellipsis),
            ),
          ),
        ),
      ],
    );
  }

  Future<void> _archive(
    BuildContext context,
    WidgetRef ref,
    SubscriptionView s, {
    required bool restore,
  }) async {
    final api = ref.read(requireApiProvider);
    final r = await runWrite(
      context,
      () => restore ? restoreSubscription(api, s) : archiveSubscription(api, s),
      success: restore ? '已恢复' : '已归档，可随时恢复',
      onConflictRefresh: ref.refreshTessera,
    );
    if (r != null) ref.refreshTessera();
  }

  Future<void> _delete(
    BuildContext context,
    WidgetRef ref,
    SubscriptionView s,
  ) async {
    final ok = await showConfirm(
      context,
      title: '删除订阅',
      message: '会一并删除它的权益、余额、付款、入口和提醒规则，不能恢复。不再使用的订阅建议归档。',
      confirmLabel: '删除',
      confirmIcon: FLucideIcons.trash2,
      destructive: true,
    );
    if (!ok || !context.mounted) return;
    final api = ref.read(requireApiProvider);
    final r = await runDelete(
      context,
      ref,
      () => deleteSubscription(api, s),
      onBlocked: (deps) async {
        final archive = await showConfirm(
          context,
          title: '无法删除',
          message: '还有 $deps 引用这个订阅。可以改为归档，数据和历史都保留。',
          confirmLabel: '改为归档',
          confirmIcon: FLucideIcons.archive,
        );
        if (archive && context.mounted) {
          await _archive(context, ref, s, restore: false);
        }
      },
    );
    if (r == null || !context.mounted) return;
    // 先刷新再离开：离开后这个 ref 可能已经失效。
    ref.refreshTessera();
    onDeleted();
  }
}
