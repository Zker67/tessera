import { expect, test } from "vite-plus/test";
import { promoText } from "./promo";
import type { PriceBreakdown } from "./types";

// 数据都是虚构的。
const base: PriceBreakdown = {
  amount: "0.00",
  currency: "USD",
  free: true,
  regular_amount: "37.00",
  regular_currency: "USD",
  regular_basis: "renewal_price",
  discount_percent: "100",
  promo_end_at: { value: "2027-09-17", precision: "date", time_zone_assumed: null },
  promo_active: true,
  after_amount: "37.00",
  after_currency: "USD",
};

test("免费期：原价、免费、免费至、之后的价格", () => {
  expect(promoText(base, "/月", "2027-01-10")).toEqual({
    regular: "$37/月",
    discount: "免费",
    until: "免费至 09-17",
    after: "之后 $37/月",
  });
});

test("打折按服务端给的幅度写「省 N%」；不知道之后价格时写明", () => {
  const t = promoText(
    { ...base, amount: "15.00", free: false, discount_percent: "25", after_amount: null },
    "/月",
    "2027-01-10",
  );
  expect(t?.discount).toBe("省 25%");
  expect(t?.until).toBe("优惠至 09-17");
  expect(t?.after).toBe("之后价格未知");
});

test("没有优惠截止、只有标价折扣：没有「至」和「之后」；没有拆解时为 null", () => {
  const t = promoText(
    { ...base, free: false, discount_percent: "25", promo_end_at: null, promo_active: false },
    "/月",
  );
  expect(t?.until).toBeNull();
  expect(t?.after).toBeNull();
  expect(promoText(null, "/月")).toBeNull();
});
