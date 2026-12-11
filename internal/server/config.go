// Package server 是 Tessera 的 HTTP 入口：REST API（/api）、MCP（/mcp，Streamable HTTP）和提醒调度。
// 行为对照 Node 版服务端（提交 bf6b048，MCP TS SDK v2）：路由、状态码、响应体、错误格式、
// Cookie 会话、来源检查、限速和环境变量都与 Node 版一致；差异见 README.md。
package server

import (
	"errors"
	"fmt"
	"math"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// NtfyConfig 是 ntfy 推送配置。Token 为空表示不带 Authorization 头。
type NtfyConfig struct {
	URL   string
	Token string
}

// Config 是服务配置，对应 Node 版 config.ts 的 ServerConfig（去掉了 webDist：不再托管前端）。
type Config struct {
	Port         int
	Host         string
	Password     string // 访问密码：界面登录和换取 App 令牌用，只放在环境变量里，不入库
	DatabaseFile string
	BackupDir    string
	CookieSecure bool        // 部署在 HTTPS 反向代理后面时为 true，会话 Cookie 带 Secure
	Ntfy         *NtfyConfig // 未设置 NTFY_URL 时为 nil
	// SchedulerInterval 是提醒调度间隔（按 Node 的 setInterval 规则：不是 1–2147483647 毫秒时取 1 毫秒）
	SchedulerInterval float64 // 毫秒
	// Warnings 是启动时要打印的提示（例如设置了已经不再支持的 TESSERA_WEB_DIST）
	Warnings []string
	// 自动汇率（2026-12-09）：RatesAutoSync 为 false 时不自动拉取（仍可手动刷新）；
	// RatesURL 是以 USD 为基准的汇率接口（open.er-api.com 格式）；RatesInterval 是两次拉取的间隔
	RatesAutoSync bool
	RatesURL      string
	RatesInterval time.Duration
	// 定时备份（2026-12-10）：BackupInterval 为 0 表示关闭（默认）；BackupKeep 是保留的自动备份份数，0 表示不清理
	BackupInterval time.Duration
	BackupKeep     int
	// TrustedProxies 决定登录限速取哪个来源地址：沿 X-Forwarded-For 从右往左跳过这些代理
	TrustedProxies *TrustedProxies
}

// TrustedProxies 是可信代理的地址范围。Loopback / Private 对应关键字 loopback、private。
type TrustedProxies struct {
	Loopback bool
	Private  bool
	Prefixes []netip.Prefix
}

// Trusts 判断一个地址（不带端口）是否是可信代理；解析不了的地址不可信。t 为 nil 时只信任回环地址。
func (t *TrustedProxies) Trusts(addr string) bool {
	ip, err := netip.ParseAddr(addr)
	if err != nil {
		return false
	}
	ip = ip.Unmap()
	if t == nil {
		return ip.IsLoopback()
	}
	if (t.Loopback && ip.IsLoopback()) || (t.Private && ip.IsPrivate()) {
		return true
	}
	for _, p := range t.Prefixes {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

// parseTrustedProxies 解析逗号分隔的列表：关键字 loopback、private，或者 IP、CIDR；空串按 loopback。
func parseTrustedProxies(raw string) (*TrustedProxies, error) {
	t := &TrustedProxies{}
	if strings.TrimSpace(raw) == "" {
		t.Loopback = true
		return t, nil
	}
	for _, item := range strings.Split(raw, ",") {
		item = strings.TrimSpace(item)
		switch {
		case item == "":
			continue
		case strings.EqualFold(item, "loopback"):
			t.Loopback = true
		case strings.EqualFold(item, "private"):
			t.Private = true
		case strings.Contains(item, "/"):
			p, err := netip.ParsePrefix(item)
			if err != nil {
				return nil, fmt.Errorf("TESSERA_TRUSTED_PROXIES 里的 %q 不是有效的 CIDR", item)
			}
			t.Prefixes = append(t.Prefixes, p.Masked())
		default:
			ip, err := netip.ParseAddr(item)
			if err != nil {
				return nil, fmt.Errorf("TESSERA_TRUSTED_PROXIES 里的 %q 不是 loopback、private、IP 或 CIDR", item)
			}
			ip = ip.Unmap()
			t.Prefixes = append(t.Prefixes, netip.PrefixFrom(ip, ip.BitLen()))
		}
	}
	return t, nil
}

// intEnv 读取一个整数环境变量，必须在 [min, max] 之间。
func intEnv(name, raw string, min, max int) (int, error) {
	n := jscompat.StringToNumber(raw)
	if math.IsNaN(n) || n != math.Trunc(n) || n < float64(min) || n > float64(max) {
		return 0, fmt.Errorf("%s 应为 %d–%d 的整数，实际为 %q", name, min, max, raw)
	}
	return int(n), nil
}

// DefaultRatesURL 是默认的汇率源：open.er-api.com 免费接口，不需要 key，以 USD 为基准每日更新。
const DefaultRatesURL = "https://open.er-api.com/v6/latest/USD"

// ErrPassword 是访问密码不满足要求时的错误，提示文字与 Node 版相同。
var ErrPassword = errors.New("请设置环境变量 TESSERA_PASSWORD（访问密码，至少 8 个字符），见 docs/operations.md")

// LoadConfig 按 Node 版 loadConfig 的规则读取环境变量；lookup 为 nil 时读取进程环境变量。
//   - TESSERA_PASSWORD：至少 8 个字符（按 JavaScript 的 length，即 UTF-16 代码单元计数），否则拒绝启动
//   - TESSERA_DATA_DIR：数据目录，默认 data（相对当前目录），数据库为 tessera.db，备份在 backups/
//   - PORT：默认 3000，按 Number() 转换，必须是 0–65535 的整数（0 表示随机端口）
//   - HOST：默认 127.0.0.1
//   - COOKIE_SECURE：等于 "true" 时 Cookie 带 Secure
//   - NTFY_URL、NTFY_TOKEN：ntfy 推送地址和令牌
//   - TESSERA_SCHEDULER_INTERVAL_MS：提醒调度间隔，默认 60000
//   - TESSERA_RATES_AUTO_SYNC：等于 "false" 时关闭自动拉取汇率，默认开启
//   - TESSERA_RATES_URL：汇率接口地址，默认 DefaultRatesURL
//   - TESSERA_RATES_INTERVAL_HOURS：自动拉取间隔（小时，1–720 的整数），默认 24
//   - TESSERA_BACKUP_INTERVAL_HOURS：定时备份间隔（小时，0–720 的整数），默认 0 即关闭
//   - TESSERA_BACKUP_KEEP：保留的自动备份份数（0–1000 的整数），默认 14，0 表示不清理
//   - TESSERA_TRUSTED_PROXIES：可信代理，逗号分隔的 loopback、private、IP 或 CIDR，默认 loopback
func LoadConfig(lookup func(string) (string, bool)) (*Config, error) {
	if lookup == nil {
		lookup = os.LookupEnv
	}
	get := func(name, fallback string) string {
		if v, ok := lookup(name); ok {
			return v
		}
		return fallback
	}
	password := get("TESSERA_PASSWORD", "")
	if jscompat.UTF16Len(password) < 8 {
		return nil, ErrPassword
	}
	dataDir, err := filepath.Abs(get("TESSERA_DATA_DIR", "data"))
	if err != nil {
		return nil, err
	}
	rawPort := get("PORT", "3000")
	port := jscompat.StringToNumber(rawPort)
	if math.IsNaN(port) || port != math.Trunc(port) || port < 0 || port > 65535 {
		return nil, fmt.Errorf("PORT 应为 0–65535 的整数，实际为 %q", rawPort)
	}
	cfg := &Config{
		Port:              int(port),
		Host:              get("HOST", "127.0.0.1"),
		Password:          password,
		DatabaseFile:      filepath.Join(dataDir, "tessera.db"),
		BackupDir:         filepath.Join(dataDir, "backups"),
		CookieSecure:      get("COOKIE_SECURE", "") == "true",
		SchedulerInterval: jscompat.StringToNumber(get("TESSERA_SCHEDULER_INTERVAL_MS", "60000")),
	}
	cfg.RatesAutoSync = get("TESSERA_RATES_AUTO_SYNC", "true") != "false"
	cfg.RatesURL = get("TESSERA_RATES_URL", DefaultRatesURL)
	if cfg.RatesURL == "" {
		cfg.RatesURL = DefaultRatesURL
	}
	rawHours := get("TESSERA_RATES_INTERVAL_HOURS", "24")
	hours := jscompat.StringToNumber(rawHours)
	if math.IsNaN(hours) || hours != math.Trunc(hours) || hours < 1 || hours > 720 {
		return nil, fmt.Errorf("TESSERA_RATES_INTERVAL_HOURS 应为 1–720 的整数，实际为 %q", rawHours)
	}
	cfg.RatesInterval = time.Duration(hours) * time.Hour
	backupHours, err := intEnv("TESSERA_BACKUP_INTERVAL_HOURS", get("TESSERA_BACKUP_INTERVAL_HOURS", "0"), 0, 720)
	if err != nil {
		return nil, err
	}
	cfg.BackupInterval = time.Duration(backupHours) * time.Hour
	if cfg.BackupKeep, err = intEnv("TESSERA_BACKUP_KEEP", get("TESSERA_BACKUP_KEEP", "14"), 0, 1000); err != nil {
		return nil, err
	}
	if cfg.TrustedProxies, err = parseTrustedProxies(get("TESSERA_TRUSTED_PROXIES", "")); err != nil {
		return nil, err
	}
	if url := get("NTFY_URL", ""); url != "" {
		cfg.Ntfy = &NtfyConfig{URL: url, Token: get("NTFY_TOKEN", "")}
	}
	if v, ok := lookup("TESSERA_WEB_DIST"); ok && v != "" {
		cfg.Warnings = append(cfg.Warnings, "TESSERA_WEB_DIST 已不再支持：Go 版服务端只提供 /api 和 /mcp，不托管前端，已忽略该变量")
	}
	return cfg, nil
}
