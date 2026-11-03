import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/providers.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/tokens.dart';
import '../../widgets/section.dart';
import '../library/library_page.dart';
import 'settings_widgets.dart';

/// 桌面"设置"（两栏分区，列表直接内嵌）/ 手机"我的"（资料、管理为入口）。
class SettingsPage extends StatelessWidget {
  const SettingsPage({super.key});

  @override
  Widget build(BuildContext context) => PageFrame(
    child: isDesktopLayout(context) ? const _Desktop() : const _Phone(),
  );
}

Widget _addButton(String label, VoidCallback onPress) => FButton(
  onPress: onPress,
  variant: FButtonVariant.outline,
  size: FButtonSizeVariant.sm,
  mainAxisSize: MainAxisSize.min,
  prefix: const Icon(FLucideIcons.plus),
  child: Text(label),
);

class _Desktop extends ConsumerWidget {
  const _Desktop();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    Widget column(List<Widget> children) => SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(0, 20, 0, 32),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: column(const [
              Section(
                title: '连接',
                icon: FLucideIcons.server,
                child: ConnectionPanel(),
              ),
              Section(
                title: '偏好',
                icon: FLucideIcons.slidersHorizontal,
                child: PreferencesPanel(),
              ),
              Section(
                title: '外观',
                icon: FLucideIcons.sunMoon,
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: ThemePicker(),
                ),
              ),
              Section(
                title: '备份与导出',
                icon: FLucideIcons.databaseBackup,
                child: BackupPanel(),
              ),
              SizedBox(height: 8),
              Align(alignment: Alignment.centerLeft, child: SignOutButton()),
            ]),
          ),
          const SizedBox(width: 24),
          Expanded(
            child: column([
              const Section(
                title: '设备',
                icon: FLucideIcons.monitorSmartphone,
                child: DevicesList(),
              ),
              Section(
                title: 'MCP 令牌',
                icon: FLucideIcons.keyRound,
                trailing: _addButton('新建令牌', () => createToken(context, ref)),
                child: const TokensList(),
              ),
              Section(
                title: '提醒规则',
                icon: FLucideIcons.bell,
                trailing: _addButton(
                  '新建规则',
                  () => showRuleEditor(context, ref),
                ),
                child: const RulesList(),
              ),
            ]),
          ),
        ],
      ),
    );
  }
}

class _Phone extends ConsumerWidget {
  const _Phone();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final devices = ref.watch(appDevicesProvider).value;
    final tokens = ref.watch(accessTokensProvider).value;
    final rules = ref.watch(globalReminderRulesProvider).value;
    Widget? count(int? n) => n == null ? null : _Count(n);

    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Section(
            title: '连接',
            icon: FLucideIcons.server,
            child: ConnectionPanel(),
          ),
          const Section(
            title: '资料',
            icon: FLucideIcons.library,
            child: LibraryLinks(),
          ),
          Section(
            title: '管理',
            icon: FLucideIcons.settings,
            child: LinkList(
              items: [
                LinkItemData(
                  FLucideIcons.bell,
                  '提醒规则',
                  '/settings/reminders',
                  trailing: count(rules?.length),
                ),
                LinkItemData(
                  FLucideIcons.keyRound,
                  'MCP 令牌',
                  '/settings/tokens',
                  trailing: count(tokens?.where((x) => !x.revoked).length),
                ),
                LinkItemData(
                  FLucideIcons.monitorSmartphone,
                  '设备',
                  '/settings/devices',
                  trailing: count(devices?.where((d) => !d.revoked).length),
                ),
                const LinkItemData(
                  FLucideIcons.databaseBackup,
                  '备份与导出',
                  '/settings/backup',
                ),
              ],
            ),
          ),
          const Section(
            title: '偏好',
            icon: FLucideIcons.slidersHorizontal,
            child: PreferencesPanel(),
          ),
          const Section(
            title: '外观',
            icon: FLucideIcons.sunMoon,
            child: Align(alignment: Alignment.centerLeft, child: ThemePicker()),
          ),
          const SizedBox(height: 8),
          const SignOutButton(),
        ],
      ),
    );
  }
}

class _Count extends StatelessWidget {
  const _Count(this.n);

  final int n;

  @override
  Widget build(BuildContext context) => Text(
    '$n',
    style: TextStyle(fontSize: 13, color: TesseraTokens.of(context).ink3),
  );
}
