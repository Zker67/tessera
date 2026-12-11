package core

// ExportTables 是导出的各表数据（行顺序与库里的存储顺序相同）。
type ExportTables struct {
	Categories          []Category           `json:"categories"`
	Tags                []Tag                `json:"tags"`
	Services            []Service            `json:"services"`
	ServiceTags         []ServiceTag         `json:"service_tags"`
	UseCases            []UseCase            `json:"use_cases"`
	Accounts            []Account            `json:"accounts"`
	Subscriptions       []Subscription       `json:"subscriptions"`
	Entitlements        []Entitlement        `json:"entitlements"`
	BalanceObservations []BalanceObservation `json:"balance_observations"`
	CreditBatches       []CreditBatch        `json:"credit_batches"`
	Payments            []Payment            `json:"payments"`
	AutoPaymentSkips    []AutoPaymentSkip    `json:"auto_payment_skips"`
	Links               []Link               `json:"links"`
	ExchangeRates       []ExchangeRate       `json:"exchange_rates"`
	ReminderRules       []ReminderRule       `json:"reminder_rules"`
	ReminderJobs        []ReminderJob        `json:"reminder_jobs"`
	AuditLog            []AuditEntry         `json:"audit_log"`
}

// Export 是全部业务数据的导出（JSON）。不包含访问令牌、会话和幂等记录等凭证类数据。
type Export struct {
	Format        string       `json:"format"`
	FormatVersion int          `json:"format_version"`
	ExportedAt    string       `json:"exported_at"`
	Settings      AppSettings  `json:"settings"`
	Data          ExportTables `json:"data"`
}

func exportTable[T any](c *Ctx, t *tableInfo, dst *[]T) error {
	rows, err := queryRows[T](c, t, "")
	if err != nil {
		return err
	}
	*dst = rows
	return nil
}

// ExportData 导出全部业务数据。对应 exportData。
func ExportData(c *Ctx) (*Export, error) {
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	// format_version 2（2026-12-11）：订阅的 auto_renew / auto_renew_checked_at 改名为 renewal_mode / renewal_checked_at
	out := &Export{Format: "tessera-export", FormatVersion: 2, ExportedAt: c.nowString(), Settings: settings}
	d := &out.Data
	steps := []func() error{
		func() error { return exportTable(c, tblCategories, &d.Categories) },
		func() error { return exportTable(c, tblTags, &d.Tags) },
		func() error { return exportTable(c, tblServices, &d.Services) },
		func() error { return exportTable(c, tblServiceTags, &d.ServiceTags) },
		func() error { return exportTable(c, tblUseCases, &d.UseCases) },
		func() error { return exportTable(c, tblAccounts, &d.Accounts) },
		func() error { return exportTable(c, tblSubscriptions, &d.Subscriptions) },
		func() error { return exportTable(c, tblEntitlements, &d.Entitlements) },
		func() error { return exportTable(c, tblBalanceObservations, &d.BalanceObservations) },
		func() error { return exportTable(c, tblCreditBatches, &d.CreditBatches) },
		func() error { return exportTable(c, tblPayments, &d.Payments) },
		func() error { return exportTable(c, tblAutoPaymentSkips, &d.AutoPaymentSkips) },
		func() error { return exportTable(c, tblLinks, &d.Links) },
		func() error { return exportTable(c, tblExchangeRates, &d.ExchangeRates) },
		func() error { return exportTable(c, tblReminderRules, &d.ReminderRules) },
		func() error { return exportTable(c, tblReminderJobs, &d.ReminderJobs) },
		func() error { return exportTable(c, tblAuditLog, &d.AuditLog) },
	}
	// 在一个读事务里导出，各表数据一致
	err = c.InTx(func() error {
		for _, step := range steps {
			if err := step(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}
