import 'dart:math';

import 'package:dio/dio.dart';

import 'errors.dart';
import 'json.dart';
import 'models.dart';

export 'errors.dart';
export 'models.dart';
export 'overview_api.dart';
export 'records_api.dart';
export 'reminders_api.dart';
export 'settings_api.dart';
export 'subscriptions_api.dart';

/// 规范化用户输入的服务器地址：去掉首尾空白和末尾斜杠；没写协议时补 https://。
String normalizeServerUrl(String input) {
  var url = input.trim();
  if (url.isEmpty) return url;
  if (!url.startsWith(RegExp(r'https?://', caseSensitive: false))) {
    url = 'https://$url';
  }
  while (url.endsWith('/')) {
    url = url.substring(0, url.length - 1);
  }
  return url;
}

final _random = Random.secure();

/// 新建 / 追加类写入的幂等键（UUID v4 格式）。同一次操作重试时必须复用同一个键。
String newIdempotencyKey() {
  final b = List<int>.generate(16, (_) => _random.nextInt(256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  final h = b.map((x) => x.toRadixString(16).padLeft(2, '0')).join();
  return '${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-'
      '${h.substring(16, 20)}-${h.substring(20)}';
}

/// Tessera REST 客户端（手写）。按领域拆成多个扩展：
/// [SubscriptionsApi]、[RecordsApi]、[OverviewApi]、[RemindersApi]、[SettingsApi]。
///
/// 带 App 令牌时以 `Authorization: Bearer tsa_…` 访问 `/api/*`。
/// 收到 401 时调用 [onUnauthorized]，由上层清除令牌并回到登录。
class TesseraApi {
  TesseraApi({
    required String baseUrl,
    this.token,
    this.onUnauthorized,
    Dio? dio,
  }) : _dio = dio ?? Dio() {
    _dio.options
      ..baseUrl = normalizeServerUrl(baseUrl)
      ..connectTimeout = const Duration(seconds: 10)
      ..receiveTimeout = const Duration(seconds: 30)
      ..responseType = ResponseType.json
      ..contentType = Headers.jsonContentType;
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          final t = token;
          if (t != null && t.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $t';
          }
          handler.next(options);
        },
        onError: (e, handler) {
          if (e.response?.statusCode == 401 && token != null) {
            onUnauthorized?.call();
          }
          handler.next(e);
        },
      ),
    );
  }

  final Dio _dio;
  final String? token;
  final void Function()? onUnauthorized;

  String get baseUrl => _dio.options.baseUrl;

  /// 发送请求并返回解析后的 JSON（对象或数组）。错误统一抛 [ApiException]。
  /// 查询参数里的 null 会被去掉，布尔值转为 `true` / `false`。
  Future<Object?> request(
    String method,
    String path, {
    Object? data,
    Map<String, Object?>? query,
    Map<String, String>? headers,
  }) async {
    final q = <String, Object>{
      for (final e in (query ?? const <String, Object?>{}).entries)
        if (e.value != null && e.value != '') e.key: '${e.value}',
    };
    try {
      final res = await _dio.request<Object?>(
        path,
        data: data,
        queryParameters: q,
        options: Options(method: method, headers: headers),
      );
      return res.data;
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  /// 期望返回 JSON 对象的请求。
  Future<Map<String, dynamic>> requestMap(
    String method,
    String path, {
    Object? data,
    Map<String, Object?>? query,
    Map<String, String>? headers,
  }) async {
    final body = await request(
      method,
      path,
      data: data,
      query: query,
      headers: headers,
    );
    if (body is Map) return Map<String, dynamic>.from(body);
    throw const ApiException(code: 'unexpected', message: '服务器返回了无法识别的响应');
  }

  /// 期望返回 JSON 数组的请求。
  Future<List<Map<String, dynamic>>> requestList(
    String method,
    String path, {
    Map<String, Object?>? query,
  }) async {
    final body = await request(method, path, query: query);
    if (body is List) return jMaps(body);
    throw const ApiException(code: 'unexpected', message: '服务器返回了无法识别的响应');
  }

  // ---------- 无需登录 ----------

  Future<Health> health() async =>
      Health.fromJson(await requestMap('GET', '/api/health'));

  /// 用访问密码换取本机设备令牌。
  Future<AppTokenResult> issueAppToken({
    required String password,
    required String deviceName,
    required String platform,
  }) async => AppTokenResult.fromJson(
    await requestMap(
      'POST',
      '/api/auth/app-token',
      data: {
        'password': password,
        'device_name': deviceName,
        'platform': platform,
      },
    ),
  );

  Future<SessionInfo> session() async =>
      SessionInfo.fromJson(await requestMap('GET', '/api/auth/session'));

  /// 带 App 令牌登出时，服务端会吊销本机设备。
  Future<void> logout() async {
    await request('POST', '/api/auth/logout');
  }
}
