package core

// 一次扣费的金额（2026-12-11）：近期事件、提醒任务、订阅视图、通知消息和预计扣费都用这一个口径，
// 客户端只显示，不再自己从续费价格和当前价格里挑（以前近期页把权益免费期内的扣费显示成原价）。
//
//   - 有优惠截止日（promo_end_at）：截止前按当前价格（优惠价，可以是 0），截止当天起按续费价格（promo.go）。
//   - 没有优惠截止日：续费价格优先，没有时用当前价格（forecastPrice）。
//   - 优惠期内金额为 0 的扣费是「免费」（free）：不生成预计扣费 / 手动续费事件和提醒，也不列进预计扣费；
//     优惠结束前由「优惠结束」事件提醒（CollectEvents）。
//   - auto_record 说明扣费日一过系统会不会自动记一笔付款（与 autopay.go 同一判断）：免费的权益期、价格未知、
//     没有周期时为 false，界面据此决定写「到期自动记账」还是别的。

// ChargeQuote 是某一次扣费（预计扣费 / 手动续费付款日）的金额与依据。
type ChargeQuote struct {
	Date     string  `json:"date"`
	Amount   *string `json:"amount"`
	Currency *string `json:"currency"`
	// Basis：promo_price（优惠期内的价格）| renewal_price | current_price；金额未知时仍给出本应使用的依据
	Basis string `json:"basis"`
	// Free：优惠期内这一次不用付钱（金额为 0）
	Free bool `json:"free"`
	// AutoRecord：扣费日一过系统会按这个金额自动记一笔付款
	AutoRecord bool `json:"auto_record"`
}

// quoteCharge 是订阅在 day 这一次扣费的金额；promo 为优惠截止日（没有时为 nil）。
func quoteCharge(sub *Subscription, day PlainDate, promo *PlainDate) ChargeQuote {
	q := ChargeQuote{Date: day.String()}
	if p, basis, ok := promoPrice(sub, day, promo); ok {
		q.Basis = basis
		if p != nil {
			amount, currency := p.amount, p.currency
			q.Amount, q.Currency = &amount, &currency
			q.Free = basis == "promo_price" && isZeroAmount(amount)
		}
	} else {
		amount, currency, basis := forecastPrice(sub)
		q.Basis = basis
		if truthy(amount) {
			// 币种可能未知（null）：金额照给，不默认成某个币种
			q.Amount, q.Currency = amount, currency
		}
	}
	q.AutoRecord = autoRecords(sub, day, promo)
	return q
}

// autoRecords：扣费日一过会不会自动记账（往后记的条件，见 autopay.go）。
func autoRecords(sub *Subscription, day PlainDate, promo *PlainDate) bool {
	if _, _, ok := autoCycle(sub); !ok {
		return false
	}
	if sub.RenewalMode != RenewalAuto || !forwardStatus(sub.UsageStatus) {
		return false
	}
	return autoRecordPrice(sub, day, promo, forwardPrice) != nil
}

// quoteChargeAt 是订阅在 at（日期或时刻）这一次扣费的金额；at 为空时返回 nil。
func quoteChargeAt(sub *Subscription, at *string, tz string) (*ChargeQuote, error) {
	if !truthy(at) {
		return nil, nil
	}
	day, err := FlexToPlainDate(*at, tz)
	if err != nil {
		return nil, err
	}
	promo, err := promoEnd(sub, tz)
	if err != nil {
		return nil, err
	}
	q := quoteCharge(sub, day, promo)
	return &q, nil
}
