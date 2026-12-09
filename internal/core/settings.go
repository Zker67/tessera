package core

import (
	"fmt"
	"os"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// AppSettings 是应用设置，对应 Node 版 settings.ts。
type AppSettings struct {
	// 没有时区的日期按此时区换算；换算结果会标注"时区为推定"
	TimeZone string `json:"time_zone"`
	// 费用摘要的换算展示币种；没设置过时默认 CNY（2026-12-09 起），显式设为 null 表示不换算、只按原币分别汇总
	DisplayCurrency *string `json:"display_currency"`
	// 余额观测超过此天数视为需要核对
	BalanceStaleDays int64 `json:"balance_stale_days"`
}

// DefaultDisplayCurrency 是没设置过展示币种时的默认值。
const DefaultDisplayCurrency = "CNY"

// defaultSettings 与 Node 版 DEFAULTS 相同（展示币种除外：默认 CNY）：时区取环境变量 TESSERA_TIMEZONE（设置了就用，哪怕为空），
// 否则为 Asia/Shanghai。
func defaultSettings() AppSettings {
	tz, ok := os.LookupEnv("TESSERA_TIMEZONE")
	if !ok {
		tz = "Asia/Shanghai"
	}
	return AppSettings{TimeZone: tz, DisplayCurrency: strPtr(DefaultDisplayCurrency), BalanceStaleDays: 30}
}

var settingsPatchSchema = zobject(
	field("time_zone", zstr().refine(IsValidTimeZone, "无效的 IANA 时区，例如 Asia/Shanghai")),
	field("display_currency", znull(currency())),
	field("balance_stale_days", znum().int().min(1).max(3650)),
).partial()

// GetSettings 读取设置：库里没有的项取默认值。对应 getSettings。
func GetSettings(c *Ctx) (AppSettings, error) { return getSettings(c) }

func getSettings(c *Ctx) (AppSettings, error) {
	result := defaultSettings()
	rows, err := queryRows[settingRow](c, tblSettings, "")
	if err != nil {
		return AppSettings{}, err
	}
	for _, row := range rows {
		if err := applySetting(&result, row); err != nil {
			return AppSettings{}, err
		}
	}
	return result, nil
}

// applySetting 把一行设置写进结果；不认识的键（如 reminder_defaults_seeded）忽略。
func applySetting(s *AppSettings, row settingRow) error {
	value, err := row.Value.Decode()
	if err != nil {
		return fmt.Errorf("设置项 %s 的值无法解析: %w", row.Key, err)
	}
	switch row.Key {
	case "time_zone":
		tz, ok := value.(string)
		if !ok {
			return fmt.Errorf("设置项 time_zone 的值无效")
		}
		s.TimeZone = tz
	case "display_currency":
		switch v := value.(type) {
		case nil:
			s.DisplayCurrency = nil
		case string:
			s.DisplayCurrency = &v
		default:
			return fmt.Errorf("设置项 display_currency 的值无效")
		}
	case "balance_stale_days":
		f, ok := value.(float64)
		if !ok || !jscompat.IsInteger(f) {
			return fmt.Errorf("设置项 balance_stale_days 的值无效")
		}
		s.BalanceStaleDays = int64(f)
	}
	return nil
}

// UpdateSettings 部分更新设置并返回更新后的全部设置。对应 updateSettings：
// 校验失败返回 validation_failed；updated_at 与 Node 版一样取真实时钟。
func UpdateSettings(c *Ctx, patch any) (AppSettings, error) {
	data, err := parsePlain(settingsPatchSchema, patch)
	if err != nil {
		return AppSettings{}, err
	}
	at := FormatInstant(time.Now())
	err = c.InTx(func() error {
		for _, key := range data.Keys() {
			value, err := jsonTextOf(data.Value(key))
			if err != nil {
				return err
			}
			existing, err := queryFirst[settingRow](c, tblSettings, `WHERE "settings"."key" = ?`, key)
			if err != nil {
				return err
			}
			if existing != nil {
				_, err = c.exec(`UPDATE "settings" SET "value" = ?, "updated_at" = ? WHERE "settings"."key" = ?`, value, at, key)
			} else {
				_, err = c.exec(`INSERT INTO "settings" ("key", "value", "updated_at") VALUES (?, ?, ?)`, key, value, at)
			}
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return AppSettings{}, err
	}
	return getSettings(c)
}
