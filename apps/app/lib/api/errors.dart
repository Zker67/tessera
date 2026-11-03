import 'package:dio/dio.dart';

/// 服务端统一错误体 `{ error: { code, message, retryable, details } }` 对应的异常。
class ApiException implements Exception {
  const ApiException({
    required this.code,
    required this.message,
    this.status,
    this.retryable = false,
    this.details = const {},
  });

  /// 服务端错误码：`unauthorized`、`forbidden`、`not_found`、`validation_failed`、
  /// `version_conflict`、`idempotency_conflict`、`dependency_conflict`、`internal`；
  /// 本地网络问题为 `network`，无法解析的响应为 `unexpected`。
  final String code;
  final String message;
  final int? status;
  final bool retryable;
  final Map<String, dynamic> details;

  bool get isUnauthorized => status == 401 || code == 'unauthorized';

  /// 版本冲突：别处已修改，`details.current` 是服务端当前记录。
  bool get isVersionConflict => code == 'version_conflict';
  bool get isValidation => code == 'validation_failed';
  bool get isNetwork => code == 'network';

  /// 版本冲突时服务端的当前记录。
  Map<String, dynamic>? get current => details['current'] is Map
      ? Map<String, dynamic>.from(details['current'] as Map)
      : null;

  /// 校验失败的字段错误：字段名 → 说明。
  Map<String, String> get fieldErrors {
    final issues = details['issues'];
    if (issues is! List) return const {};
    return {
      for (final i in issues)
        if (i is Map && i['field'] is String)
          i['field'] as String: (i['message'] as String?) ?? '无效',
    };
  }

  /// 删除被引用记录时的依赖列表。
  List<Map<String, dynamic>> get dependencies {
    final deps = details['dependents'];
    if (deps is! List) return const [];
    return [
      for (final d in deps)
        if (d is Map) Map<String, dynamic>.from(d),
    ];
  }

  factory ApiException.fromDio(DioException e) {
    final response = e.response;
    final data = response?.data;
    if (data is Map && data['error'] is Map) {
      final err = Map<String, dynamic>.from(data['error'] as Map);
      return ApiException(
        code: err['code'] as String? ?? 'unexpected',
        message: err['message'] as String? ?? '请求失败',
        status: response?.statusCode,
        retryable: err['retryable'] as bool? ?? false,
        details: err['details'] is Map
            ? Map<String, dynamic>.from(err['details'] as Map)
            : const {},
      );
    }
    if (response == null) {
      return const ApiException(
        code: 'network',
        message: '无法连接服务器',
        retryable: true,
      );
    }
    return ApiException(
      code: 'unexpected',
      message: '服务器返回了无法识别的响应（HTTP ${response.statusCode}）',
      status: response.statusCode,
    );
  }

  @override
  String toString() => 'ApiException($code, $status): $message';
}
