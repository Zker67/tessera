import { compactMoney, shortDate, todayIso } from "./format";
import type { PriceBreakdown } from "./types";

// 价格拆解的文字（服务端 price_breakdown，见 internal/core/promo.go）：原价、优惠幅度、优惠截止和之后的价格。
// 只整理服务端给的值，不自己算金额或折扣。

export interface PromoText {
  /** 原价，例如「$37/月」；没有原价时为 null */
  regular: string | null;
  /** 优惠幅度：现价为 0 时「免费」，否则「省 25%」；算不出时为 null */
  discount: string | null;
  /** 票根上的短标记：「免费至 09-17」「优惠至 09-17」；不在优惠期内时为 null */
  until: string | null;
  /** 优惠结束后的价格，例如「之后 $37/月」；有优惠截止但不知道之后价格时为「之后价格未知」 */
  after: string | null;
}

export function promoText(
  b: PriceBreakdown | null | undefined,
  suffix: string,
  today = todayIso(),
): PromoText | null {
  if (!b) return null;
  const regular =
    b.regular_amount !== null ? compactMoney(b.regular_amount, b.regular_currency) + suffix : null;
  const discount = b.free ? "免费" : b.discount_percent ? `省 ${b.discount_percent}%` : null;
  const end = b.promo_end_at ? shortDate(b.promo_end_at.value, today) : null;
  const until = b.promo_active && end ? `${b.free ? "免费至" : "优惠至"} ${end}` : null;
  const after = b.promo_end_at
    ? b.after_amount !== null
      ? `之后 ${compactMoney(b.after_amount, b.after_currency)}${suffix}`
      : "之后价格未知"
    : null;
  return { regular, discount, until, after };
}
