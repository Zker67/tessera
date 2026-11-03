// 金额、日期、数字的展示格式。只做展示拼接，不做业务计算：
// - 金额保持十进制字符串，不同币种不相加；未知显示"未知"，不显示 0。
// - 日期保留服务端的灵活精度（只有日期 / 有时间无时区 / 带时区）。

const _symbols = {
  'USD': 'US\$',
  'CNY': '¥',
  'EUR': '€',
  'GBP': '£',
  'JPY': 'JP¥',
  'HKD': 'HK\$',
};

/// 常用币种（选择器默认列出）。
const commonCurrencies = ['CNY', 'USD', 'EUR', 'JPY', 'HKD', 'GBP'];

/// 币种的符号；没有符号的返回代码本身。
String currencySymbol(String currency) => _symbols[currency] ?? currency;

/// 格式化金额。金额未知返回 null（由调用方决定显示"未知"还是不显示）；
/// 币种未知时只显示数字并标注。
String? formatMoney(String? amount, String? currency) {
  if (amount == null || amount.isEmpty) return null;
  final a = trimDecimal(amount);
  if (currency == null || currency.isEmpty || currency.startsWith('(')) {
    return '$a（币种未知）';
  }
  final symbol = _symbols[currency];
  if (symbol == null) return '$a $currency';
  return a.startsWith('-') ? '-$symbol${a.substring(1)}' : '$symbol$a';
}

/// 金额未知时显示"未知"。
String moneyOrUnknown(String? amount, String? currency) =>
    formatMoney(amount, currency) ?? '未知';

/// 去掉多余的小数零，但至少保留两位小数（`12.500000` → `12.50`，`3` → `3.00`）。
String trimDecimal(String value) {
  final v = value.trim();
  final m = RegExp(r'^(-?)(\d+)(?:\.(\d+))?$').firstMatch(v);
  if (m == null) return v;
  var frac = (m[3] ?? '').replaceFirst(RegExp(r'0+$'), '');
  if (frac.length < 2) frac = frac.padRight(2, '0');
  return '${m[1]}${_group(m[2]!)}.$frac';
}

String _group(String digits) {
  final buf = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) buf.write(',');
    buf.write(digits[i]);
  }
  return buf.toString();
}

/// 十进制金额字符串是否合法（最多 6 位小数，与服务端一致）。
bool isValidDecimal(String value, {bool allowNegative = false}) {
  final pattern = allowNegative
      ? RegExp(r'^-?\d+(\.\d{1,6})?$')
      : RegExp(r'^\d+(\.\d{1,6})?$');
  return pattern.hasMatch(value.trim());
}

/// 金额字符串转成仅用于**比例绘制**的数值（拼图面积、柱高）。不要用它做合计。
double decimalForLayout(String? value) =>
    value == null ? 0 : (double.tryParse(value.replaceAll(',', '')) ?? 0);

/// 数值（余额、发放量）的展示：整数不带小数，其余保留有效小数（最多 6 位，与服务端精度一致），
/// 不把 0.004 这样的小数显示成 0。null 显示"未知"。
String formatNumber(double? value, {String unknown = '未知'}) {
  if (value == null) return unknown;
  final sign = value < 0 ? '-' : '';
  final abs = value.abs();
  if (abs == abs.roundToDouble()) {
    return '$sign${_group(abs.toInt().toString())}';
  }
  final parts = plainDecimal(abs).split('.');
  return parts.length == 1
      ? '$sign${_group(parts[0])}'
      : '$sign${_group(parts[0])}.${parts[1]}';
}

/// 数值的十进制写法（不分组），最多 6 位小数并去掉末尾的 0。用于编辑框初值等需要原值的场合。
String plainDecimal(double value) {
  if (value == value.roundToDouble()) return value.toInt().toString();
  return value
      .toStringAsFixed(6)
      .replaceFirst(RegExp(r'0+$'), '')
      .replaceFirst(RegExp(r'\.$'), '');
}

// ---------- 日期 ----------

/// 带明确时区的时间（以 `Z` 或 `±HH:mm` 结尾，且有时间部分）。
final _zoned = RegExp(r'T\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$');

/// 取灵活精度日期的日期部分，解析失败返回 null。
///
/// - 只有日期、或有时间但时区未知：直接取字面的 `YYYY-MM-DD`；
/// - 带时区（`Z` / `±HH:mm`）：先换成本机时间再取日期，与 [formatFlexDate] 的显示一致。
///   局限：用的是设备时区，不是服务端设置里的时区；两者不同时，跨午夜的时刻可能差一天。
DateTime? parseFlexDate(String? value) {
  if (value == null || value.length < 10) return null;
  if (_zoned.hasMatch(value)) {
    final t = DateTime.tryParse(value)?.toLocal();
    if (t != null) return DateTime(t.year, t.month, t.day);
  }
  final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(value);
  if (m == null) return null;
  return DateTime(int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!));
}

/// 本地"今天"（只有日期）。
DateTime today() {
  final n = DateTime.now();
  return DateTime(n.year, n.month, n.day);
}

int daysBetween(DateTime from, DateTime to) {
  final a = DateTime.utc(from.year, from.month, from.day);
  final b = DateTime.utc(to.year, to.month, to.day);
  return b.difference(a).inDays;
}

String _two(int v) => v.toString().padLeft(2, '0');

/// `MM-DD`。
String monthDay(DateTime d) => '${_two(d.month)}-${_two(d.day)}';

/// `YYYY-MM-DD`（写回服务端的"只有日期"格式）。
String isoDate(DateTime d) => '${d.year}-${_two(d.month)}-${_two(d.day)}';

/// 展示灵活精度日期：只有日期 → `2026-11-05`；有时间 → `2026-11-05 14:30`；
/// 带时区的时间换成本机时间显示。null 显示 [unknown]。
String formatFlexDate(String? value, {String unknown = '未知'}) {
  if (value == null || value.isEmpty) return unknown;
  if (RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(value)) return value;
  if (_zoned.hasMatch(value)) {
    final t = DateTime.tryParse(value)?.toLocal();
    if (t != null) {
      return '${isoDate(t)} ${_two(t.hour)}:${_two(t.minute)}';
    }
  }
  final m = RegExp(r'^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})').firstMatch(value);
  if (m != null) return '${m[1]} ${m[2]}';
  return value;
}

/// 相对天数：今天 / 明天 / N 天后 / 已过 N 天。
String relativeDays(int days) {
  if (days == 0) return '今天';
  if (days == 1) return '明天';
  if (days > 1) return '$days 天后';
  return '已过 ${-days} 天';
}

/// 距今天的天数；日期未知返回 null。
int? daysFromToday(String? flexDate) {
  final d = parseFlexDate(flexDate);
  return d == null ? null : daysBetween(today(), d);
}
