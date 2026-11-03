import 'dart:math' as math;
import 'dart:ui' show Rect;

/// Squarified treemap（Bruls, Huizing, van Wijk 2000）。
///
/// 把 [values] 按面积比例铺满 [bounds]，返回与输入同序的矩形；色块尽量接近正方形。
/// 只用于绘制比例，不参与任何金额计算。非正数的值得到 [Rect.zero]，不占面积。
List<Rect> squarify(List<double> values, Rect bounds) {
  final result = List<Rect>.filled(values.length, Rect.zero);
  final total = values.fold<double>(0, (s, v) => v > 0 ? s + v : s);
  if (total <= 0 || bounds.isEmpty) return result;

  final scale = bounds.width * bounds.height / total;
  final items = <_Item>[
    for (var i = 0; i < values.length; i++)
      if (values[i] > 0) _Item(i, values[i] * scale),
  ]..sort((a, b) => b.area.compareTo(a.area));

  var free = bounds;
  var row = <_Item>[];
  var i = 0;
  while (i < items.length) {
    final side = math.min(free.width, free.height);
    final next = items[i];
    if (row.isEmpty || _worst([...row, next], side) <= _worst(row, side)) {
      row.add(next);
      i++;
    } else {
      free = _layoutRow(row, free, result);
      row = [];
    }
  }
  if (row.isNotEmpty) _layoutRow(row, free, result, last: true);
  return result;
}

class _Item {
  const _Item(this.index, this.area);
  final int index;
  final double area;
}

/// 一行里最差的长宽比（越接近 1 越好）。
double _worst(List<_Item> row, double side) {
  var sum = 0.0;
  var maxA = 0.0;
  var minA = double.infinity;
  for (final it in row) {
    sum += it.area;
    maxA = math.max(maxA, it.area);
    minA = math.min(minA, it.area);
  }
  final s2 = sum * sum;
  final w2 = side * side;
  return math.max(w2 * maxA / s2, s2 / (w2 * minA));
}

/// 把一行放在剩余区域较短的一边，返回剩下的区域。最后一行精确填满，避免浮点误差留缝。
Rect _layoutRow(
  List<_Item> row,
  Rect free,
  List<Rect> out, {
  bool last = false,
}) {
  final sum = row.fold<double>(0, (s, it) => s + it.area);
  if (free.width >= free.height) {
    // 竖着放在左侧
    final w = last ? free.width : sum / free.height;
    var y = free.top;
    for (var k = 0; k < row.length; k++) {
      final h = k == row.length - 1 ? free.bottom - y : row[k].area / w;
      out[row[k].index] = Rect.fromLTWH(free.left, y, w, h);
      y += h;
    }
    return Rect.fromLTRB(free.left + w, free.top, free.right, free.bottom);
  } else {
    // 横着放在顶部
    final h = last ? free.height : sum / free.width;
    var x = free.left;
    for (var k = 0; k < row.length; k++) {
      final w = k == row.length - 1 ? free.right - x : row[k].area / h;
      out[row[k].index] = Rect.fromLTWH(x, free.top, w, h);
      x += w;
    }
    return Rect.fromLTRB(free.left, free.top + h, free.right, free.bottom);
  }
}
