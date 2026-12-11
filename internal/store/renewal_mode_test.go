package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

// 0006：auto_renew 改名为 renewal_mode（on → auto，off → none，其余不变），核对时间一并改名；
// 订阅了「预计扣费」的通知渠道同时订阅「手动续费」。数据均为虚构。
func TestRenewalModeMigration(t *testing.T) {
	migrations, err := Migrations()
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "before.db")
	raw, err := sql.Open("sqlite", file)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := raw.Exec(createMigrationsTableSQL); err != nil {
		t.Fatal(err)
	}
	applied := 0
	for _, m := range migrations {
		if m.Tag == "0006_renewal_mode" {
			break
		}
		for _, stmt := range m.Statements {
			if _, err := raw.Exec(stmt); err != nil {
				t.Fatalf("%s: %v", m.Tag, err)
			}
		}
		if _, err := raw.Exec(`INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES(?, ?)`, m.Hash, m.FolderMillis); err != nil {
			t.Fatal(err)
		}
		applied++
	}
	if applied != 6 {
		t.Fatalf("0006 之前应有 6 份迁移，实际 %d", applied)
	}
	seed := []string{
		`INSERT INTO "services" ("id", "version", "created_at", "updated_at", "name") VALUES ('svc_1', 1, 'x', 'x', '示例服务')`,
		`INSERT INTO "subscriptions" ("id", "version", "created_at", "updated_at", "service_id", "auto_renew", "auto_renew_checked_at") VALUES ('sub_on', 1, 'x', 'x', 'svc_1', 'on', '2027-01-02')`,
		`INSERT INTO "subscriptions" ("id", "version", "created_at", "updated_at", "service_id", "auto_renew") VALUES ('sub_off', 1, 'x', 'x', 'svc_1', 'off')`,
		`INSERT INTO "subscriptions" ("id", "version", "created_at", "updated_at", "service_id", "auto_renew") VALUES ('sub_na', 1, 'x', 'x', 'svc_1', 'not_applicable')`,
		`INSERT INTO "subscriptions" ("id", "version", "created_at", "updated_at", "service_id") VALUES ('sub_unknown', 1, 'x', 'x', 'svc_1')`,
		`INSERT INTO "notification_channels" ("id", "created_at", "updated_at", "name", "type", "config", "events", "active_since") VALUES ('nch_all', 'x', 'x', '全部', 'webhook', '{}', '["charge","expiry"]', 'x')`,
		`INSERT INTO "notification_channels" ("id", "created_at", "updated_at", "name", "type", "config", "events", "active_since") VALUES ('nch_expiry', 'x', 'x', '只看到期', 'webhook', '{}', '["expiry"]', 'x')`,
	}
	for _, stmt := range seed {
		if _, err := raw.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	raw.Close()

	db, err := Open(file)
	if err != nil {
		t.Fatalf("打开旧库失败: %v", err)
	}
	defer db.Close()
	assertSchema(t, schemaOf(t, db.SQL()), loadFreshSchema(t))

	want := map[string]string{"sub_on": "auto", "sub_off": "none", "sub_na": "not_applicable", "sub_unknown": "unknown"}
	for id, mode := range want {
		var got string
		if err := db.SQL().QueryRow(`SELECT renewal_mode FROM subscriptions WHERE id = ?`, id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != mode {
			t.Errorf("%s: renewal_mode = %q，应为 %q", id, got, mode)
		}
	}
	var checked sql.NullString
	if err := db.SQL().QueryRow(`SELECT renewal_checked_at FROM subscriptions WHERE id = 'sub_on'`).Scan(&checked); err != nil {
		t.Fatal(err)
	}
	if checked.String != "2027-01-02" {
		t.Errorf("renewal_checked_at = %q，应保留原值", checked.String)
	}
	events := map[string]string{"nch_all": `["charge","expiry","manual_renewal"]`, "nch_expiry": `["expiry"]`}
	for id, wantEvents := range events {
		var got string
		if err := db.SQL().QueryRow(`SELECT events FROM notification_channels WHERE id = ?`, id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != wantEvents {
			t.Errorf("%s: events = %s，应为 %s", id, got, wantEvents)
		}
	}
}
