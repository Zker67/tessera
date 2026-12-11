package core

// 一次扣费的金额（2026-12-11）：近期事件、提醒任务、订阅视图、通知消息、预计扣费、账单日历都用这一个口径，
// 客户端只显示，不再自己从续费价格和当前价格里挑（以前近期页把权益免费期内的扣费显示成原价）。
//
//   - 有优惠截止日（promo_end_at）：截止前按当前价格（优惠价，可以是 0），截止当天起按续费价格（promo.go）。
//   - 没有优惠截止日：续费价格优先，没有时用当前价格（forecastPrice）。
//   - 每一期都带费用性质 cost（见 costOf）：要付钱（paid）、权益抵扣（covered）、免费（free）、价格未知（unknown）。
//     不用付钱的一期照常出现在日历、近期和预计续费里（界面用样式区分），只是不计入合计和笔数、不生成提醒；
//     要付钱的才算账单。
//   - auto_record 说明扣费日一过系统会不会自动记一笔付款（与 autopay.go 同一判断），抵扣和免费的一期记 0 元。

// 费用性质：一期扣费或一笔付款要不要自己掏钱。
const (
	// CostPaid：要付钱（金额大于 0）
	CostPaid = "paid"
	// CostCovered：0 元，成本在别处（赠送、试用、权益包，例如 Lenny's Product Pass 抵扣）
	CostCovered = "covered"
	// CostFree：0 元，自己的订阅这一期免费（例如自购的首月免费）
	CostFree = "free"
	// CostUnknown：价格未知
	CostUnknown = "unknown"
)

// costOf 是订阅一期金额的费用性质：金额未知为 unknown，大于 0 为 paid，0 元时成本在父订阅上为 covered，否则为 free。
func costOf(sub *Subscription, amount *string) string {
	switch {
	case !truthy(amount):
		return CostUnknown
	case !isZeroAmount(*amount):
		return CostPaid
	case costOnParent(sub):
		return CostCovered
	}
	return CostFree
}

// noCharge：这一期不用付钱（抵扣或免费）。
func noCharge(cost string) bool { return cost == CostCovered || cost == CostFree }

// coveredBy 是抵扣来源（订阅的来源名称，例如「Lenny's Product Pass」）；不是抵扣或没填来源时为 nil。
func coveredBy(sub *Subscription, cost string) *string {
	if cost != CostCovered || !truthy(sub.SourceName) {
		return nil
	}
	return sub.SourceName
}

// regularPrice 是不用付钱的一期本来的价格（界面画删除线的「原价」）：优惠期内取续费价格，
// 不知道时取参考标价；不是抵扣或免费时为 nil。
func regularPrice(sub *Subscription, cost, basis string) (amount, currency *string) {
	if !noCharge(cost) {
		return nil, nil
	}
	if basis == "promo_price" && truthy(sub.RenewalPriceAmount) && !isZeroAmount(*sub.RenewalPriceAmount) {
		return sub.RenewalPriceAmount, sub.RenewalPriceCurrency
	}
	if truthy(sub.ListPriceAmount) && !isZeroAmount(*sub.ListPriceAmount) {
		return sub.ListPriceAmount, sub.ListPriceCurrency
	}
	return nil, nil
}

// CostDetail 是一期扣费或一笔付款的费用性质，日历条目和扣费金额共用。
type CostDetail struct {
	// Cost：paid | covered | free | unknown
	Cost string `json:"cost"`
	// CoveredBy：抵扣来源（cost = covered 且填了来源名称时）
	CoveredBy *string `json:"covered_by"`
	// 原价：抵扣、免费的一期本来要付的价格（优惠期内为续费价格，否则为参考标价）；不知道时为 null
	RegularAmount   *string `json:"regular_amount"`
	RegularCurrency *string `json:"regular_currency"`
}

// costDetail 生成订阅一期金额的费用性质。
func costDetail(sub *Subscription, amount *string, basis string) CostDetail {
	cost := costOf(sub, amount)
	d := CostDetail{Cost: cost, CoveredBy: coveredBy(sub, cost)}
	d.RegularAmount, d.RegularCurrency = regularPrice(sub, cost, basis)
	return d
}

// ChargeQuote 是某一次扣费（预计扣费 / 手动续费付款日）的金额与依据。
type ChargeQuote struct {
	Date     string  `json:"date"`
	Amount   *string `json:"amount"`
	Currency *string `json:"currency"`
	// Basis：promo_price（优惠期内的价格）| renewal_price | current_price；金额未知时仍给出本应使用的依据
	Basis string `json:"basis"`
	CostDetail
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
		}
	} else {
		amount, currency, basis := forecastPrice(sub)
		q.Basis = basis
		if truthy(amount) {
			// 币种可能未知（null）：金额照给，不默认成某个币种
			q.Amount, q.Currency = amount, currency
		}
	}
	q.CostDetail = costDetail(sub, q.Amount, q.Basis)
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
