import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

/// 导航目标。手机 4 项，桌面 5 项（"我的"在桌面上拆为"资料"和"设置"）。
class Destination {
  const Destination(this.path, this.label, this.icon, {this.covers = const []});

  final String path;
  final String label;
  final IconData icon;

  /// 也算作本项选中的其他路径前缀（手机"我的"包含资料和设置子页）。
  final List<String> covers;

  bool matches(String location) =>
      [path, ...covers].any((p) => location == p || location.startsWith('$p/'));
}

const phoneDestinations = [
  Destination('/upcoming', '近期', FLucideIcons.calendarClock),
  Destination('/subscriptions', '订阅', FLucideIcons.ticket),
  Destination('/spending', '花费', FLucideIcons.chartPie),
  Destination(
    '/me',
    '我的',
    FLucideIcons.user,
    covers: ['/library', '/settings'],
  ),
];

const desktopDestinations = [
  Destination('/upcoming', '近期', FLucideIcons.calendarClock),
  Destination('/subscriptions', '订阅', FLucideIcons.ticket),
  Destination('/spending', '花费', FLucideIcons.chartPie),
  Destination('/library', '资料', FLucideIcons.library),
  Destination('/settings', '设置', FLucideIcons.settings, covers: ['/me']),
];

int destinationIndex(List<Destination> list, String location) =>
    list.indexWhere((d) => d.matches(location));

/// 是否是导航顶层页（手机上只有顶层页显示底部导航和新建按钮）。
bool isTopLevel(String location) =>
    location.split('/').where((s) => s.isNotEmpty).length <= 1;

/// 上一级路径：`/subscriptions/abc/edit` → `/subscriptions/abc`。
String parentLocation(String location) {
  final parts = location.split('/').where((s) => s.isNotEmpty).toList();
  if (parts.length <= 1) return '/upcoming';
  return '/${parts.sublist(0, parts.length - 1).join('/')}';
}

/// 各路由的标题（桌面顶栏、手机子页标题栏）。
String routeTitle(String location) {
  final p = location.split('/').where((s) => s.isNotEmpty).toList();
  if (p.isEmpty) return '';
  switch (p.first) {
    case 'upcoming':
      return '近期';
    case 'subscriptions':
      if (p.length == 1) return '订阅';
      if (p[1] == 'new') return '新建订阅';
      return p.length >= 3 && p[2] == 'edit' ? '编辑订阅' : '订阅详情';
    case 'spending':
      return '花费';
    case 'library':
      if (p.length == 1) return '资料';
      return switch (p[1]) {
        'services' => p.length >= 3 ? '服务详情' : '服务',
        'accounts' => '账号',
        'taxonomy' => '分类与标签',
        'rates' => '汇率',
        _ => '资料',
      };
    case 'me':
      return '我的';
    case 'settings':
      if (p.length == 1) return '设置';
      return switch (p[1]) {
        'devices' => '设备',
        'tokens' => 'MCP 令牌',
        'reminders' => '提醒规则',
        'backup' => '备份与导出',
        _ => '设置',
      };
    case 'search':
      return '搜索';
  }
  return '';
}
