// 解析服务端 JSON 的小工具。约定：服务端给 null 表示未知，这里也保持 null，不补 0 或空串。

Map<String, dynamic> jMap(Object? v) =>
    v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

/// 可能为 null 的对象。
Map<String, dynamic>? jMapOrNull(Object? v) =>
    v is Map ? Map<String, dynamic>.from(v) : null;

List<Map<String, dynamic>> jMaps(Object? v) =>
    v is List ? [for (final e in v) jMap(e)] : const [];

String? jStr(Object? v) => v is String ? v : null;

int? jInt(Object? v) => v is num ? v.toInt() : null;

/// 数值字段（余额、发放量等）。注意：金额不是数值，是十进制字符串，用 [jStr]。
double? jNum(Object? v) => v is num ? v.toDouble() : null;

bool jBool(Object? v, [bool fallback = false]) => v is bool ? v : fallback;

List<String> jStrings(Object? v) => v is List
    ? [
        for (final e in v)
          if (e is String) e,
      ]
    : const [];

/// 通用记录：保留服务端原始字段（`raw`），并提供 `id` / `version`。
/// 编辑表单直接读写 `raw` 的字段名（与服务端 snake_case 一致）。
abstract class Rec {
  Rec(this.raw);

  final Map<String, dynamic> raw;

  String get id => jStr(raw['id']) ?? '';
  int get version => jInt(raw['version']) ?? 1;
  String? get createdAt => jStr(raw['created_at']);
  String? get updatedAt => jStr(raw['updated_at']);

  /// 读取原始字段（字符串）。
  String? str(String key) => jStr(raw[key]);

  @override
  bool operator ==(Object other) =>
      other is Rec &&
      other.runtimeType == runtimeType &&
      other.id == id &&
      other.version == version;

  @override
  int get hashCode => Object.hash(runtimeType, id, version);
}
