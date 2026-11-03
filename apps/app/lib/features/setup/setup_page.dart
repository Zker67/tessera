import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/errors.dart';
import '../../auth/auth.dart';
import '../../theme/tokens.dart';

/// 首次使用：第 1 步填服务器地址，第 2 步填访问密码和设备名。
/// 已保存服务器地址但没有令牌时（例如令牌失效）直接从第 2 步开始。
class SetupPage extends ConsumerStatefulWidget {
  const SetupPage({super.key});

  @override
  ConsumerState<SetupPage> createState() => _SetupPageState();
}

class _SetupPageState extends ConsumerState<SetupPage> {
  final _server = TextEditingController();
  final _password = TextEditingController();
  final _device = TextEditingController(text: defaultDeviceName());
  bool _busy = false;
  String? _error;
  bool _editServer = false;

  @override
  void dispose() {
    _server.dispose();
    _password.dispose();
    _device.dispose();
    super.dispose();
  }

  String _messageOf(Object e) {
    if (e is ApiException) {
      if (e.code == 'network') return '无法连接服务器，检查地址和网络';
      return e.message;
    }
    if (e is StateError) return e.message;
    return '操作失败';
  }

  Future<void> _run(Future<void> Function() action) async {
    // 回车（onSubmit）不受按钮禁用的约束：保存中再提交直接忽略，避免重复换取令牌、多建设备
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
      if (mounted) setState(() => _editServer = false);
    } catch (e) {
      if (mounted) setState(() => _error = _messageOf(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final auth = ref.watch(authProvider).value;
    final hasServer = (auth?.hasServer ?? false) && !_editServer;

    final step = hasServer
        ? Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Icon(FLucideIcons.server, size: 16, color: t.ink2),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      auth!.serverUrl!,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: t.ink2, fontSize: 14),
                    ),
                  ),
                  FButton(
                    onPress: _busy
                        ? null
                        : () => setState(() {
                            _server.text = auth.serverUrl!;
                            _editServer = true;
                            _error = null;
                          }),
                    variant: FButtonVariant.ghost,
                    size: FButtonSizeVariant.sm,
                    mainAxisSize: MainAxisSize.min,
                    prefix: const Icon(FLucideIcons.pencil),
                    child: const Text('更换'),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              FTextField.password(
                control: FTextFieldControl.managed(controller: _password),
                label: const Text('访问密码'),
                autofocus: true,
                onSubmit: (_) => _signIn(),
              ),
              const SizedBox(height: 12),
              FTextField(
                control: FTextFieldControl.managed(controller: _device),
                label: const Text('设备名'),
              ),
              const SizedBox(height: 20),
              FButton(
                onPress: _busy ? null : _signIn,
                prefix: const Icon(FLucideIcons.keyRound),
                child: const Text('登录'),
              ),
            ],
          )
        : Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              FTextField(
                control: FTextFieldControl.managed(controller: _server),
                label: const Text('服务器地址'),
                hint: 'https://tessera.example.net',
                keyboardType: TextInputType.url,
                autocorrect: false,
                autofocus: true,
                onSubmit: (_) => _connect(),
              ),
              const SizedBox(height: 20),
              FButton(
                onPress: _busy ? null : _connect,
                prefix: const Icon(FLucideIcons.plug),
                child: const Text('连接'),
              ),
            ],
          );

    return FScaffold(
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 380),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Icon(FLucideIcons.ticket, color: t.ink, size: 26),
                    const SizedBox(width: 10),
                    Text(
                      'Tessera',
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.w700,
                        color: t.ink,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 28),
                step,
                if (_error != null) ...[
                  const SizedBox(height: 14),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(FLucideIcons.circleAlert, size: 16, color: t.red),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          _error!,
                          style: TextStyle(color: t.red, fontSize: 13.5),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  void _connect() {
    if (_server.text.trim().isEmpty) {
      setState(() => _error = '请填写服务器地址');
      return;
    }
    _run(() => ref.read(authProvider.notifier).setServer(_server.text));
  }

  void _signIn() {
    if (_password.text.isEmpty) {
      setState(() => _error = '请填写访问密码');
      return;
    }
    final name = _device.text.trim().isEmpty
        ? defaultDeviceName()
        : _device.text.trim();
    _run(() async {
      await ref
          .read(authProvider.notifier)
          .signIn(password: _password.text, deviceName: name);
      _password.clear();
    });
  }
}
