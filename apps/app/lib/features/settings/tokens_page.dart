import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../shell/page_frame.dart';
import 'settings_widgets.dart';

/// `/settings/tokens`：MCP 令牌。
class TokensPage extends ConsumerWidget {
  const TokensPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => PageFrame(
    actions: [
      FButton.icon(
        onPress: () => createToken(context, ref),
        variant: FButtonVariant.ghost,
        child: const Icon(FLucideIcons.plus),
      ),
    ],
    child: const SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(16, 8, 16, 32),
      child: TokensList(),
    ),
  );
}
