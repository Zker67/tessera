package core

import (
	"encoding/json"
	"fmt"
	"math/big"
	"sort"
	"strings"
	"time"
)

// AutoRatesSource 是自动拉取的汇率在 exchange_rates.source 里的来源名。
const AutoRatesSource = "open.er-api.com"

// AutoRatesBase 是自动汇率的基准币种：上游以 USD 为基准，其他币种之间经 USD 交叉换算。
const AutoRatesBase = "USD"

// SupportedCurrencies 是自动拉取汇率的币种（与客户端 app/src/lib/currencies.ts 对齐，另加 KZT）。
// 手工录入的汇率不受这个列表限制。
var SupportedCurrencies = []string{
	"CNY", "USD", "EUR", "HKD", "JPY", "GBP", "AUD", "CAD", "CHF", "SGD", "TWD", "MOP", "KRW",
	"INR", "THB", "MYR", "IDR", "PHP", "VND", "NZD", "RUB", "TRY", "BRL", "MXN", "ARS", "ZAR",
	"AED", "SAR", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "ILS", "EGP", "NGN", "PKR", "UAH", "KZT",
}

// ZeroDecimalCurrencies 是换算展示时取整到元的币种（日元、韩元等没有常用的小数位）。
var ZeroDecimalCurrencies = map[string]bool{"JPY": true, "KRW": true, "VND": true, "IDR": true, "HUF": true}

// currencyDigits 是换算结果保留的小数位。
func currencyDigits(code string) int {
	if ZeroDecimalCurrencies[code] {
		return 0
	}
	return 2
}

// ---------- 汇率簿：一次读出全部汇率，在内存里查找与换算 ----------

type rateKey struct{ base, quote string }

// rateBook 是一次请求内使用的汇率快照。每个币种对只保留最新（as_of 最大）的一条；
// 同一天手工录入的优先于自动拉取的。
type rateBook struct {
	best map[rateKey]*ExchangeRate
}

func loadRateBook(c *Ctx) (*rateBook, error) {
	rows, err := queryRows[ExchangeRate](c, tblExchangeRates, "")
	if err != nil {
		return nil, err
	}
	book := &rateBook{best: map[rateKey]*ExchangeRate{}}
	for i := range rows {
		r := &rows[i]
		k := rateKey{r.BaseCurrency, r.QuoteCurrency}
		cur, ok := book.best[k]
		if !ok || newerRate(r, cur) {
			book.best[k] = r
		}
	}
	return book, nil
}

// newerRate：as_of 更晚的更新；同一天时手工录入的优先于自动拉取的。
func newerRate(a, b *ExchangeRate) bool {
	if a.AsOf != b.AsOf {
		return a.AsOf > b.AsOf
	}
	return a.Source != AutoRatesSource && b.Source == AutoRatesSource
}

// rateLeg 是换算链上的一步：record 记录 base→quote，inverse 表示反向使用（quote→base）。
type rateLeg struct {
	record  *ExchangeRate
	inverse bool
	from    string
	to      string
}

// direct 找 from→to 的一步换算：正向和反向都有时取 as_of 更新的，同一天取正向。
func (b *rateBook) direct(from, to string) *rateLeg {
	fwd := b.best[rateKey{from, to}]
	inv := b.best[rateKey{to, from}]
	switch {
	case fwd != nil && (inv == nil || fwd.AsOf >= inv.AsOf):
		return &rateLeg{record: fwd, from: from, to: to}
	case inv != nil:
		return &rateLeg{record: inv, inverse: true, from: from, to: to}
	}
	return nil
}

// path 找 from→to 的换算链：先找直接汇率（正向或反向），没有时经 USD 交叉换算。找不到返回 nil。
func (b *rateBook) path(from, to string) []rateLeg {
	if leg := b.direct(from, to); leg != nil {
		return []rateLeg{*leg}
	}
	if from == AutoRatesBase || to == AutoRatesBase {
		return nil
	}
	a, z := b.direct(from, AutoRatesBase), b.direct(AutoRatesBase, to)
	if a == nil || z == nil {
		return nil
	}
	return []rateLeg{*a, *z}
}

// convertUnits 把 units（百万分之一单位）从 from 换算到 to。整条链用有理数一次算完再截断到单位，
// 不在中间步骤截断。找不到汇率时 ok 为 false。
func (b *rateBook) convertUnits(units *big.Int, from, to string) (out *big.Int, used []RateUsed, ok bool, err error) {
	if from == to {
		return new(big.Int).Set(units), nil, true, nil
	}
	legs := b.path(from, to)
	if legs == nil {
		return nil, nil, false, nil
	}
	value := new(big.Rat).SetInt(units)
	for _, leg := range legs {
		r, err := ToUnits(leg.record.Rate)
		if err != nil {
			return nil, nil, false, err
		}
		if r.Sign() == 0 {
			return nil, nil, false, errZeroRate
		}
		factor := new(big.Rat).SetFrac(r, scaleFactor)
		if leg.inverse {
			factor.Inv(factor)
		}
		value.Mul(value, factor)
		used = append(used, RateUsed{
			From: leg.from, To: leg.to, Rate: leg.record.Rate, Inverse: leg.inverse,
			AsOf: leg.record.AsOf, Source: leg.record.Source,
		})
	}
	return new(big.Int).Quo(value.Num(), value.Denom()), used, true, nil
}

// ---------- 单笔金额换算（列表换算价、日历、排行共用） ----------

// ConvertedAmount 是一笔金额换算到展示币种的结果。缺汇率时 Amount 为 nil，Missing 为 true。
type ConvertedAmount struct {
	Currency string  `json:"currency"`
	Amount   *string `json:"amount"`
	AsOf     *string `json:"as_of"`
	Missing  bool    `json:"missing"`
}

// convertOne 换算一笔金额；currency 为空（未知币种）或缺汇率时 Missing。
func (b *rateBook) convertOne(amount string, currency *string, target string) (*ConvertedAmount, *big.Int, error) {
	out := &ConvertedAmount{Currency: target}
	if !truthy(currency) {
		out.Missing = true
		return out, nil, nil
	}
	units, err := ToUnits(amount)
	if err != nil {
		return nil, nil, err
	}
	converted, used, ok, err := b.convertUnits(units, *currency, target)
	if err != nil {
		return nil, nil, err
	}
	if !ok {
		out.Missing = true
		return out, nil, nil
	}
	rounded := RoundUnits(converted, currencyDigits(target))
	s := FromUnits(rounded, currencyDigits(target))
	out.Amount = &s
	if asOf := oldestAsOf(used); asOf != "" {
		out.AsOf = &asOf
	}
	return out, rounded, nil
}

// oldestAsOf 返回换算链里最早的汇率日期（交叉换算时取较旧的那条，提示汇率新旧）。
func oldestAsOf(used []RateUsed) string {
	out := ""
	for _, u := range used {
		if out == "" || u.AsOf < out {
			out = u.AsOf
		}
	}
	return out
}

// ---------- 自动拉取汇率 ----------

// FetchedRates 是从汇率源拉到的一组汇率：1 Base = Rates[code]。
type FetchedRates struct {
	Base   string
	AsOf   string // 上游给出的汇率日期 YYYY-MM-DD（不是拉取时间）
	Source string
	Rates  map[string]string // 十进制字符串
}

// RatesSyncStatus 是自动汇率的同步状态，存在 settings 表的 rates_sync 键里。
type RatesSyncStatus struct {
	AutoSync        bool    `json:"auto_sync"`
	Source          string  `json:"source"`
	LastAttemptAt   *string `json:"last_attempt_at"`
	LastSuccessAt   *string `json:"last_success_at"`
	AsOf            *string `json:"as_of"`
	Updated         int     `json:"updated"`
	LastError       *string `json:"last_error"`
	CurrencyCount   int     `json:"currency_count"`
	SupportedCount  int     `json:"supported_count"`
	DisplayCurrency *string `json:"display_currency"`
}

const ratesSyncKey = "rates_sync"

// GetRatesSyncStatus 读取自动汇率的同步状态。autoSync 由服务端配置传入。
func GetRatesSyncStatus(c *Ctx, autoSync bool) (*RatesSyncStatus, error) {
	out := &RatesSyncStatus{AutoSync: autoSync, Source: AutoRatesSource, SupportedCount: len(SupportedCurrencies)}
	m, err := previousSync(c)
	if err != nil {
		return nil, err
	}
	out.LastAttemptAt = anyString(m["last_attempt_at"])
	out.LastSuccessAt = anyString(m["last_success_at"])
	out.AsOf = anyString(m["as_of"])
	out.LastError = anyString(m["last_error"])
	if n, ok := m["updated"].(float64); ok {
		out.Updated = int(n)
	}
	var n int
	if err := c.q().QueryRowContext(c.goctx, `SELECT COUNT(*) FROM "exchange_rates" WHERE "exchange_rates"."source" = ?`, AutoRatesSource).Scan(&n); err != nil {
		return nil, err
	}
	out.CurrencyCount = n
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	out.DisplayCurrency = settings.DisplayCurrency
	return out, nil
}

func anyString(v any) *string {
	if s, ok := v.(string); ok && s != "" {
		return &s
	}
	return nil
}

func writeRatesSync(c *Ctx, status map[string]any) error {
	raw, err := json.Marshal(status)
	if err != nil {
		return err
	}
	value := JSONText{Raw: raw, Valid: true}
	at := FormatInstant(time.Now())
	existing, err := queryFirst[settingRow](c, tblSettings, `WHERE "settings"."key" = ?`, ratesSyncKey)
	if err != nil {
		return err
	}
	if existing != nil {
		_, err = c.exec(`UPDATE "settings" SET "value" = ?, "updated_at" = ? WHERE "settings"."key" = ?`, value, at, ratesSyncKey)
	} else {
		_, err = c.exec(`INSERT INTO "settings" ("key", "value", "updated_at") VALUES (?, ?, ?)`, ratesSyncKey, value, at)
	}
	return err
}

// previousSync 读取同步状态；没有或无法解析时返回空表。
func previousSync(c *Ctx) (map[string]any, error) {
	row, err := queryFirst[settingRow](c, tblSettings, `WHERE "settings"."key" = ?`, ratesSyncKey)
	if err != nil || row == nil || !row.Value.Valid {
		return map[string]any{}, err
	}
	m := map[string]any{}
	if json.Unmarshal(row.Value.Raw, &m) != nil || m == nil {
		return map[string]any{}, nil
	}
	return m, nil
}

// RecordRatesSyncFailure 记录一次拉取失败：只更新同步状态，不动已有汇率。
func RecordRatesSyncFailure(c *Ctx, cause string) error {
	return c.InTx(func() error {
		prev, err := previousSync(c)
		if err != nil {
			return err
		}
		prev["last_attempt_at"] = FormatInstant(time.Now())
		prev["last_error"] = cause
		return writeRatesSync(c, prev)
	})
}

// normalizeRate 把上游的汇率（可能是科学计数法或超过 6 位小数）规范成最多 6 位小数的正十进制字符串。
func normalizeRate(raw string) (string, bool) {
	r, ok := new(big.Rat).SetString(strings.TrimSpace(raw))
	if !ok || r.Sign() <= 0 {
		return "", false
	}
	scaled := new(big.Rat).Mul(r, new(big.Rat).SetInt(scaleFactor))
	units := new(big.Int).Quo(scaled.Num(), scaled.Denom())
	// 四舍五入到单位
	rem := new(big.Rat).Sub(scaled, new(big.Rat).SetInt(units))
	if rem.Cmp(big.NewRat(1, 2)) >= 0 {
		units.Add(units, big.NewInt(1))
	}
	if units.Sign() <= 0 {
		return "", false
	}
	return FromUnits(units, 0), true
}

// RatesUpsertResult 是一次自动汇率写入的结果。
type RatesUpsertResult struct {
	Updated int    `json:"updated"`
	AsOf    string `json:"as_of"`
	Source  string `json:"source"`
}

// UpsertFetchedRates 写入自动拉取的汇率：每个 USD→币种 只保留一条自动汇率（就地更新），
// 手工录入的汇率不动。只写 SupportedCurrencies 里的币种；不合法的值跳过。
func UpsertFetchedRates(c *Ctx, f FetchedRates) (*RatesUpsertResult, error) {
	if f.Base != AutoRatesBase {
		return nil, fmt.Errorf("自动汇率的基准币种应为 %s，实际为 %s", AutoRatesBase, f.Base)
	}
	if _, err := ParsePlainDate(f.AsOf); err != nil {
		return nil, fmt.Errorf("汇率日期无效：%q", f.AsOf)
	}
	source := f.Source
	if source == "" {
		source = AutoRatesSource
	}
	codes := append([]string(nil), SupportedCurrencies...)
	sort.Strings(codes)
	result := &RatesUpsertResult{AsOf: f.AsOf, Source: source}
	err := c.InTx(func() error {
		at := c.nowString()
		for _, code := range codes {
			if code == f.Base {
				continue
			}
			raw, ok := f.Rates[code]
			if !ok {
				continue
			}
			rate, ok := normalizeRate(raw)
			if !ok {
				continue
			}
			existing, err := queryFirst[ExchangeRate](c, tblExchangeRates,
				`WHERE "exchange_rates"."base_currency" = ? AND "exchange_rates"."quote_currency" = ? AND "exchange_rates"."source" = ?`,
				f.Base, code, source)
			if err != nil {
				return err
			}
			if existing != nil {
				if existing.Rate == rate && existing.AsOf == f.AsOf {
					continue
				}
				if _, err := c.exec(`UPDATE "exchange_rates" SET "rate" = ?, "as_of" = ?, "version" = "version" + 1, "updated_at" = ? WHERE "exchange_rates"."id" = ?`,
					rate, f.AsOf, at, existing.ID); err != nil {
					return err
				}
			} else {
				if _, err := c.exec(`INSERT INTO "exchange_rates" ("id", "version", "created_at", "updated_at", "base_currency", "quote_currency", "rate", "as_of", "source") VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)`,
					NewID("fx"), at, at, f.Base, code, rate, f.AsOf, source); err != nil {
					return err
				}
			}
			result.Updated++
		}
		now := FormatInstant(time.Now())
		return writeRatesSync(c, map[string]any{
			"last_attempt_at": now, "last_success_at": now, "as_of": f.AsOf,
			"updated": result.Updated, "last_error": nil,
		})
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// RatesSyncDue 判断距上次成功拉取是否已超过 interval（从没成功过也算到期）。
func RatesSyncDue(c *Ctx, interval time.Duration) (bool, error) {
	prev, err := previousSync(c)
	if err != nil {
		return false, err
	}
	last := anyString(prev["last_success_at"])
	if last == nil {
		// 失败后不要每分钟重试：距上次尝试不到 1 小时就先不拉
		if attempt := anyString(prev["last_attempt_at"]); attempt != nil {
			if t, err := time.Parse(time.RFC3339Nano, *attempt); err == nil && time.Since(t) < time.Hour {
				return false, nil
			}
		}
		return true, nil
	}
	t, err := time.Parse(time.RFC3339Nano, *last)
	if err != nil {
		return true, nil
	}
	if time.Since(t) < interval {
		return false, nil
	}
	if attempt := anyString(prev["last_attempt_at"]); attempt != nil {
		if at, err := time.Parse(time.RFC3339Nano, *attempt); err == nil && at.After(t) && time.Since(at) < time.Hour {
			return false, nil
		}
	}
	return true, nil
}

// ---------- 服务视觉标识 ----------

// ServiceVisual 是服务的图标与品牌色（预设或手动设置），列表、排行、日历统一使用。
type ServiceVisual struct {
	PresetKey  *string `json:"preset_key"`
	IconKey    *string `json:"icon_key"`
	BrandColor *string `json:"brand_color"`
}

func visualOf(s *Service) ServiceVisual {
	return ServiceVisual{PresetKey: s.PresetKey, IconKey: s.IconKey, BrandColor: s.BrandColor}
}
