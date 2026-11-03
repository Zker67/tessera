import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// 本机保存的登录信息。令牌只放在系统安全存储里，不明文落盘。
class StoredAuth {
  const StoredAuth({
    this.serverUrl,
    this.token,
    this.deviceName,
    this.deviceId,
  });

  final String? serverUrl;
  final String? token;
  final String? deviceName;
  final String? deviceId;

  bool get hasServer => serverUrl != null && serverUrl!.isNotEmpty;
  bool get signedIn => hasServer && token != null && token!.isNotEmpty;
}

/// 键值存储抽象，便于测试时替换为内存实现。
abstract class AuthStore {
  Future<StoredAuth> load();
  Future<void> saveServer(String url);
  Future<void> saveSession({
    required String token,
    required String deviceName,
    required String deviceId,
  });
  Future<void> clearSession();

  /// 清除全部登录信息（服务器地址、令牌、设备），用于"更换服务器"。
  Future<void> clearAll();
}

class SecureAuthStore implements AuthStore {
  SecureAuthStore([FlutterSecureStorage? storage])
    : _s = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _s;

  static const _server = 'tessera.server_url';
  static const _token = 'tessera.token';
  static const _deviceName = 'tessera.device_name';
  static const _deviceId = 'tessera.device_id';

  @override
  Future<StoredAuth> load() async => StoredAuth(
    serverUrl: await _s.read(key: _server),
    token: await _s.read(key: _token),
    deviceName: await _s.read(key: _deviceName),
    deviceId: await _s.read(key: _deviceId),
  );

  @override
  Future<void> saveServer(String url) => _s.write(key: _server, value: url);

  @override
  Future<void> saveSession({
    required String token,
    required String deviceName,
    required String deviceId,
  }) async {
    await _s.write(key: _token, value: token);
    await _s.write(key: _deviceName, value: deviceName);
    await _s.write(key: _deviceId, value: deviceId);
  }

  @override
  Future<void> clearSession() async {
    await _s.delete(key: _token);
    await _s.delete(key: _deviceId);
  }

  @override
  Future<void> clearAll() async {
    await clearSession();
    await _s.delete(key: _server);
    await _s.delete(key: _deviceName);
  }
}

class MemoryAuthStore implements AuthStore {
  MemoryAuthStore([this._state = const StoredAuth()]);

  StoredAuth _state;

  @override
  Future<StoredAuth> load() async => _state;

  @override
  Future<void> saveServer(String url) async => _state = StoredAuth(
    serverUrl: url,
    token: _state.token,
    deviceName: _state.deviceName,
    deviceId: _state.deviceId,
  );

  @override
  Future<void> saveSession({
    required String token,
    required String deviceName,
    required String deviceId,
  }) async => _state = StoredAuth(
    serverUrl: _state.serverUrl,
    token: token,
    deviceName: deviceName,
    deviceId: deviceId,
  );

  @override
  Future<void> clearSession() async => _state = StoredAuth(
    serverUrl: _state.serverUrl,
    deviceName: _state.deviceName,
  );

  @override
  Future<void> clearAll() async => _state = const StoredAuth();
}
