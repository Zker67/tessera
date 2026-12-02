package core

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"strings"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// SHA256Hex 返回 UTF-8 编码后的 SHA-256 十六进制摘要。令牌和会话只存摘要，与 Node 版相同。
func SHA256Hex(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

// PasswordMatches 比较访问密码：先各自取哈希再比较，长度一致，避免时序泄露。
func PasswordMatches(input, expected string) bool {
	a := sha256.Sum256([]byte(input))
	b := sha256.Sum256([]byte(expected))
	return subtle.ConstantTimeCompare(a[:], b[:]) == 1
}

func randomToken(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(fmt.Sprintf("读取随机数失败: %v", err))
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// ---------- 界面会话 ----------

// SessionDays 是界面会话的有效天数。
const SessionDays = 30

// Session 是新建的会话：明文令牌只在这里返回一次。
type Session struct {
	Token     string `json:"token"`
	ExpiresAt string `json:"expires_at"`
}

// CreateSession 新建会话，同时清理已过期的会话。对应 createSession。
func CreateSession(c *Ctx) (*Session, error) {
	token := randomToken(32)
	now := c.Now()
	nowText := FormatInstant(now)
	expiresAt := FormatInstant(now.Add(time.Duration(24*SessionDays) * time.Hour))
	if _, err := c.exec(`INSERT INTO "sessions" ("id", "token_hash", "created_at", "expires_at") VALUES (?, ?, ?, ?)`,
		NewID("ses"), SHA256Hex(token), nowText, expiresAt); err != nil {
		return nil, err
	}
	if _, err := c.exec(`DELETE FROM "sessions" WHERE "sessions"."expires_at" < ?`, nowText); err != nil {
		return nil, err
	}
	return &Session{Token: token, ExpiresAt: expiresAt}, nil
}

// VerifySession 判断会话令牌是否有效（存在且未过期；按 ISO 字符串比较，与 Node 版相同）。
func VerifySession(c *Ctx, token string) (bool, error) {
	if token == "" {
		return false, nil
	}
	row, err := queryFirst[sessionRow](c, tblSessions, `WHERE "sessions"."token_hash" = ?`, SHA256Hex(token))
	if err != nil {
		return false, err
	}
	return row != nil && row.ExpiresAt > c.nowString(), nil
}

// DeleteSession 删除会话（退出登录）。
func DeleteSession(c *Ctx, token string) error {
	if token == "" {
		return nil
	}
	_, err := c.exec(`DELETE FROM "sessions" WHERE "sessions"."token_hash" = ?`, SHA256Hex(token))
	return err
}

// ---------- MCP 访问令牌 ----------

var createTokenSchema = zobject(
	field("name", zstr().trim().min(1, "").max(80)),
	field("scope", zenum(TokenScopeValues)),
)

// TokenInfo 是访问令牌的公开信息：不返回 token_hash；明文令牌只在创建时返回一次。
type TokenInfo struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Scope      string  `json:"scope"`
	CreatedAt  string  `json:"created_at"`
	LastUsedAt *string `json:"last_used_at"`
	RevokedAt  *string `json:"revoked_at"`
}

// CreatedToken 是新建的访问令牌（附带一次性的明文令牌）。
type CreatedToken struct {
	TokenInfo
	Token string `json:"token"`
}

func publicToken(row *accessTokenRow) TokenInfo {
	return TokenInfo{ID: row.ID, Name: row.Name, Scope: row.Scope, CreatedAt: row.CreatedAt, LastUsedAt: row.LastUsedAt, RevokedAt: row.RevokedAt}
}

// CreateAccessToken 新建 MCP 访问令牌（tsr_ 前缀）。input 为 { name, scope }。对应 createAccessToken。
func CreateAccessToken(c *Ctx, input any) (*CreatedToken, error) {
	data, err := parsePlain(createTokenSchema, input)
	if err != nil {
		return nil, err
	}
	token := "tsr_" + randomToken(24)
	row := accessTokenRow{
		ID: NewID("tok"), Name: qString(data, "name"), Scope: qString(data, "scope"),
		TokenHash: SHA256Hex(token), CreatedAt: c.nowString(),
	}
	err = c.InTx(func() error {
		if _, err := c.exec(`INSERT INTO "access_tokens" ("id", "name", "token_hash", "scope", "created_at", "last_used_at", "revoked_at") VALUES (?, ?, ?, ?, ?, ?, ?)`,
			row.ID, row.Name, row.TokenHash, row.Scope, row.CreatedAt, nil, nil); err != nil {
			return err
		}
		return writeAudit(c, "create", "access_tokens", row.ID, jscompat.Obj("name", row.Name, "scope", row.Scope))
	})
	if err != nil {
		return nil, err
	}
	return &CreatedToken{TokenInfo: publicToken(&row), Token: token}, nil
}

// ListAccessTokens 列出全部访问令牌（含已吊销的）。
func ListAccessTokens(c *Ctx) ([]TokenInfo, error) {
	rows, err := queryRows[accessTokenRow](c, tblAccessTokens, "")
	if err != nil {
		return nil, err
	}
	out := make([]TokenInfo, len(rows))
	for i := range rows {
		out[i] = publicToken(&rows[i])
	}
	return out, nil
}

// RevokeAccessToken 吊销访问令牌；已吊销的保持不变。
func RevokeAccessToken(c *Ctx, id string) (*TokenInfo, error) {
	return inTxValue(c, func() (*TokenInfo, error) {
		row, err := queryFirst[accessTokenRow](c, tblAccessTokens, whereID(tblAccessTokens), id)
		if err != nil {
			return nil, err
		}
		if row == nil {
			return nil, NotFound("访问令牌", id)
		}
		if !truthy(row.RevokedAt) {
			if _, err := c.exec(`UPDATE "access_tokens" SET "revoked_at" = ? WHERE "access_tokens"."id" = ?`, c.nowString(), id); err != nil {
				return nil, err
			}
			if err := writeAudit(c, "revoke", "access_tokens", id, jscompat.Obj("name", row.Name)); err != nil {
				return nil, err
			}
		}
		row, err = queryFirst[accessTokenRow](c, tblAccessTokens, whereID(tblAccessTokens), id)
		if err != nil {
			return nil, err
		}
		info := publicToken(row)
		return &info, nil
	})
}

// VerifyAccessToken 校验 MCP 令牌并记录最近使用时间；无效或已吊销返回 unauthorized。
// 与 Node 版相同，返回的是更新前读到的记录（last_used_at 为上一次使用时间）。
func VerifyAccessToken(c *Ctx, token string) (*TokenInfo, error) {
	row, err := queryFirst[accessTokenRow](c, tblAccessTokens,
		`WHERE ("access_tokens"."token_hash" = ? AND "access_tokens"."revoked_at" IS NULL)`, SHA256Hex(token))
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, NewDomainError(CodeUnauthorized, "访问令牌无效或已吊销", nil, false)
	}
	if _, err := c.exec(`UPDATE "access_tokens" SET "last_used_at" = ? WHERE "access_tokens"."id" = ?`, c.nowString(), row.ID); err != nil {
		return nil, err
	}
	info := publicToken(row)
	return &info, nil
}

// RequireWriteScope 检查令牌是否有写权限。
func RequireWriteScope(scope string) error {
	if scope != "write" {
		return NewDomainError(CodeForbidden, "当前令牌只有读取权限，不能修改数据", nil, false)
	}
	return nil
}

// ---------- 原生 App 设备令牌 ----------

// AppTokenPrefix 是 App 设备令牌的前缀，与 MCP 令牌（tsr_）区分，两种令牌互不越权。
const AppTokenPrefix = "tsa_"

var createAppDeviceSchema = zobject(
	field("device_name", zstr().trim().min(1, "").max(80)),
	field("platform", zenum(AppPlatformValues)),
)

// AppDevice 是 App 设备的公开信息：不返回 token_hash；明文令牌只在换取时返回一次。
type AppDevice struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Platform   string  `json:"platform"`
	CreatedAt  string  `json:"created_at"`
	LastUsedAt *string `json:"last_used_at"`
	RevokedAt  *string `json:"revoked_at"`
}

// CreatedAppDevice 是新登记的设备及其一次性明文令牌。
type CreatedAppDevice struct {
	Token  string    `json:"token"`
	Device AppDevice `json:"device"`
}

func publicDevice(row *appDeviceRow) AppDevice {
	return AppDevice{ID: row.ID, Name: row.Name, Platform: row.Platform, CreatedAt: row.CreatedAt, LastUsedAt: row.LastUsedAt, RevokedAt: row.RevokedAt}
}

func getDeviceRow(c *Ctx, id string) (*appDeviceRow, error) {
	return queryFirst[appDeviceRow](c, tblAppDevices, whereID(tblAppDevices), id)
}

// CreateAppDevice 登记设备并签发令牌（访问密码由入口层校验）。input 为 { device_name, platform }。
func CreateAppDevice(c *Ctx, input any) (*CreatedAppDevice, error) {
	data, err := parsePlain(createAppDeviceSchema, input)
	if err != nil {
		return nil, err
	}
	token := AppTokenPrefix + randomToken(24)
	row := appDeviceRow{
		ID: NewID("dev"), Name: qString(data, "device_name"), Platform: qString(data, "platform"),
		TokenHash: SHA256Hex(token), CreatedAt: c.nowString(),
	}
	err = c.InTx(func() error {
		if _, err := c.exec(`INSERT INTO "app_devices" ("id", "name", "platform", "token_hash", "created_at", "last_used_at", "revoked_at") VALUES (?, ?, ?, ?, ?, ?, ?)`,
			row.ID, row.Name, row.Platform, row.TokenHash, row.CreatedAt, nil, nil); err != nil {
			return err
		}
		return writeAudit(c, "create", "app_devices", row.ID, jscompat.Obj("name", row.Name, "platform", row.Platform))
	})
	if err != nil {
		return nil, err
	}
	return &CreatedAppDevice{Token: token, Device: publicDevice(&row)}, nil
}

// lastUsedInterval：最近使用时间最多每分钟写一次，避免每个请求都写库。
const lastUsedInterval = 60 * time.Second

// VerifyAppToken 校验 App 设备令牌；无效、已吊销或不是 tsa_ 前缀返回 unauthorized。
func VerifyAppToken(c *Ctx, token string) (*AppDevice, error) {
	var row *appDeviceRow
	if token != "" && strings.HasPrefix(token, AppTokenPrefix) {
		var err error
		row, err = queryFirst[appDeviceRow](c, tblAppDevices,
			`WHERE ("app_devices"."token_hash" = ? AND "app_devices"."revoked_at" IS NULL)`, SHA256Hex(token))
		if err != nil {
			return nil, err
		}
	}
	if row == nil {
		return nil, NewDomainError(CodeUnauthorized, "访问令牌无效或已吊销", nil, false)
	}
	now := c.Now()
	stale := !truthy(row.LastUsedAt)
	if !stale {
		last, err := ParseInstant(*row.LastUsedAt)
		if err != nil {
			return nil, err
		}
		stale = now.UnixMilli()-last.UnixMilli() >= lastUsedInterval.Milliseconds()
	}
	if stale {
		lastUsed := FormatInstant(now)
		if _, err := c.exec(`UPDATE "app_devices" SET "last_used_at" = ? WHERE "app_devices"."id" = ?`, lastUsed, row.ID); err != nil {
			return nil, err
		}
		updated := *row
		updated.LastUsedAt = &lastUsed
		device := publicDevice(&updated)
		return &device, nil
	}
	device := publicDevice(row)
	return &device, nil
}

// ListAppDevices 列出全部设备（含已吊销的），按登记时间排序。
func ListAppDevices(c *Ctx) ([]AppDevice, error) {
	rows, err := queryRows[appDeviceRow](c, tblAppDevices, "")
	if err != nil {
		return nil, err
	}
	out := make([]AppDevice, len(rows))
	for i := range rows {
		out[i] = publicDevice(&rows[i])
	}
	sortStable(out, func(a, b *AppDevice) bool { return jscompat.LocaleCompare(a.CreatedAt, b.CreatedAt) < 0 })
	return out, nil
}

// RevokeAppDevice 吊销设备令牌；已吊销的保持不变。
func RevokeAppDevice(c *Ctx, id string) (*AppDevice, error) {
	return inTxValue(c, func() (*AppDevice, error) {
		row, err := getDeviceRow(c, id)
		if err != nil {
			return nil, err
		}
		if row == nil {
			return nil, NotFound("App 设备", id)
		}
		if !truthy(row.RevokedAt) {
			if _, err := c.exec(`UPDATE "app_devices" SET "revoked_at" = ? WHERE "app_devices"."id" = ?`, c.nowString(), id); err != nil {
				return nil, err
			}
			if err := writeAudit(c, "revoke", "app_devices", id, jscompat.Obj("name", row.Name)); err != nil {
				return nil, err
			}
		}
		row, err = getDeviceRow(c, id)
		if err != nil {
			return nil, err
		}
		device := publicDevice(row)
		return &device, nil
	})
}
