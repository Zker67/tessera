package server

import (
	"errors"
	"path/filepath"
	"testing"
	"time"
)

func env(vars map[string]string) func(string) (string, bool) {
	return func(k string) (string, bool) { v, ok := vars[k]; return v, ok }
}

func TestLoadConfig(t *testing.T) {
	t.Run("访问密码少于 8 个字符时拒绝启动", func(t *testing.T) {
		for _, pw := range []string{"", "1234567", "七个字的密码啊"} {
			if _, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": pw})); !errors.Is(err, ErrPassword) {
				t.Errorf("密码 %q：期望 ErrPassword，实际 %v", pw, err)
			}
		}
		if _, err := LoadConfig(env(map[string]string{})); !errors.Is(err, ErrPassword) {
			t.Error("未设置密码时应拒绝启动")
		}
		// 按 UTF-16 长度计数：4 个 emoji 是 8 个代码单元
		if _, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "😀😀😀😀"})); err != nil {
			t.Errorf("8 个 UTF-16 代码单元应通过: %v", err)
		}
	})

	t.Run("默认值与 config.ts 相同", func(t *testing.T) {
		cfg, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678"}))
		if err != nil {
			t.Fatal(err)
		}
		data, _ := filepath.Abs("data")
		if cfg.Port != 3000 || cfg.Host != "127.0.0.1" || cfg.CookieSecure || cfg.Ntfy != nil ||
			cfg.SchedulerInterval != 60000 || cfg.DatabaseFile != filepath.Join(data, "tessera.db") ||
			cfg.BackupDir != filepath.Join(data, "backups") || len(cfg.Warnings) != 0 {
			t.Fatalf("默认配置 %+v", cfg)
		}
	})

	t.Run("各项环境变量", func(t *testing.T) {
		cfg, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678", "PORT": "0x10", "HOST": "0.0.0.0",
			"COOKIE_SECURE": "true", "NTFY_URL": "https://ntfy.example/t", "NTFY_TOKEN": "tk",
			"TESSERA_SCHEDULER_INTERVAL_MS": "abc", "TESSERA_WEB_DIST": "dist"}))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.Port != 16 || cfg.Host != "0.0.0.0" || !cfg.CookieSecure || cfg.Ntfy == nil ||
			cfg.Ntfy.Token != "tk" || len(cfg.Warnings) != 1 {
			t.Fatalf("配置 %+v", cfg)
		}
		// 间隔不是数字时与 setInterval 相同，按 1 毫秒执行
		if got := schedulerPeriod(cfg.SchedulerInterval); got != time.Millisecond {
			t.Fatalf("间隔 %v", got)
		}
		if got := schedulerPeriod(1500); got != 1500*time.Millisecond {
			t.Fatalf("间隔 %v", got)
		}
		cfg, _ = LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678", "COOKIE_SECURE": "TRUE", "NTFY_URL": ""}))
		if cfg.CookieSecure || cfg.Ntfy != nil {
			t.Fatalf("COOKIE_SECURE 只认 true，空的 NTFY_URL 视为未配置：%+v", cfg)
		}
	})

	t.Run("PORT 不是 0–65535 的整数时拒绝启动", func(t *testing.T) {
		for _, port := range []string{"abc", "3000.5", "-1", "65536"} {
			if _, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678", "PORT": port})); err == nil {
				t.Errorf("PORT=%q 应报错", port)
			}
		}
	})
}

func TestRatesConfig(t *testing.T) {
	cfg, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678"}))
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.RatesAutoSync || cfg.RatesURL != DefaultRatesURL || cfg.RatesInterval != 24*time.Hour {
		t.Fatalf("自动汇率默认值 %+v", cfg)
	}
	cfg, err = LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678", "TESSERA_RATES_AUTO_SYNC": "false",
		"TESSERA_RATES_URL": "http://127.0.0.1:9/rates", "TESSERA_RATES_INTERVAL_HOURS": "6"}))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.RatesAutoSync || cfg.RatesURL != "http://127.0.0.1:9/rates" || cfg.RatesInterval != 6*time.Hour {
		t.Fatalf("自动汇率配置 %+v", cfg)
	}
	for _, h := range []string{"0", "1.5", "abc", "721"} {
		if _, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678", "TESSERA_RATES_INTERVAL_HOURS": h})); err == nil {
			t.Errorf("TESSERA_RATES_INTERVAL_HOURS=%q 应报错", h)
		}
	}
}

func TestNtfyURL(t *testing.T) {
	got, err := ntfyURL("https://ntfy.example/topic?b=1&title=old&title=x&a=%E4%BD%A0#f", "Tessera · 服务到期")
	if err != nil {
		t.Fatal(err)
	}
	want := "https://ntfy.example/topic?b=1&title=Tessera+%C2%B7+%E6%9C%8D%E5%8A%A1%E5%88%B0%E6%9C%9F&a=%E4%BD%A0&tags=calendar#f"
	if got != want {
		t.Fatalf("ntfyURL =\n%s\n期望\n%s", got, want)
	}
	if _, err := ntfyURL("not a url", "x"); err == nil || err.Error() != "Invalid URL" {
		t.Fatalf("无效地址应报 Invalid URL，实际 %v", err)
	}
}
