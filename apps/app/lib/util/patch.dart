// 写入时的字段整理：编辑只提交改动过的字段（PATCH），新建去掉空值（不提交 = 未知）。

/// 把空字符串、空列表规范成 null，便于比较"是否修改"。
Object? normEmpty(Object? v) {
  if (v is String && v.trim().isEmpty) return null;
  if (v is List && v.isEmpty) return null;
  if (v is num) return v.toDouble();
  return v;
}

bool sameValue(Object? a, Object? b) {
  final x = normEmpty(a), y = normEmpty(b);
  if (x is List && y is List) {
    if (x.length != y.length) return false;
    for (var i = 0; i < x.length; i++) {
      if (x[i] != y[i]) return false;
    }
    return true;
  }
  return x == y;
}

/// 编辑时只提交改动过的字段；清空的字段显式提交 null。
Map<String, dynamic> changedFields(
  Map<String, dynamic> original,
  Map<String, dynamic> next,
) => {
  for (final e in next.entries)
    if (!sameValue(original[e.key], e.value))
      e.key: normEmpty(e.value) == null ? null : e.value,
};

/// 新建时去掉空值：不提交 = 未知，由服务端按默认处理。
Map<String, dynamic> withoutEmpty(Map<String, dynamic> data) => {
  for (final e in data.entries)
    if (normEmpty(e.value) != null) e.key: e.value,
};
