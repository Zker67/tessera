// 设置页的各个分区：连接、偏好、外观、设备、MCP 令牌、提醒规则、备份与导出、退出登录。
// 桌面设置页把它们分两栏排开；手机"我的"放一部分，其余进子页。

import 'dart:io';

import 'package:flutter/services.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../api/client.dart';
import '../../auth/auth.dart';
import '../../data/providers.dart';
import '../../l10n/labels.dart';
import '../../theme/motion.dart';
import '../../theme/theme.dart';
import '../../theme/tokens.dart';
import '../../util/format.dart';
import '../../widgets/adaptive_sheet.dart';
import '../../widgets/async_view.dart';
import '../../widgets/badges.dart';
import '../../widgets/feedback.dart';
import '../../widgets/fields.dart';
import '../../widgets/section.dart';
import '../library/library_widgets.dart';
import '../../util/patch.dart';

/// 服务器连通性（设置页"连接"）。
final serverHealthProvider = FutureProvider.autoDispose<Health>(
  (ref) => ref.watch(requireApiProvider).health(),
);

/// 带时间的日期显示：只显示到分钟。
String _when(String? value) => formatFlexDate(value, unknown: '从未');

// ---------- 连接 ----------

class ConnectionPanel extends ConsumerWidget {
  const ConnectionPanel({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = TesseraTokens.of(context);
    final auth = ref.watch(authProvider).value;
    final health = ref.watch(serverHealthProvider);
    final settings = ref.watch(settingsProvider).value;

    final (Color dot, String status) = health.when(
      data: (h) => h.isTessera ? (t.green, '已连接') : (t.red, '不是 Tessera 服务'),
      error: (_, _) => (t.red, '无法连接'),
      loading: () => (t.ink3, '检查中'),
    );

    return Panel(
      padding: const EdgeInsets.fromLTRB(16, 6, 8, 6),
      child: Column(
        children: [
          PropertyRow(
            icon: FLucideIcons.server,
            label: '服务器',
            valueWidget: Row(
              children: [
                Expanded(
                  child: Text(
                    auth?.serverUrl ?? '未设置',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 14, color: t.ink),
                  ),
                ),
                RowIconButton(
                  icon: FLucideIcons.refreshCw,
                  tooltip: '重新检查',
                  onPress: () => ref.invalidate(serverHealthProvider),
                ),
              ],
            ),
          ),
          PropertyRow(
            icon: FLucideIcons.activity,
            label: '状态',
            valueWidget: Row(
              children: [
                AnimatedContainer(
                  duration: Motion.of(context).base,
                  width: 8,
                  height: 8,
                  decoration: BoxDecoration(color: dot, shape: BoxShape.circle),
                ),
                const SizedBox(width: 8),
                Text(status, style: TextStyle(fontSize: 14, color: t.ink)),
              ],
            ),
          ),
          PropertyRow(
            icon: FLucideIcons.monitorSmartphone,
            label: '本机设备',
            value: auth?.deviceName,
          ),
          PropertyRow(
            icon: FLucideIcons.bellRing,
            label: 'ntfy',
            valueWidget: settings == null
                ? Text('…', style: TextStyle(fontSize: 14, color: t.ink3))
                : Row(
                    children: [
                      StatusBadge(
                        label: settings.ntfyConfigured ? '已配置' : '未配置',
                        icon: settings.ntfyConfigured
                            ? FLucideIcons.check
                            : FLucideIcons.circleDashed,
                        tone: settings.ntfyConfigured
                            ? BadgeTone.good
                            : BadgeTone.muted,
                      ),
                      if (!settings.ntfyConfigured) ...[
                        const SizedBox(width: 6),
                        const Tooltip(
                          message: '在服务器环境变量里设置 NTFY_URL（私有 ntfy 再加 NTFY_TOKEN），重启服务后生效',
                          child: Icon(FLucideIcons.info, size: 15),
                        ),
                      ],
                    ],
                  ),
          ),
          Align(
            alignment: Alignment.centerRight,
            child: FButton(
              onPress: () async {
                final ok = await showConfirm(
                  context,
                  title: '更换服务器',
                  message: '本机令牌会被清除，需要重新输入服务器地址和访问密码。',
                  confirmLabel: '更换',
                  confirmIcon: FLucideIcons.server,
                );
                if (ok) await ref.read(authProvider.notifier).resetServer();
              },
              variant: FButtonVariant.ghost,
              size: FButtonSizeVariant.sm,
              mainAxisSize: MainAxisSize.min,
              prefix: const Icon(FLucideIcons.arrowLeftRight),
              child: const Text('更换服务器'),
            ),
          ),
        ],
      ),
    );
  }
}

// ---------- 偏好 ----------

const _noConversion = '__none__';

class PreferencesPanel extends ConsumerWidget {
  const PreferencesPanel({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final settings = ref.watch(settingsProvider);
    return AsyncView<AppSettings>(
      value: settings,
      onRetry: () => ref.invalidate(settingsProvider),
      skeleton: () => _body(
        context,
        ref,
        const AppSettings(
          timeZone: 'Asia/Shanghai',
          balanceStaleDays: 30,
          ntfyConfigured: false,
        ),
      ),
      data: (s) => _body(context, ref, s),
    );
  }

  Widget _body(BuildContext context, WidgetRef ref, AppSettings s) => Panel(
    padding: const EdgeInsets.fromLTRB(16, 6, 8, 6),
    child: Column(
      children: [
        PropertyRow(icon: FLucideIcons.globe, label: '时区', value: s.timeZone),
        PropertyRow(
          icon: FLucideIcons.arrowLeftRight,
          label: '展示币种',
          value: s.displayCurrency ?? '不换算',
        ),
        PropertyRow(
          icon: FLucideIcons.hourglass,
          label: '余额过期',
          value: '${s.balanceStaleDays} 天未更新',
        ),
        Align(
          alignment: Alignment.centerRight,
          child: FButton(
            onPress: () => showPreferencesEditor(context, ref, s),
            variant: FButtonVariant.ghost,
            size: FButtonSizeVariant.sm,
            mainAxisSize: MainAxisSize.min,
            prefix: const Icon(FLucideIcons.pencil),
            child: const Text('修改'),
          ),
        ),
      ],
    ),
  );
}

Future<bool> showPreferencesEditor(
  BuildContext context,
  WidgetRef ref,
  AppSettings s,
) => showRecordForm(
  context: context,
  ref: ref,
  title: '偏好',
  icon: FLucideIcons.slidersHorizontal,
  initial: {
    'time_zone': s.timeZone,
    'display_currency': s.displayCurrency ?? _noConversion,
    'balance_stale_days': s.balanceStaleDays,
  },
  fields: (context, d) => FieldColumn(
    children: [
      TextFieldX(
        label: '时区',
        value: d.get<String>('time_zone'),
        hint: 'Asia/Shanghai',
        error: d.error('time_zone'),
        onChanged: (v) => d.set('time_zone', v),
      ),
      RefSelect(
        label: '展示币种',
        options: {
          '不换算': _noConversion,
          for (final c in commonCurrencies) c: c,
          if (s.displayCurrency != null &&
              !commonCurrencies.contains(s.displayCurrency))
            s.displayCurrency!: s.displayCurrency!,
        },
        value: d.get<String>('display_currency'),
        clearable: false,
        error: d.error('display_currency'),
        onChanged: (v) => d.set('display_currency', v),
      ),
      IntField(
        label: '余额过期天数',
        value: d.get<int>('balance_stale_days'),
        min: 1,
        error: d.error('balance_stale_days'),
        onChanged: (v) => d.set('balance_stale_days', v),
      ),
    ],
  ),
  submit: (d) async {
    final currency = d.get<String>('display_currency');
    // 只提交改动过的设置项
    final patch = changedFields(
      {
        'time_zone': s.timeZone,
        'display_currency': s.displayCurrency,
        'balance_stale_days': s.balanceStaleDays,
      },
      {
        'time_zone': d.get<String>('time_zone') ?? '',
        'display_currency': currency == _noConversion ? null : currency,
        if (d.get<int>('balance_stale_days') != null)
          'balance_stale_days': d.get<int>('balance_stale_days'),
      },
    );
    if (patch.isNotEmpty) {
      await ref.read(requireApiProvider).updateSettings(patch);
    }
  },
);

// ---------- 外观 ----------

class ThemePicker extends ConsumerWidget {
  const ThemePicker({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final mode = ref.watch(themeModeProvider);
    return SegmentTabs<ThemeMode>(
      items: const [
        SegmentItem(ThemeMode.system, '跟随系统', FLucideIcons.sunMoon),
        SegmentItem(ThemeMode.light, '亮色', FLucideIcons.sun),
        SegmentItem(ThemeMode.dark, '暗色', FLucideIcons.moon),
      ],
      value: mode,
      onChanged: (m) => ref.read(themeModeProvider.notifier).set(m),
    );
  }
}

// ---------- 设备 ----------

IconData platformIcon(String platform) => switch (platform) {
  'android' => FLucideIcons.smartphone,
  'windows' => FLucideIcons.monitor,
  _ => FLucideIcons.laptop,
};

class DevicesList extends ConsumerWidget {
  const DevicesList({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final devices = ref.watch(appDevicesProvider);
    final currentId = ref.watch(authProvider).value?.deviceId;
    return AsyncView<List<AppDevice>>(
      value: devices,
      onRetry: () => ref.invalidate(appDevicesProvider),
      skeleton: () => Column(
        children: [
          for (var i = 0; i < 2; i++)
            const Padding(
              padding: EdgeInsets.only(bottom: 8),
              child: LibCard(
                leading: IconTile(FLucideIcons.monitor, size: 32),
                title: '设备名称',
                subtitle: '最近使用 2026-11-03',
              ),
            ),
        ],
      ),
      data: (all) {
        final active =
            [
              for (final d in all)
                if (!d.revoked) d,
            ]..sort(
              (a, b) =>
                  (a.id == currentId ? 0 : 1) - (b.id == currentId ? 0 : 1),
            );
        final revoked = [
          for (final d in all)
            if (d.revoked) d,
        ];
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final d in active)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: LibCard(
                  leading: IconTile(platformIcon(d.platform), size: 32),
                  title: d.name,
                  subtitle:
                      '${platformLabels[d.platform] ?? d.platform}　最近使用 ${_when(d.lastUsedAt)}',
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (d.id == currentId)
                        const StatusBadge(
                          label: '本机',
                          icon: FLucideIcons.mapPin,
                          tone: BadgeTone.good,
                        ),
                      RowIconButton(
                        icon: FLucideIcons.ban,
                        tooltip: d.id == currentId ? '吊销并退出' : '吊销',
                        onPress: () => revokeDevice(
                          context,
                          ref,
                          d,
                          current: d.id == currentId,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            if (revoked.isNotEmpty) _RevokedFold(devices: revoked),
          ],
        );
      },
    );
  }
}

class _RevokedFold extends StatefulWidget {
  const _RevokedFold({required this.devices});

  final List<AppDevice> devices;

  @override
  State<_RevokedFold> createState() => _RevokedFoldState();
}

class _RevokedFoldState extends State<_RevokedFold> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: FButton(
            onPress: () => setState(() => _open = !_open),
            variant: FButtonVariant.ghost,
            size: FButtonSizeVariant.sm,
            mainAxisSize: MainAxisSize.min,
            prefix: AnimatedRotation(
              turns: _open ? 0.25 : 0,
              duration: m.fast,
              child: const Icon(FLucideIcons.chevronRight),
            ),
            child: Text('已吊销 ${widget.devices.length} 台'),
          ),
        ),
        AnimatedSize(
          duration: m.base,
          curve: Motion.standard,
          alignment: Alignment.topCenter,
          child: !_open
              ? const SizedBox(width: double.infinity)
              : Column(
                  children: [
                    for (final d in widget.devices)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: LibCard(
                          leading: IconTile(platformIcon(d.platform), size: 32),
                          title: d.name,
                          subtitle: '吊销于 ${_when(d.revokedAt)}',
                          muted: true,
                          trailing: Icon(
                            FLucideIcons.ban,
                            size: 15,
                            color: t.ink3,
                          ),
                        ),
                      ),
                  ],
                ),
        ),
      ],
    );
  }
}

Future<void> revokeDevice(
  BuildContext context,
  WidgetRef ref,
  AppDevice d, {
  required bool current,
}) async {
  final ok = await showConfirm(
    context,
    title: current ? '吊销本机并退出' : '吊销"${d.name}"',
    message: current ? '本机需要重新输入访问密码才能使用。' : '这台设备会立即失去访问权限。',
    confirmLabel: '吊销',
    confirmIcon: FLucideIcons.ban,
    destructive: true,
  );
  if (!ok || !context.mounted) return;
  if (current) {
    await ref.read(authProvider.notifier).signOut();
    return;
  }
  final done = await runWrite(
    context,
    () => ref.read(requireApiProvider).revokeAppDevice(d.id),
    success: '已吊销',
  );
  if (done != null) ref.refreshTessera();
}

// ---------- MCP 令牌 ----------

class TokensList extends ConsumerWidget {
  const TokensList({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tokens = ref.watch(accessTokensProvider);
    return AsyncView<List<AccessToken>>(
      value: tokens,
      onRetry: () => ref.invalidate(accessTokensProvider),
      data: (all) {
        final active = [
          for (final x in all)
            if (!x.revoked) x,
        ];
        final revoked = [
          for (final x in all)
            if (x.revoked) x,
        ];
        if (all.isEmpty) {
          return LibCard(
            leading: const IconTile(FLucideIcons.keyRound, size: 32),
            title: '还没有 MCP 令牌',
            trailing: FButton(
              onPress: () => createToken(context, ref),
              variant: FButtonVariant.outline,
              size: FButtonSizeVariant.sm,
              mainAxisSize: MainAxisSize.min,
              prefix: const Icon(FLucideIcons.plus),
              child: const Text('新建'),
            ),
          );
        }
        Widget card(AccessToken x) => Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: LibCard(
            leading: IconTile(
              x.scope == 'write' ? FLucideIcons.keyRound : FLucideIcons.eye,
              size: 32,
            ),
            title: x.name,
            subtitle: x.revoked
                ? '吊销于 ${_when(x.revokedAt)}'
                : '最近使用 ${_when(x.lastUsedAt)}',
            muted: x.revoked,
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                StatusBadge(
                  label: label('token_scope', x.scope),
                  icon: x.scope == 'write'
                      ? FLucideIcons.pencil
                      : FLucideIcons.eye,
                  tone: x.scope == 'write' ? BadgeTone.warn : BadgeTone.neutral,
                ),
                if (!x.revoked)
                  RowIconButton(
                    icon: FLucideIcons.ban,
                    tooltip: '吊销',
                    onPress: () => revokeToken(context, ref, x),
                  ),
              ],
            ),
          ),
        );
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final x in active) card(x),
            for (final x in revoked) card(x),
          ],
        );
      },
    );
  }
}

/// 新建 MCP 令牌：成功后弹出明文，只显示这一次。
Future<void> createToken(BuildContext context, WidgetRef ref) async {
  AccessToken? created;
  final ok = await showRecordForm(
    context: context,
    ref: ref,
    title: '新建 MCP 令牌',
    icon: FLucideIcons.keyRound,
    initial: const {'scope': 'read'},
    submitLabel: '创建',
    submitIcon: FLucideIcons.keyRound,
    success: null,
    fields: (context, d) => FieldColumn(
      children: [
        TextFieldX(
          label: '名称',
          value: d.get<String>('name'),
          hint: '如 Claude Code（笔记本）',
          autofocus: true,
          error: d.error('name'),
          onChanged: (v) => d.set('name', v),
        ),
        EnumSelect(
          group: 'token_scope',
          label: '权限',
          value: d.get<String>('scope'),
          error: d.error('scope'),
          onChanged: (v) => d.set('scope', v),
        ),
      ],
    ),
    submit: (d) async {
      created = await ref
          .read(requireApiProvider)
          .createAccessToken(
            name: d.get<String>('name') ?? '',
            scope: d.get<String>('scope') ?? 'read',
          );
    },
  );
  final token = created?.token;
  if (!ok || token == null || !context.mounted) return;
  await showTokenOnce(context, name: created!.name, token: token);
}

/// 只显示一次的明文令牌：可复制；关闭后不再显示。
Future<void> showTokenOnce(
  BuildContext context, {
  required String name,
  required String token,
}) => showAdaptiveSheet<void>(
  context: context,
  title: '令牌已创建',
  icon: FLucideIcons.keyRound,
  dismissible: false,
  builder: (ctx) {
    final t = TesseraTokens.of(ctx);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '$name　只显示这一次，请现在复制。',
          style: TextStyle(fontSize: 14, color: t.ink2),
        ),
        const SizedBox(height: 12),
        Container(
          key: const ValueKey('token-plaintext'),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: t.sunk,
            borderRadius: BorderRadius.circular(TesseraTokens.controlRadius),
            border: Border.all(color: t.line),
          ),
          child: SelectableText(
            token,
            style: TextStyle(
              fontSize: 14,
              color: t.ink,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ),
      ],
    );
  },
  actions: (ctx) => [
    FButton(
      onPress: () async {
        await Clipboard.setData(ClipboardData(text: token));
        if (ctx.mounted) showSuccess(ctx, '已复制', icon: FLucideIcons.copy);
      },
      variant: FButtonVariant.outline,
      mainAxisSize: MainAxisSize.min,
      prefix: const Icon(FLucideIcons.copy),
      child: const Text('复制'),
    ),
    FButton(
      onPress: () => Navigator.of(ctx).pop(),
      mainAxisSize: MainAxisSize.min,
      prefix: const Icon(FLucideIcons.check),
      child: const Text('完成'),
    ),
  ],
);

Future<void> revokeToken(
  BuildContext context,
  WidgetRef ref,
  AccessToken x,
) async {
  final ok = await showConfirm(
    context,
    title: '吊销"${x.name}"',
    message: '使用这个令牌的 Agent 会立即失去访问权限。',
    confirmLabel: '吊销',
    confirmIcon: FLucideIcons.ban,
    destructive: true,
  );
  if (!ok || !context.mounted) return;
  final done = await runWrite(
    context,
    () => ref.read(requireApiProvider).revokeAccessToken(x.id),
    success: '已吊销',
  );
  if (done != null) ref.refreshTessera();
}

// ---------- 提醒规则 ----------

IconData reminderEventIcon(String event) => switch (event) {
  'charge' => FLucideIcons.creditCard,
  'expiry' => FLucideIcons.calendarX,
  'claim_deadline' => FLucideIcons.gift,
  'activation_deadline' => FLucideIcons.power,
  'cancel_deadline' => FLucideIcons.circleSlash,
  'credit_expiry' => FLucideIcons.coins,
  _ => FLucideIcons.bell,
};

class RulesList extends ConsumerWidget {
  const RulesList({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rules = ref.watch(globalReminderRulesProvider);
    return AsyncView<List<ReminderRule>>(
      value: rules,
      onRetry: () => ref.invalidate(globalReminderRulesProvider),
      data: (all) {
        if (all.isEmpty) {
          return LibCard(
            leading: const IconTile(FLucideIcons.bell, size: 32),
            title: '还没有提醒规则',
            trailing: FButton(
              onPress: () => showRuleEditor(context, ref),
              variant: FButtonVariant.outline,
              size: FButtonSizeVariant.sm,
              mainAxisSize: MainAxisSize.min,
              prefix: const Icon(FLucideIcons.plus),
              child: const Text('新建'),
            ),
          );
        }
        final sorted = [...all]
          ..sort((a, b) {
            final e = a.eventType.compareTo(b.eventType);
            return e != 0 ? e : b.leadDays.compareTo(a.leadDays);
          });
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final r in sorted)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: LibCard(
                  leading: IconTile(reminderEventIcon(r.eventType), size: 32),
                  title: label('reminder_event', r.eventType),
                  subtitle:
                      '${r.leadDays == 0 ? '当天' : '提前 ${r.leadDays} 天'}　${label('reminder_channel', r.channel)}',
                  muted: !r.enabled,
                  onTap: () => showRuleEditor(context, ref, rule: r),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Tooltip(
                        message: r.enabled ? '停用' : '启用',
                        child: FSwitch(
                          value: r.enabled,
                          onChange: (v) => toggleRule(context, ref, r, v),
                        ),
                      ),
                      RowIconButton(
                        icon: FLucideIcons.trash2,
                        tooltip: '删除',
                        onPress: () => deleteRule(context, ref, r),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

Future<bool> showRuleEditor(
  BuildContext context,
  WidgetRef ref, {
  ReminderRule? rule,
}) {
  final editing = rule != null;
  return showRecordForm(
    context: context,
    ref: ref,
    title: editing ? '编辑提醒规则' : '新建提醒规则',
    icon: FLucideIcons.bell,
    initial: {
      'event_type': rule?.eventType ?? 'charge',
      'lead_days': rule?.leadDays ?? 3,
      'channel': rule?.channel ?? 'in_app',
      'enabled': rule?.enabled ?? true,
    },
    success: editing ? '已保存' : '已新建规则',
    fields: (context, d) => FieldColumn(
      children: [
        EnumSelect(
          group: 'reminder_event',
          label: fieldLabel('event_type'),
          value: d.get<String>('event_type'),
          error: d.error('event_type'),
          onChanged: (v) => d.set('event_type', v),
        ),
        IntField(
          label: fieldLabel('lead_days'),
          value: d.get<int>('lead_days'),
          hint: '0 表示当天',
          error: d.error('lead_days'),
          onChanged: (v) => d.set('lead_days', v),
        ),
        EnumSelect(
          group: 'reminder_channel',
          label: fieldLabel('channel'),
          value: d.get<String>('channel'),
          error: d.error('channel'),
          onChanged: (v) => d.set('channel', v),
        ),
        SwitchField(
          label: fieldLabel('enabled'),
          value: d.get<bool>('enabled') ?? true,
          onChanged: (v) => d.set('enabled', v),
        ),
      ],
    ),
    submit: (d) async {
      final api = ref.read(requireApiProvider);
      final data = <String, dynamic>{
        'event_type': d.get<String>('event_type') ?? 'charge',
        'lead_days': d.get<int>('lead_days') ?? 0,
        'channel': d.get<String>('channel') ?? 'in_app',
        'enabled': d.get<bool>('enabled') ?? true,
      };
      if (rule == null) {
        await api.createRecord(
          RecordType.reminderRules,
          data,
          idempotencyKey: d.idempotencyKey,
        );
      } else {
        // 只提交改动过的字段，不对没动的空字段发显式 null
        final patch = changedFields(rule.raw, data);
        if (patch.isNotEmpty) {
          await api.updateRecord(
            RecordType.reminderRules,
            rule.id,
            version: rule.version,
            data: patch,
          );
        }
      }
    },
  );
}

Future<void> toggleRule(
  BuildContext context,
  WidgetRef ref,
  ReminderRule r,
  bool enabled,
) async {
  final done = await runWrite(
    context,
    () => ref
        .read(requireApiProvider)
        .updateRecord(
          RecordType.reminderRules,
          r.id,
          version: r.version,
          data: {'enabled': enabled},
        ),
    success: enabled ? '已启用' : '已停用',
    onConflictRefresh: ref.refreshTessera,
  );
  if (done != null) ref.refreshTessera();
}

Future<void> deleteRule(
  BuildContext context,
  WidgetRef ref,
  ReminderRule r,
) async {
  final ok = await showConfirm(
    context,
    title: '删除规则"${label('reminder_event', r.eventType)} 提前 ${r.leadDays} 天"',
    message: '还没发送的相关提醒会被取消。',
    confirmLabel: '删除',
    confirmIcon: FLucideIcons.trash2,
    destructive: true,
  );
  if (!ok || !context.mounted) return;
  await runDelete(
    context,
    ref,
    type: RecordType.reminderRules,
    id: r.id,
    version: r.version,
    mode: DeleteMode.delete,
    success: '已删除',
  );
}

// ---------- 备份与导出 ----------

class BackupPanel extends ConsumerStatefulWidget {
  const BackupPanel({super.key});

  @override
  ConsumerState<BackupPanel> createState() => _BackupPanelState();
}

class _BackupPanelState extends ConsumerState<BackupPanel> {
  bool _exporting = false;
  bool _backingUp = false;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    Widget row({
      required IconData icon,
      required String title,
      required String detail,
      required String action,
      required IconData actionIcon,
      required bool busy,
      required VoidCallback onPress,
    }) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          IconTile(icon, size: 32),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    color: t.ink,
                  ),
                ),
                Text(detail, style: TextStyle(fontSize: 12.5, color: t.ink2)),
              ],
            ),
          ),
          FButton(
            onPress: busy ? null : onPress,
            variant: FButtonVariant.outline,
            size: FButtonSizeVariant.sm,
            mainAxisSize: MainAxisSize.min,
            prefix: Icon(actionIcon),
            child: Text(action),
          ),
        ],
      ),
    );

    return Panel(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      child: Column(
        children: [
          row(
            icon: FLucideIcons.fileJson,
            title: '导出 JSON',
            detail: Platform.isWindows ? '保存到"下载"文件夹' : '复制到剪贴板',
            action: '导出',
            actionIcon: FLucideIcons.download,
            busy: _exporting,
            onPress: _export,
          ),
          Divider(height: 1, color: t.line),
          row(
            icon: FLucideIcons.databaseBackup,
            title: '在线备份',
            detail: '在服务器数据目录生成备份文件',
            action: '备份',
            actionIcon: FLucideIcons.hardDriveDownload,
            busy: _backingUp,
            onPress: _backup,
          ),
        ],
      ),
    );
  }

  Future<void> _export() async {
    setState(() => _exporting = true);
    try {
      final json = await ref.read(requireApiProvider).exportJson();
      if (!mounted) return;
      if (Platform.isWindows) {
        // 系统"另存为"对话框；file_selector 的保存位置只支持桌面平台
        final location = await getSaveLocation(
          suggestedName: exportFileName(DateTime.now()),
          initialDirectory: defaultExportDirectory().path,
          acceptedTypeGroups: const [
            XTypeGroup(label: 'JSON', extensions: ['json']),
          ],
          confirmButtonText: '保存',
        );
        if (location == null || !mounted) return; // 用户取消
        final file = await writeExport(json, location.path);
        if (!mounted) return;
        await _showSaved(file);
      } else {
        await Clipboard.setData(ClipboardData(text: json));
        if (!mounted) return;
        showSuccess(
          context,
          '已复制导出数据（${(json.length / 1024).toStringAsFixed(1)} KB）',
          icon: FLucideIcons.copy,
        );
      }
    } on ApiException catch (e) {
      if (mounted) showFailure(context, e);
    } on FileSystemException catch (e) {
      if (mounted) {
        showFailure(
          context,
          ApiException(code: 'unexpected', message: '保存失败：${e.message}'),
        );
      }
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  Future<void> _showSaved(File file) => showAdaptiveSheet<void>(
    context: context,
    title: '已导出',
    icon: FLucideIcons.fileJson,
    builder: (ctx) => SelectableText(
      file.path,
      style: TextStyle(fontSize: 14, color: TesseraTokens.of(ctx).ink),
    ),
    actions: (ctx) => [
      FButton(
        onPress: () => launchUrl(Uri.directory(file.parent.path)),
        variant: FButtonVariant.outline,
        mainAxisSize: MainAxisSize.min,
        prefix: const Icon(FLucideIcons.folderOpen),
        child: const Text('打开文件夹'),
      ),
      FButton(
        onPress: () => Navigator.of(ctx).pop(),
        mainAxisSize: MainAxisSize.min,
        prefix: const Icon(FLucideIcons.check),
        child: const Text('完成'),
      ),
    ],
  );

  Future<void> _backup() async {
    setState(() => _backingUp = true);
    final result = await runWrite(
      context,
      () => ref.read(requireApiProvider).backup(),
    );
    if (!mounted) return;
    setState(() => _backingUp = false);
    if (result == null) return;
    await showAdaptiveSheet<void>(
      context: context,
      title: '已备份',
      icon: FLucideIcons.databaseBackup,
      builder: (ctx) {
        final t = TesseraTokens.of(ctx);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SelectableText(
              result.file,
              style: TextStyle(fontSize: 14, color: t.ink),
            ),
            if (result.note != null) ...[
              const SizedBox(height: 8),
              Text(result.note!, style: TextStyle(fontSize: 13, color: t.ink2)),
            ],
          ],
        );
      },
      actions: (ctx) => [
        FButton(
          onPress: () => Navigator.of(ctx).pop(),
          mainAxisSize: MainAxisSize.min,
          prefix: const Icon(FLucideIcons.check),
          child: const Text('完成'),
        ),
      ],
    );
  }
}

/// 导出文件的建议文件名，带时间。
String exportFileName(DateTime now) {
  String two(int v) => v.toString().padLeft(2, '0');
  return 'tessera-export-${now.year}${two(now.month)}${two(now.day)}-${two(now.hour)}${two(now.minute)}${two(now.second)}.json';
}

/// "另存为"对话框的初始目录：用户"下载"文件夹，没有时退到临时目录。
Directory defaultExportDirectory() {
  final home =
      Platform.environment['USERPROFILE'] ?? Platform.environment['HOME'];
  final downloads = home == null
      ? null
      : Directory('$home${Platform.pathSeparator}Downloads');
  return downloads != null && downloads.existsSync()
      ? downloads
      : Directory.systemTemp;
}

/// 把导出 JSON 写到用户选定的路径；没写扩展名时补上 `.json`。
Future<File> writeExport(String json, String path) async {
  final target = path.toLowerCase().endsWith('.json') ? path : '$path.json';
  final file = File(target);
  await file.writeAsString(json);
  return file;
}

/// 不弹对话框，直接保存到指定目录（默认"下载"文件夹），文件名带时间。
Future<File> saveExport(String json, {Directory? directory}) => writeExport(
  json,
  '${(directory ?? defaultExportDirectory()).path}${Platform.pathSeparator}${exportFileName(DateTime.now())}',
);

// ---------- 退出 ----------

class SignOutButton extends ConsumerWidget {
  const SignOutButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => FButton(
    onPress: () async {
      final ok = await showConfirm(
        context,
        title: '退出登录',
        message: '本机设备令牌会被吊销，之后需要重新输入访问密码。',
        confirmLabel: '退出',
        confirmIcon: FLucideIcons.logOut,
        destructive: true,
      );
      if (ok) await ref.read(authProvider.notifier).signOut();
    },
    variant: FButtonVariant.outline,
    prefix: const Icon(FLucideIcons.logOut),
    child: const Text('退出登录'),
  );
}
