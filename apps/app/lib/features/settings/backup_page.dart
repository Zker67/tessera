import 'package:material_ui/material_ui.dart';

import '../../shell/page_frame.dart';
import 'settings_widgets.dart';

/// `/settings/backup`：导出 JSON 与在线备份。
class BackupPage extends StatelessWidget {
  const BackupPage({super.key});

  @override
  Widget build(BuildContext context) => const PageFrame(
    child: SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(16, 8, 16, 32),
      child: BackupPanel(),
    ),
  );
}
