import 'package:material_ui/material_ui.dart';

import '../../shell/page_frame.dart';
import 'settings_widgets.dart';

/// `/settings/devices`：已登录设备，本机置顶并标注。
class DevicesPage extends StatelessWidget {
  const DevicesPage({super.key});

  @override
  Widget build(BuildContext context) => const PageFrame(
    child: SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(16, 8, 16, 32),
      child: DevicesList(),
    ),
  );
}
