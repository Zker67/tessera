import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/motion.dart';
import '../../theme/tokens.dart';
import '../../widgets/section.dart';
import 'accounts_page.dart';
import 'exchange_rates_page.dart';
import 'library_widgets.dart';
import 'services_page.dart';
import 'taxonomy_page.dart';

enum LibraryTab { services, accounts, taxonomy, rates }

const _tabs = [
  SegmentItem(LibraryTab.services, '服务', FLucideIcons.package),
  SegmentItem(LibraryTab.accounts, '账号', FLucideIcons.userRound),
  SegmentItem(LibraryTab.taxonomy, '分类与标签', FLucideIcons.tags),
  SegmentItem(LibraryTab.rates, '汇率', FLucideIcons.coins),
];

/// `/library`：桌面为页签（服务、账号、分类与标签、汇率）；手机为入口列表（"我的"里也用）。
class LibraryPage extends StatefulWidget {
  const LibraryPage({super.key});

  @override
  State<LibraryPage> createState() => _LibraryPageState();
}

class _LibraryPageState extends State<LibraryPage> {
  LibraryTab _tab = LibraryTab.services;

  @override
  Widget build(BuildContext context) {
    if (!isDesktopLayout(context)) {
      return const PageFrame(
        child: SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(16, 4, 16, 32),
          child: LibraryLinks(),
        ),
      );
    }
    final view = switch (_tab) {
      LibraryTab.services => const ServicesView(),
      LibraryTab.accounts => const AccountsView(),
      LibraryTab.taxonomy => const TaxonomyView(),
      LibraryTab.rates => const ExchangeRatesView(),
    };
    return PageFrame(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
            child: Align(
              alignment: Alignment.centerLeft,
              child: SegmentTabs<LibraryTab>(
                items: _tabs,
                value: _tab,
                onChanged: (v) => setState(() => _tab = v),
              ),
            ),
          ),
          Expanded(
            child: FadeSwitch(
              rise: 6,
              child: KeyedSubtree(key: ValueKey(_tab), child: view),
            ),
          ),
        ],
      ),
    );
  }
}

class LibraryLinks extends StatelessWidget {
  const LibraryLinks({super.key});

  @override
  Widget build(BuildContext context) => const LinkList(
    items: [
      LinkItemData(FLucideIcons.package, '服务', '/library/services'),
      LinkItemData(FLucideIcons.userRound, '账号', '/library/accounts'),
      LinkItemData(FLucideIcons.tags, '分类与标签', '/library/taxonomy'),
      LinkItemData(FLucideIcons.coins, '汇率', '/library/rates'),
    ],
  );
}

class LinkItemData {
  const LinkItemData(this.icon, this.label, this.path, {this.trailing});

  final IconData icon;
  final String label;
  final String path;

  /// 名称右侧的补充信息（如数量、状态）。
  final Widget? trailing;
}

/// 一组跳转行：图标 + 名称 + 右箭头，放在一个面板里。
class LinkList extends StatelessWidget {
  const LinkList({super.key, required this.items});

  final List<LinkItemData> items;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Panel(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) Divider(height: 1, color: t.line, indent: 48),
            FItem(
              prefix: Icon(items[i].icon),
              title: Text(items[i].label),
              suffix: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  ?items[i].trailing,
                  if (items[i].trailing != null) const SizedBox(width: 6),
                  const Icon(FLucideIcons.chevronRight),
                ],
              ),
              onPress: () => context.push(items[i].path),
            ),
          ],
        ],
      ),
    );
  }
}
