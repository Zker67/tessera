package core

import (
	"math/big"
	"time"
)

// 优惠期（2026-12-09，见 docs/product-scope.md「优惠期与原价」）：
//
//   - promo_end_at 是优惠截止日：这一天之前的扣费按当前价格（优惠价，可以是 0，也可以只是打折），
//     这一天起按续费价格（原价）。没填时价格口径不变。
//   - 赠送、试用、权益包来源的订阅：优惠期内额外支付为 0 的那几期不记账（成本在父订阅上，或本来免费）；
//     额外支付大于 0 照常记；优惠结束后按续费价格正常记账、计入实付。
//   - 视图带 price_breakdown：现价、原价、优惠幅度、优惠截止，界面据此写「$0/月（原价 $37，免费至 …）」。

// costOnParent：赠送、试用、权益包来源的订阅，优惠期内的费用不在自己身上。
func costOnParent(sub *Subscription) bool {
	switch sub.SourceType {
	case "gift", "trial", "bundle_pass":
		return true
	}
	return false
}

// promoEnd 是优惠截止日；没填时为 nil。
func promoEnd(sub *Subscription, tz string) (*PlainDate, error) {
	if !truthy(sub.PromoEndAt) {
		return nil, nil
	}
	d, err := FlexToPlainDate(*sub.PromoEndAt, tz)
	if err != nil {
		return nil, err
	}
	return &d, nil
}

// isZeroAmount：金额为 0（"0"、"0.00" 都算）。
func isZeroAmount(amount string) bool {
	units, err := ToUnits(amount)
	return err == nil && units.Sign() == 0
}

// promoPrice 是有优惠截止日时从 day 开始的这一期的价格和依据：截止前用当前价格（promo_price），
// 截止当天起只用续费价格（renewal_price；不知道就是 nil，不拿优惠价顶替）。没有优惠截止日时 ok 为 false，
// 调用方沿用原来的口径（往回补当前价格优先，往后记和预测续费价格优先）。
func promoPrice(sub *Subscription, day PlainDate, promo *PlainDate) (price *autoPrice, basis string, ok bool) {
	if promo == nil {
		return nil, "", false
	}
	if day.Compare(*promo) < 0 {
		return priceOf(sub.CurrentPriceAmount, sub.CurrentPriceCurrency), "promo_price", true
	}
	return priceOf(sub.RenewalPriceAmount, sub.RenewalPriceCurrency), "renewal_price", true
}

// autoRecordPrice 是自动记账这一期要记的金额；nil 表示这一期不记（价格未知，或优惠期内费用不在本订阅上）。
func autoRecordPrice(sub *Subscription, day PlainDate, promo *PlainDate, fallback func(*Subscription) *autoPrice) *autoPrice {
	p, _, ok := promoPrice(sub, day, promo)
	if !ok {
		return fallback(sub)
	}
	if p == nil {
		return nil
	}
	if day.Compare(*promo) < 0 && costOnParent(sub) && isZeroAmount(p.amount) {
		return nil
	}
	return p
}

// PriceBreakdown 是价格拆解：现价是怎么从原价来的。没有优惠截止日、也没有可比的原价时视图里为 null。
type PriceBreakdown struct {
	// 现价：当前价格
	Amount   *string `json:"amount"`
	Currency *string `json:"currency"`
	Free     bool    `json:"free"`
	// 原价：有优惠截止日时取续费价格（没有时取参考标价），否则取参考标价
	RegularAmount   *string `json:"regular_amount"`
	RegularCurrency *string `json:"regular_currency"`
	RegularBasis    *string `json:"regular_basis"` // renewal_price | list_price
	// 优惠幅度：同币种、原价大于 0、现价不高于原价时的整数百分比，例如 "100"、"50"
	DiscountPercent *string `json:"discount_percent"`
	// 优惠截止日与今天是否还在优惠期内
	PromoEndAt  *DateDesc `json:"promo_end_at"`
	PromoActive bool      `json:"promo_active"`
	// 优惠结束后的价格：续费价格；不知道时为 null
	AfterAmount   *string `json:"after_amount"`
	AfterCurrency *string `json:"after_currency"`
}

// priceBreakdown 生成价格拆解；不需要时返回 nil。
func priceBreakdown(sub *Subscription, tz string, now time.Time) (*PriceBreakdown, error) {
	promo, err := promoEnd(sub, tz)
	if err != nil {
		return nil, err
	}
	b := &PriceBreakdown{Amount: sub.CurrentPriceAmount, Currency: sub.CurrentPriceCurrency}
	if truthy(sub.CurrentPriceAmount) {
		b.Free = isZeroAmount(*sub.CurrentPriceAmount)
	}
	basis := func(s string) *string { return &s }
	switch {
	case promo != nil && truthy(sub.RenewalPriceAmount):
		b.RegularAmount, b.RegularCurrency, b.RegularBasis = sub.RenewalPriceAmount, sub.RenewalPriceCurrency, basis("renewal_price")
	case truthy(sub.ListPriceAmount):
		b.RegularAmount, b.RegularCurrency, b.RegularBasis = sub.ListPriceAmount, sub.ListPriceCurrency, basis("list_price")
	}
	if promo != nil {
		b.PromoEndAt = DescribeDate(sub.PromoEndAt, tz)
		loc, err := LoadZone(tz)
		if err != nil {
			return nil, err
		}
		today := PlainDateOf(now.In(loc))
		b.PromoActive = today.Compare(*promo) < 0
		b.AfterAmount, b.AfterCurrency = sub.RenewalPriceAmount, sub.RenewalPriceCurrency
	}
	b.DiscountPercent = discountPercent(b.Amount, b.Currency, b.RegularAmount, b.RegularCurrency)
	if promo == nil && b.DiscountPercent == nil {
		// 没有优惠期，现价也不比标价低：不需要拆解
		return nil, nil
	}
	if promo == nil && *b.DiscountPercent == "0" {
		return nil, nil
	}
	return b, nil
}

// discountPercent = (原价 − 现价) ÷ 原价，四舍五入到整数；币种不同、原价不大于 0 或现价更高时为 nil。
func discountPercent(amount, currency, regular, regularCurrency *string) *string {
	if !truthy(amount) || !truthy(regular) || deref(currency) != deref(regularCurrency) {
		return nil
	}
	now, err1 := ToUnits(*amount)
	reg, err2 := ToUnits(*regular)
	if err1 != nil || err2 != nil || reg.Sign() <= 0 || now.Cmp(reg) > 0 {
		return nil
	}
	off := new(big.Rat).SetFrac(new(big.Int).Mul(new(big.Int).Sub(reg, now), big.NewInt(100)), reg)
	// 四舍五入到整数（非负）
	half := new(big.Rat).Add(off, big.NewRat(1, 2))
	pct := new(big.Int).Quo(half.Num(), half.Denom())
	s := pct.String()
	return &s
}
