package core

// ---------- 续费方式（SV12） ----------
//
// renewal_mode 说明这份订阅下一期怎么续：
//   - auto：自动续费，到期由服务商扣款。下一期进入「预计扣费」，扣费日一过自动记账（autopay.go）。
//   - manual：手动续费，每期自己付款、打算继续用。下一期起按周期进入「计划支出」，与预计扣费分开统计
//     （RULE-007）；不自动记账，付款日提醒为 manual_renewal，付完由用户确认付款并推进下次付款日。
//   - none：不再续费（在本系统记录为已关闭续费，不代表已向服务商取消）。没有预计支出，到期提醒保留。
//   - not_applicable：无需续费（一次性、兑换码、长期有效等）。
//   - unknown：不知道。有日期时列为待确认，不当作 0。

const (
	RenewalAuto          = "auto"
	RenewalManual        = "manual"
	RenewalNone          = "none"
	RenewalNotApplicable = "not_applicable"
	RenewalUnknown       = "unknown"
)

// renews：自动续费和手动续费的订阅下一期还会付钱（预计扣费或计划支出）。
func renews(sub *Subscription) bool {
	return sub.RenewalMode == RenewalAuto || sub.RenewalMode == RenewalManual
}

// renewalLabel 是续费方式的中文名（给说明文字用）。
func renewalLabel(mode string) string {
	switch mode {
	case RenewalAuto:
		return "自动续费"
	case RenewalManual:
		return "手动续费"
	case RenewalNone:
		return "不再续费"
	case RenewalNotApplicable:
		return "无需续费"
	}
	return "续费方式未知"
}
