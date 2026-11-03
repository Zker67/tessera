import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/client.dart';
import 'storage.dart';

final authStoreProvider = Provider<AuthStore>((ref) => SecureAuthStore());

/// 本机平台，对应服务端 `app_devices.platform`。
String currentPlatform() {
  if (kIsWeb) return 'other';
  if (Platform.isAndroid) return 'android';
  if (Platform.isWindows) return 'windows';
  return 'other';
}

/// 默认设备名：取系统主机名，取不到时按平台命名。
String defaultDeviceName() {
  try {
    final host = Platform.localHostname;
    if (host.isNotEmpty) return host;
  } catch (_) {
    // 部分平台取不到主机名，使用下面的默认值
  }
  return currentPlatform() == 'android' ? 'Android 手机' : 'Windows 电脑';
}

class AuthController extends AsyncNotifier<StoredAuth> {
  AuthStore get _store => ref.read(authStoreProvider);

  @override
  Future<StoredAuth> build() => _store.load();

  /// 检查服务器可达且是 Tessera，然后保存地址。
  Future<void> setServer(String input) async {
    final url = normalizeServerUrl(input);
    final health = await TesseraApi(baseUrl: url).health();
    if (!health.isTessera) {
      throw StateError('该地址不是 Tessera 服务');
    }
    await _store.saveServer(url);
    state = AsyncData(await _store.load());
  }

  /// 用访问密码换取本机设备令牌。
  Future<void> signIn({
    required String password,
    required String deviceName,
  }) async {
    final current = state.value;
    final url = current?.serverUrl;
    if (url == null) throw StateError('还没有设置服务器地址');
    final result = await TesseraApi(baseUrl: url).issueAppToken(
      password: password,
      deviceName: deviceName,
      platform: currentPlatform(),
    );
    await _store.saveSession(
      token: result.token,
      deviceName: result.device.name,
      deviceId: result.device.id,
    );
    state = AsyncData(await _store.load());
  }

  /// 通知服务端吊销本机设备。服务端不可达时忽略（设备可以之后在其他端吊销）。
  ///
  /// 用自身状态构造客户端：在这里 `ref.read(apiProvider)` 会形成循环依赖
  /// （apiProvider 依赖 authProvider）。
  Future<void> _revokeThisDevice() async {
    final s = state.value;
    if (s == null || !s.signedIn) return;
    try {
      await TesseraApi(baseUrl: s.serverUrl!, token: s.token).logout();
    } catch (_) {
      // 本地仍然继续
    }
  }

  /// 主动退出：通知服务端吊销本机设备，再清除本地令牌。服务端不可达时仍清除本地令牌。
  Future<void> signOut() async {
    await _revokeThisDevice();
    await _store.clearSession();
    state = AsyncData(await _store.load());
  }

  /// 令牌失效（401）：清除令牌，保留服务器地址，回到登录。
  Future<void> handleUnauthorized() async {
    await _store.clearSession();
    state = AsyncData(await _store.load());
  }

  /// 换服务器：先通知当前服务端吊销本机设备（不可达也继续），再清除令牌和保存的服务器地址，
  /// 回到第一步。不留下没人持有、但仍然有效的设备令牌。
  Future<void> resetServer() async {
    await _revokeThisDevice();
    await _store.clearAll();
    state = AsyncData(await _store.load());
  }
}

final authProvider = AsyncNotifierProvider<AuthController, StoredAuth>(
  AuthController.new,
);

/// 已登录时的 API 客户端；未登录时为 null。
final apiProvider = Provider<TesseraApi?>((ref) {
  final auth = ref.watch(authProvider).value;
  if (auth == null || !auth.signedIn) return null;
  return TesseraApi(
    baseUrl: auth.serverUrl!,
    token: auth.token,
    onUnauthorized: () => ref.read(authProvider.notifier).handleUnauthorized(),
  );
});
