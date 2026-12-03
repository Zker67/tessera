// 月均拼图的布局：squarified treemap（Bruls、Huizing、van Wijk 2000）。
// 面积只按比例分配，数值来自服务端的十进制字符串，Number() 只用于算面积，不参与任何金额显示或加总。
// 输出的坐标在虚拟画布（width × height）里，组件再换算成百分比。

export interface TreemapInput {
  id: string;
  value: number;
}

export interface TreemapRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 一行里最差的长宽比（越接近 1 越好）。areas 已经是面积。 */
function worst(areas: number[], side: number): number {
  const sum = areas.reduce((a, b) => a + b, 0);
  const max = Math.max(...areas);
  const min = Math.min(...areas);
  const s2 = side * side;
  const sum2 = sum * sum;
  return Math.max((s2 * max) / sum2, sum2 / (s2 * min));
}

/** 把一行放在剩余区域的短边上，返回放完后的剩余区域。 */
function layoutRow(row: { id: string; area: number }[], box: Box, out: TreemapRect[]): Box {
  const sum = row.reduce((a, r) => a + r.area, 0);
  if (box.w >= box.h) {
    // 竖着放在左边：宽 = sum / h
    const w = box.h > 0 ? sum / box.h : 0;
    let y = box.y;
    for (const r of row) {
      const h = w > 0 ? r.area / w : 0;
      out.push({ id: r.id, x: box.x, y, w, h });
      y += h;
    }
    return { x: box.x + w, y: box.y, w: box.w - w, h: box.h };
  }
  const h = box.w > 0 ? sum / box.w : 0;
  let x = box.x;
  for (const r of row) {
    const w = h > 0 ? r.area / h : 0;
    out.push({ id: r.id, x, y: box.y, w, h });
    x += w;
  }
  return { x: box.x, y: box.y + h, w: box.w, h: box.h - h };
}

/**
 * 按数值从大到小铺满 width × height。非正数和非有限数不参与布局。
 * 返回顺序与面积从大到小一致。
 */
export function squarify(items: TreemapInput[], width: number, height: number): TreemapRect[] {
  const valid = items
    .filter((i) => Number.isFinite(i.value) && i.value > 0)
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  const total = valid.reduce((a, i) => a + i.value, 0);
  if (total <= 0 || width <= 0 || height <= 0) return [];
  const scale = (width * height) / total;
  const queue = valid.map((i) => ({ id: i.id, area: i.value * scale }));
  const out: TreemapRect[] = [];
  let box: Box = { x: 0, y: 0, w: width, h: height };
  let row: { id: string; area: number }[] = [];
  while (queue.length > 0) {
    const next = queue[0]!;
    const side = Math.min(box.w, box.h);
    if (
      row.length === 0 ||
      worst([...row.map((r) => r.area), next.area], side) <=
        worst(
          row.map((r) => r.area),
          side,
        )
    ) {
      row.push(next);
      queue.shift();
    } else {
      box = layoutRow(row, box, out);
      row = [];
    }
  }
  if (row.length > 0) layoutRow(row, box, out);
  return out;
}
