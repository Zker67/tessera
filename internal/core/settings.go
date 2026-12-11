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
	// 只有日期的事件在提前 N 天当天的这个时间（上面的时区，24 小时制 HH:MM）提醒，默认 09:00（2026-12-11）
	ReminderTime string `json:"reminder_time"`
}

// DefaultReminderTime 是没设置过提醒时间时的默认值。
const DefaultReminderTime = "09:00"

// ParseClock 解析 24 小时制的 HH:MM（两位小时、两位分钟）。
func ParseClock(s string) (hour, minute int, ok bool) {
	if len(s) != 5 || s[2] != ':' {
		return 0, 0, false
	}
	for _, i := range []int{0, 1, 3, 4} {
		if s[i] < '0' || s[i] > '9' {
			return 0, 0, false
		}
	}
	hour = int(s[0]-'0')*10 + int(s[1]-'0')
	minute = int(s[3]-'0')*10 + int(s[4]-'0')
	if hour > 23 || minute > 59 {
		return 0, 0, false
	}
	return hour, minute, true
}

func isClock(s string) bool {
	_, _, ok := ParseClock(s)
	return ok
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
	return AppSettings{TimeZone: tz, DisplayCurrency: strPtr(DefaultDisplayCurrency), BalanceStaleDays: 30, ReminderTime: DefaultReminderTime}
}

var settingsPatchSchema = zobject(
	field("time_zone", zstr().refine(IsValidTimeZone, "无效的 IANA 时区，例如 Asia/Shanghai")),
	field("display_currency", znull(currency())),
	field("balance_stale_days", znum().int().min(1).max(3650)),
	field("reminder_time", zstr().refine(isClock, "应为 24 小时制的 HH:MM，例如 09:00")),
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
	case "reminder_time":
		v, ok := value.(string)
		if !ok || !isClock(v) {
			return fmt.Errorf("设置项 reminder_time 的值无效")
		}
		s.ReminderTime = v
	}
	return nil
}

// UpdateSettings 部分更新设置并返回更新后的全部设置。对应 updateSettings：
// 校验失败返回 validation_failed；updated_at 与 Node 版一样取真实时钟。
// 改了时区或提醒时间时，在同一事务里重算还没发出的提醒（计划时间跟着变）。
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
		if data.Has("time_zone") || data.Has("reminder_time") {
			if _, err := syncReminderJobs(c); err != nil {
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
