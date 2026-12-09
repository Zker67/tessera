import { describe, expect, test } from "vite-plus/test";
import {
  GRID_WEEKS,
  dayTitle,
  daysInMonth,
  isDay,
  isMonth,
  monthGrid,
  monthTitle,
  resolveDay,
  shiftMonth,
  swipeStep,
  weekdayIndex,
} from "./calendar-dates";

describe("月历排版", () => {
  test("周一起始：2026-12-01 是周二，前面补 11-30 一格", () => {
    const grid = monthGrid("2026-12");
    expect(grid).toHaveLength(GRID_WEEKS);
    expect(grid.every((w) => w.length === 7)).toBe(true);
    expect(grid[0]?.[0]).toEqual({ date: "2026-11-30", day: 30, inMonth: false });
    expect(grid[0]?.[1]).toEqual({ date: "2026-12-01", day: 1, inMonth: true });
    // 12-31 是周四，后面补到 2027-01-10，凑满 6 行
    expect(grid[4]?.[3]).toEqual({ date: "2026-12-31", day: 31, inMonth: true });
    expect(grid[5]?.[6]).toEqual({ date: "2027-01-10", day: 10, inMonth: false });
  });

  test("1 号是周一时不补前面；周日时前面补 6 格", () => {
    // 2027-02-01 周一
    expect(monthGrid("2027-02")[0]?.[0]).toEqual({ date: "2027-02-01", day: 1, inMonth: true });
    // 2026-11-01 周日
    const nov = monthGrid("2026-11");
    expect(nov[0]?.slice(0, 6).every((c) => !c.inMonth)).toBe(true);
    expect(nov[0]?.[0]?.date).toBe("2026-10-26");
    expect(nov[0]?.[6]).toEqual({ date: "2026-11-01", day: 1, inMonth: true });
  });

  test("每个月的当月格数等于天数，闰年 2 月 29 天", () => {
    for (const m of ["2026-12", "2027-02", "2028-02", "2026-04", "2026-01"]) {
      const inMonth = monthGrid(m)
        .flat()
        .filter((c) => c.inMonth);
      expect(inMonth).toHaveLength(daysInMonth(m));
      expect(inMonth[0]?.date).toBe(`${m}-01`);
    }
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2027-02")).toBe(28);
    expect(daysInMonth("2026-12")).toBe(31);
  });

  test("格子日期连续，不重复不跳日", () => {
    const cells = monthGrid("2028-02").flat();
    for (let i = 1; i < cells.length; i++) {
      const prev = Date.parse(`${cells[i - 1]?.date}T00:00:00Z`);
      const cur = Date.parse(`${cells[i]?.date}T00:00:00Z`);
      expect(cur - prev).toBe(86_400_000);
    }
  });

  test("星期：0 = 周一，6 = 周日", () => {
    expect(weekdayIndex("2026-12-07")).toBe(0);
    expect(weekdayIndex("2026-12-05")).toBe(5);
    expect(weekdayIndex("2026-12-06")).toBe(6);
  });
});

describe("切月与标题", () => {
  test("跨年切月", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-03", -15)).toBe("2024-12");
    expect(shiftMonth("2026-05", 0)).toBe("2026-05");
  });

  test("标题", () => {
    expect(monthTitle("2026-12")).toBe("2026 年 12 月");
    expect(monthTitle("2027-01")).toBe("2027 年 1 月");
    expect(dayTitle("2026-12-05")).toBe("12 月 5 日 星期六");
    expect(dayTitle("2026-12-07")).toBe("12 月 7 日 星期一");
  });

  test("地址参数校验", () => {
    expect(isMonth("2026-12")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-1")).toBe(false);
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2027-02-29")).toBe(false);
    expect(isDay("2026-12-32")).toBe(false);
    expect(isDay(undefined)).toBe(false);
  });
});

describe("选中的日期", () => {
  const today = "2026-12-09";
  test("地址里的日期属于这个月就用它", () => {
    expect(resolveDay("2026-12", "2026-12-05", today)).toBe("2026-12-05");
  });
  test("地址里的日期不属于这个月或不合法时，本月选今天", () => {
    expect(resolveDay("2026-12", "2027-01-05", today)).toBe(today);
    expect(resolveDay("2026-12", "2026-12-32", today)).toBe(today);
    expect(resolveDay("2026-12", undefined, today)).toBe(today);
  });
  test("其他月份选第一个有账单的日子，没有就选 1 号", () => {
    expect(resolveDay("2027-01", undefined, today, ["2027-01-12", "2027-01-20"])).toBe(
      "2027-01-12",
    );
    expect(resolveDay("2027-01", undefined, today, [])).toBe("2027-01-01");
  });
});

describe("滑动切月", () => {
  test("往左滑看下个月，往右滑看上个月", () => {
    expect(swipeStep(-80, 4)).toBe(1);
    expect(swipeStep(90, -10)).toBe(-1);
  });
  test("距离不够或偏竖直（在滚动页面）不切", () => {
    expect(swipeStep(-30, 0)).toBe(0);
    expect(swipeStep(-80, 70)).toBe(0);
    expect(swipeStep(0, 200)).toBe(0);
  });
});
