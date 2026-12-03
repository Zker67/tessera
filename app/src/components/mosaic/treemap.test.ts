import { describe, expect, test } from "vite-plus/test";
import { squarify } from "./treemap";

const W = 400;
const H = 250;

function overlap(a: { x: number; y: number; w: number; h: number }, b: typeof a) {
  const e = 1e-6;
  return a.x + e < b.x + b.w && b.x + e < a.x + a.w && a.y + e < b.y + b.h && b.y + e < a.y + a.h;
}

describe("squarified treemap", () => {
  const items = [
    { id: "a", value: 68 },
    { id: "b", value: 30 },
    { id: "c", value: 20 },
    { id: "d", value: 16.58 },
    { id: "e", value: 15 },
    { id: "f", value: 12.99 },
    { id: "g", value: 10.25 },
  ];

  test("铺满画布、面积按比例、互不重叠、不越界", () => {
    const rects = squarify(items, W, H);
    expect(rects).toHaveLength(items.length);
    const total = items.reduce((s, i) => s + i.value, 0);
    let area = 0;
    for (const r of rects) {
      const item = items.find((i) => i.id === r.id)!;
      expect(r.w * r.h).toBeCloseTo((item.value / total) * W * H, 6);
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.w).toBeLessThanOrEqual(W + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(H + 1e-6);
      area += r.w * r.h;
    }
    expect(area).toBeCloseTo(W * H, 6);
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        expect(overlap(rects[i]!, rects[j]!)).toBe(false);
      }
    }
  });

  test("块不会太细长（长宽比明显好于按顺序切条）", () => {
    const rects = squarify(items, W, H);
    const worst = Math.max(...rects.map((r) => Math.max(r.w / r.h, r.h / r.w)));
    expect(worst).toBeLessThan(4);
  });

  test("只有一项时占满；没有正数时为空；顺序从大到小", () => {
    expect(squarify([{ id: "x", value: 5 }], W, H)).toEqual([{ id: "x", x: 0, y: 0, w: W, h: H }]);
    expect(
      squarify(
        [
          { id: "x", value: 0 },
          { id: "y", value: Number.NaN },
        ],
        W,
        H,
      ),
    ).toEqual([]);
    expect(squarify(items, W, H).map((r) => r.id)).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
  });
});
