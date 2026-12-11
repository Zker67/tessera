package core

import (
	"encoding/json"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 通知渠道（2026-12-11，SV18，见 docs/product-scope.md「多渠道通知」）：外部通知在客户端里配置，
// 每个渠道订阅一组事件；提醒规则只决定「什么事件、提前几天」，站内提醒照旧。
// 渠道的密钥字段只写不读：公开视图只说明「已设置」，不回传明文，操作历史里也不记值。

// NotificationChannelTypes 是支持的渠道类型。
var NotificationChannelTypes = []string{"telegram", "wecom_robot", "feishu_app", "webhook"}

// ChannelTypeLabels 是渠道类型的中文名（错误信息和测试消息里用）。
var ChannelTypeLabels = map[string]string{
	"telegram":    "Telegram",
	"wecom_robot": "企业微信群机器人",
	"feishu_app":  "飞书应用机器人",
	"webhook":     "Webhook",
}

// FeishuReceiveIDTypes 是飞书发消息接口 receive_id_type 的取值。
var FeishuReceiveIDTypes = []string{"open_id", "user_id", "union_id", "email", "chat_id"}

type channelFieldKind int

const (
	fieldText channelFieldKind = iota
	fieldURL
	fieldEnum
	fieldHeaders
)

type channelField struct {
	key      string
	kind     channelFieldKind
	secret   bool
	required bool
	options  []string
	def      string
}

// channelSpecs 是各类型的配置字段（顺序即公开视图和校验的顺序）。
var channelSpecs = map[string][]channelField{
	"telegram": {
		{key: "bot_token", secret: true, required: true},
		{key: "chat_id", required: true},
	},
	"wecom_robot": {
		// 地址里带着 key，等同密钥
		{key: "webhook_url", kind: fieldURL, secret: true, required: true},
	},
	"feishu_app": {
		{key: "app_id", required: true},
		{key: "app_secret", secret: true, required: true},
		{key: "receive_id_type", kind: fieldEnum, options: FeishuReceiveIDTypes, def: "open_id"},
		{key: "receive_id", required: true},
	},
	"webhook": {
		{key: "url", kind: fieldURL, required: true},
		// 自定义请求头（例如 Authorization），值可能是密钥，整体按密钥处理
		{key: "headers", kind: fieldHeaders, secret: true},
	},
}

const (
	channelNameMax  = 40
	channelValueMax = 2000
	maxHeaders      = 20
)

type notificationChannelRow struct {
	ID          string  `json:"id"`
	CreatedAt   string  `json:"created_at"`
	UpdatedAt   string  `json:"updated_at"`
	Name        string  `json:"name"`
	Type        string  `json:"type"`
	Enabled     bool    `json:"enabled"`
	Config      string  `json:"config"`
	Events      string  `json:"events"`
	ActiveSince string  `json:"active_since"`
	LastSentAt  *string `json:"last_sent_at"`
	LastErrorAt *string `json:"last_error_at"`
	LastError   *string `json:"last_error"`
}

var tblNotificationChannels = newTable("notification_channels", notificationChannelRow{})

// channelConfig 是存库的配置：文本字段为 string，请求头为 map[string]string。
type channelConfig map[string]any

func (cfg channelConfig) str(key string) string {
	s, _ := cfg[key].(string)
	return s
}

func (cfg channelConfig) headers() map[string]string {
	out := map[string]string{}
	switch h := cfg["headers"].(type) {
	case map[string]string:
		for k, v := range h {
			out[k] = v
		}
	case map[string]any:
		for k, v := range h {
			if s, ok := v.(string); ok {
				out[k] = s
			}
		}
	}
	return out
}

func parseChannelConfig(text string) channelConfig {
	cfg := channelConfig{}
	_ = json.Unmarshal([]byte(text), &cfg)
	return cfg
}

func parseChannelEvents(text string) []string {
	var events []string
	_ = json.Unmarshal([]byte(text), &events)
	return events
}

// NotificationChannel 是渠道的公开视图。Config 只含非密钥字段；Secrets 说明哪些密钥字段已设置。
type NotificationChannel struct {
	ID          string           `json:"id"`
	Name        string           `json:"name"`
	Type        string           `json:"type"`
	Enabled     bool             `json:"enabled"`
	Events      []string         `json:"events"`
	Config      *jscompat.Object `json:"config"`
	Secrets     *jscompat.Object `json:"secrets"`
	ActiveSince string           `json:"active_since"`
	LastSentAt  *string          `json:"last_sent_at"`
	LastErrorAt *string          `json:"last_error_at"`
	LastError   *string          `json:"last_error"`
	CreatedAt   string           `json:"created_at"`
	UpdatedAt   string           `json:"updated_at"`
}

func publicChannel(row *notificationChannelRow) NotificationChannel {
	cfg := parseChannelConfig(row.Config)
	config := jscompat.NewObject()
	secrets := jscompat.NewObject()
	for _, f := range channelSpecs[row.Type] {
		if f.secret {
			set := false
			if f.kind == fieldHeaders {
				set = len(cfg.headers()) > 0
			} else {
				set = cfg.str(f.key) != ""
			}
			secrets.Set(f.key, set)
			continue
		}
		config.Set(f.key, cfg.str(f.key))
	}
	events := parseChannelEvents(row.Events)
	if events == nil {
		events = []string{}
	}
	return NotificationChannel{
		ID: row.ID, Name: row.Name, Type: row.Type, Enabled: row.Enabled, Events: events,
		Config: config, Secrets: secrets, ActiveSince: row.ActiveSince,
		LastSentAt: row.LastSentAt, LastErrorAt: row.LastErrorAt, LastError: row.LastError,
		CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt,
	}
}

// ReminderEventTypes 是渠道可以订阅的事件（与 DefaultRules 的顺序相同）。
func ReminderEventTypes() []string {
	out := make([]string, len(DefaultRules))
	for i, r := range DefaultRules {
		out[i] = r.EventType
	}
	return out
}

// ---------- 校验 ----------

type issueList []FieldIssue

func (l *issueList) add(field, message string) {
	*l = append(*l, FieldIssue{Field: field, Message: message})
}

func parseChannelName(v any, issues *issueList) (string, bool) {
	s, ok := v.(string)
	if !ok {
		issues.add("name", "应为字符串")
		return "", false
	}
	s = strings.TrimSpace(s)
	switch {
	case s == "":
		issues.add("name", "不能为空")
		return "", false
	case utf8.RuneCountInString(s) > channelNameMax:
		issues.add("name", fmt.Sprintf("最多 %d 个字符", channelNameMax))
		return "", false
	}
	return s, true
}

func parseChannelEventsInput(v any, issues *issueList) ([]string, bool) {
	arr, ok := v.([]any)
	if !ok {
		issues.add("events", "应为事件类型数组")
		return nil, false
	}
	known := ReminderEventTypes()
	picked := map[string]bool{}
	for i, item := range arr {
		s, ok := item.(string)
		if !ok || !slices.Contains(known, s) {
			issues.add(fmt.Sprintf("events.%d", i), "应为 "+strings.Join(known, "、")+" 之一")
			return nil, false
		}
		picked[s] = true
	}
	// 按固定顺序保存，去重
	out := []string{}
	for _, e := range known {
		if picked[e] {
			out = append(out, e)
		}
	}
	return out, true
}

func validHTTPURL(s string) bool {
	u, err := url.Parse(s)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

func validHeaderName(name string) bool {
	if name == "" || len(name) > 100 {
		return false
	}
	for _, r := range name {
		// RFC 9110 token 字符
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || strings.ContainsRune("!#$%&'*+-.^_`|~", r)) {
			return false
		}
	}
	return true
}

// applyChannelConfig 把输入的配置写进 cfg。partial 为 true 时（修改）没出现的字段保持原样，
// 密钥字段传空串或 null 也保持原样；为 false 时（新建）必填字段必须出现。
func applyChannelConfig(typ string, cfg channelConfig, input any, partial bool, issues *issueList) {
	specs := channelSpecs[typ]
	obj, ok := input.(*jscompat.Object)
	if !ok {
		if partial && (input == nil || jscompat.IsUndefined(input)) {
			return
		}
		issues.add("config", "应为对象")
		return
	}
	for _, key := range obj.Keys() {
		if !slices.ContainsFunc(specs, func(f channelField) bool { return f.key == key }) {
			issues.add("config."+key, "不认识的字段")
		}
	}
	for _, f := range specs {
		field := "config." + f.key
		raw, present := obj.Get(f.key)
		if present && raw == nil {
			present = false
		}
		if f.kind == fieldHeaders {
			if !present {
				continue
			}
			h, ok := raw.(*jscompat.Object)
			if !ok {
				issues.add(field, "应为对象：请求头名 → 值")
				continue
			}
			if h.Len() > maxHeaders {
				issues.add(field, fmt.Sprintf("最多 %d 个请求头", maxHeaders))
				continue
			}
			headers := map[string]string{}
			for _, name := range h.Keys() {
				v, ok := h.Value(name).(string)
				switch {
				case !validHeaderName(name):
					issues.add(field, fmt.Sprintf("请求头名 %q 无效", name))
				case !ok:
					issues.add(field+"."+name, "应为字符串")
				case strings.ContainsAny(v, "\r\n") || len(v) > channelValueMax:
					issues.add(field+"."+name, "不能包含换行，最长 2000 个字符")
				default:
					headers[name] = v
				}
			}
			cfg["headers"] = headers
			continue
		}
		if !present {
			if !partial {
				if f.required {
					issues.add(field, "必填")
				} else if f.def != "" {
					cfg[f.key] = f.def
				}
			}
			continue
		}
		s, ok := raw.(string)
		if !ok {
			issues.add(field, "应为字符串")
			continue
		}
		s = strings.TrimSpace(s)
		if s == "" {
			switch {
			case partial && f.secret:
				// 修改时密钥留空 = 不改
			case f.required:
				issues.add(field, "必填")
			case f.def != "":
				cfg[f.key] = f.def
			default:
				delete(cfg, f.key)
			}
			continue
		}
		if len(s) > channelValueMax || strings.ContainsAny(s, "\r\n") {
			issues.add(field, "不能包含换行，最长 2000 个字符")
			continue
		}
		switch f.kind {
		case fieldURL:
			if !validHTTPURL(s) {
				issues.add(field, "应为 http:// 或 https:// 开头的地址")
				continue
			}
		case fieldEnum:
			if !slices.Contains(f.options, s) {
				issues.add(field, "应为 "+strings.Join(f.options, "、")+" 之一")
				continue
			}
		}
		cfg[f.key] = s
	}
}

func encodeJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err) // 只编码 map / 切片，不会失败
	}
	return string(b)
}

// ---------- 读写 ----------

func loadChannelRow(c *Ctx, id string) (*notificationChannelRow, error) {
	row, err := queryFirst[notificationChannelRow](c, tblNotificationChannels, whereID(tblNotificationChannels), id)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, NotFound("通知渠道", id)
	}
	return row, nil
}

// ListNotificationChannels 按创建时间列出全部渠道。
func ListNotificationChannels(c *Ctx) ([]NotificationChannel, error) {
	rows, err := queryRows[notificationChannelRow](c, tblNotificationChannels, `ORDER BY "notification_channels"."created_at" ASC`)
	if err != nil {
		return nil, err
	}
	out := make([]NotificationChannel, len(rows))
	for i := range rows {
		out[i] = publicChannel(&rows[i])
	}
	return out, nil
}

// GetNotificationChannel 读取一个渠道的公开视图。
func GetNotificationChannel(c *Ctx, id string) (*NotificationChannel, error) {
	row, err := loadChannelRow(c, id)
	if err != nil {
		return nil, err
	}
	ch := publicChannel(row)
	return &ch, nil
}

// CreateNotificationChannel 新建渠道。input 为 { name, type, enabled?, events?, config }；
// events 不传时订阅全部事件。新建后立即重算提醒任务；计划时间早于创建时刻的提醒不补发。
func CreateNotificationChannel(c *Ctx, input any) (*NotificationChannel, error) {
	obj, ok := input.(*jscompat.Object)
	if !ok {
		return nil, ValidationError([]FieldIssue{{Field: "(root)", Message: "应为对象"}})
	}
	var issues issueList
	name, _ := parseChannelName(obj.Value("name"), &issues)
	typ, _ := obj.Value("type").(string)
	if !slices.Contains(NotificationChannelTypes, typ) {
		issues.add("type", "应为 "+strings.Join(NotificationChannelTypes, "、")+" 之一")
	}
	enabled := true
	if v, present := obj.Get("enabled"); present && v != nil {
		b, ok := v.(bool)
		if !ok {
			issues.add("enabled", "应为布尔值")
		}
		enabled = b
	}
	events := ReminderEventTypes()
	if v, present := obj.Get("events"); present && v != nil {
		if parsed, ok := parseChannelEventsInput(v, &issues); ok {
			events = parsed
		}
	}
	cfg := channelConfig{}
	if slices.Contains(NotificationChannelTypes, typ) {
		applyChannelConfig(typ, cfg, obj.Value("config"), false, &issues)
	}
	if len(issues) > 0 {
		return nil, ValidationError(issues)
	}
	at := c.nowString()
	row := notificationChannelRow{
		ID: NewID("nch"), CreatedAt: at, UpdatedAt: at, Name: name, Type: typ, Enabled: enabled,
		Config: encodeJSON(cfg), Events: encodeJSON(events), ActiveSince: at,
	}
	return inTxValue(c, func() (*NotificationChannel, error) {
		if _, err := c.exec(`INSERT INTO "notification_channels" ("id", "created_at", "updated_at", "name", "type", "enabled", "config", "events", "active_since", "last_sent_at", "last_error_at", "last_error") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			row.ID, row.CreatedAt, row.UpdatedAt, row.Name, row.Type, row.Enabled, row.Config, row.Events, row.ActiveSince, nil, nil, nil); err != nil {
			return nil, err
		}
		if err := writeAudit(c, "create", "notification_channels", row.ID,
			jscompat.Obj("name", row.Name, "type", row.Type, "enabled", row.Enabled, "events", events)); err != nil {
			return nil, err
		}
		if _, err := syncReminderJobs(c); err != nil {
			return nil, err
		}
		ch := publicChannel(&row)
		return &ch, nil
	})
}

// UpdateNotificationChannel 修改渠道。input 可含 name、enabled、events、config（只改出现的字段；密钥留空不改）；
// 类型不能改。重新启用或改了订阅的事件时，从这一刻起才生成这个渠道的新提醒，不补发之前的。
func UpdateNotificationChannel(c *Ctx, id string, input any) (*NotificationChannel, error) {
	obj, ok := input.(*jscompat.Object)
	if !ok {
		return nil, ValidationError([]FieldIssue{{Field: "(root)", Message: "应为对象"}})
	}
	return inTxValue(c, func() (*NotificationChannel, error) {
		row, err := loadChannelRow(c, id)
		if err != nil {
			return nil, err
		}
		next := *row
		var issues issueList
		changed := []string{}
		if v, present := obj.Get("type"); present && v != row.Type {
			issues.add("type", "渠道类型不能修改，请新建一个渠道")
		}
		if v, present := obj.Get("name"); present {
			if name, ok := parseChannelName(v, &issues); ok && name != row.Name {
				next.Name = name
				changed = append(changed, "name")
			}
		}
		reactivate := false
		if v, present := obj.Get("enabled"); present {
			b, ok := v.(bool)
			if !ok {
				issues.add("enabled", "应为布尔值")
			} else if b != row.Enabled {
				next.Enabled = b
				changed = append(changed, "enabled")
				reactivate = b
			}
		}
		if v, present := obj.Get("events"); present {
			if events, ok := parseChannelEventsInput(v, &issues); ok {
				if text := encodeJSON(events); text != row.Events {
					next.Events = text
					changed = append(changed, "events")
					reactivate = true
				}
			}
		}
		if v, present := obj.Get("config"); present {
			cfg := parseChannelConfig(row.Config)
			applyChannelConfig(row.Type, cfg, v, true, &issues)
			if text := encodeJSON(cfg); text != row.Config {
				next.Config = text
				changed = append(changed, "config")
			}
		}
		if len(issues) > 0 {
			return nil, ValidationError(issues)
		}
		if len(changed) == 0 {
			ch := publicChannel(row)
			return &ch, nil
		}
		at := c.nowString()
		next.UpdatedAt = at
		if reactivate {
			next.ActiveSince = at
		}
		if _, err := c.exec(`UPDATE "notification_channels" SET "name" = ?, "enabled" = ?, "events" = ?, "config" = ?, "active_since" = ?, "updated_at" = ? WHERE "notification_channels"."id" = ?`,
			next.Name, next.Enabled, next.Events, next.Config, next.ActiveSince, next.UpdatedAt, id); err != nil {
			return nil, err
		}
		// 只记改了哪些字段和非密钥的新值；配置里可能有密钥，不记内容
		changes := jscompat.Obj("fields", changed)
		if slices.Contains(changed, "name") {
			changes.Set("name", next.Name)
		}
		if slices.Contains(changed, "enabled") {
			changes.Set("enabled", next.Enabled)
		}
		if slices.Contains(changed, "events") {
			changes.Set("events", parseChannelEvents(next.Events))
		}
		if err := writeAudit(c, "update", "notification_channels", id, changes); err != nil {
			return nil, err
		}
		if _, err := syncReminderJobs(c); err != nil {
			return nil, err
		}
		ch := publicChannel(&next)
		return &ch, nil
	})
}

// DeleteNotificationChannel 删除渠道。它待发送的提醒在重算时取消，已发送、失败的历史保留。
func DeleteNotificationChannel(c *Ctx, id string) error {
	return c.InTx(func() error {
		row, err := loadChannelRow(c, id)
		if err != nil {
			return err
		}
		if _, err := c.exec(`DELETE FROM "notification_channels" WHERE "notification_channels"."id" = ?`, id); err != nil {
			return err
		}
		if err := writeAudit(c, "delete", "notification_channels", id, jscompat.Obj("name", row.Name, "type", row.Type)); err != nil {
			return err
		}
		_, err = syncReminderJobs(c)
		return err
	})
}

// DeliveryChannel 是发送用的完整渠道（含密钥），只给服务端的发送层用，不能出现在响应里。
type DeliveryChannel struct {
	ID      string
	Name    string
	Type    string
	Enabled bool
	config  channelConfig
}

// Str 读取一个文本配置。
func (d *DeliveryChannel) Str(key string) string { return d.config.str(key) }

// Headers 读取自定义请求头。
func (d *DeliveryChannel) Headers() map[string]string { return d.config.headers() }

// Secrets 返回这个渠道全部密钥的值，发送层用来从错误信息里抹掉它们。
func (d *DeliveryChannel) Secrets() []string {
	var out []string
	for _, f := range channelSpecs[d.Type] {
		if !f.secret {
			continue
		}
		if f.kind == fieldHeaders {
			for _, v := range d.config.headers() {
				out = append(out, v)
			}
			continue
		}
		if s := d.config.str(f.key); s != "" {
			out = append(out, s)
		}
	}
	return out
}

// ChannelForDelivery 读取发送用的渠道。
func ChannelForDelivery(c *Ctx, id string) (*DeliveryChannel, error) {
	row, err := loadChannelRow(c, id)
	if err != nil {
		return nil, err
	}
	return &DeliveryChannel{ID: row.ID, Name: row.Name, Type: row.Type, Enabled: row.Enabled, config: parseChannelConfig(row.Config)}, nil
}

// RecordChannelResult 记下渠道最近一次发送的结果（提醒和测试消息都算）。渠道已删除时什么也不做。
func RecordChannelResult(c *Ctx, id string, sendErr error) error {
	at := c.nowString()
	if sendErr == nil {
		_, err := c.exec(`UPDATE "notification_channels" SET "last_sent_at" = ? WHERE "notification_channels"."id" = ?`, at, id)
		return err
	}
	_, err := c.exec(`UPDATE "notification_channels" SET "last_error_at" = ?, "last_error" = ? WHERE "notification_channels"."id" = ?`,
		at, jscompat.SliceUTF16(sendErr.Error(), 1000), id)
	return err
}

// activeChannel 是重算提醒任务时用到的启用中的渠道。
type activeChannel struct {
	id          string
	events      map[string]bool
	activeSince time.Time
}

func activeChannels(c *Ctx) ([]activeChannel, error) {
	rows, err := queryRows[notificationChannelRow](c, tblNotificationChannels,
		`WHERE "notification_channels"."enabled" = 1 ORDER BY "notification_channels"."created_at" ASC`)
	if err != nil {
		return nil, err
	}
	out := make([]activeChannel, 0, len(rows))
	for _, r := range rows {
		since, err := time.Parse(time.RFC3339Nano, r.ActiveSince)
		if err != nil {
			return nil, fmt.Errorf("通知渠道 %s 的 active_since 无效: %w", r.ID, err)
		}
		events := map[string]bool{}
		for _, e := range parseChannelEvents(r.Events) {
			events[e] = true
		}
		out = append(out, activeChannel{id: r.ID, events: events, activeSince: since})
	}
	return out, nil
}

// ---------- 消息内容 ----------

// MessageField 是消息里的一项「名称：值」。
type MessageField struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

// ReminderMessage 是发给外部渠道的统一消息，各渠道再转成自己的格式。
type ReminderMessage struct {
	Event             string         `json:"event"`
	EventLabel        string         `json:"event_label"`
	Level             string         `json:"level"` // info | warning
	Title             string         `json:"title"`
	Body              string         `json:"body"`
	Fields            []MessageField `json:"fields"`
	SubscriptionID    *string        `json:"subscription_id"`
	SubscriptionTitle *string        `json:"subscription_title"`
	EventAt           *string        `json:"event_at"`
	Test              bool           `json:"test"`
}

func daysText(days int) string {
	switch {
	case days == 0:
		return "今天"
	case days == 1:
		return "明天"
	case days > 1:
		return fmt.Sprintf("%d 天后", days)
	default:
		return fmt.Sprintf("已过 %d 天", -days)
	}
}

// BuildReminderMessage 按任务和当前数据生成消息：日期与剩余天数、扣费金额、账号。
func BuildReminderMessage(c *Ctx, job ReminderJob) (ReminderMessage, error) {
	settings, err := getSettings(c)
	if err != nil {
		return ReminderMessage{}, err
	}
	tz := settings.TimeZone
	label := EventLabels[job.EventType]
	if label == "" {
		label = job.EventType
	}
	msg := ReminderMessage{
		Event: job.EventType, EventLabel: label, Level: "info",
		Title: "Tessera · " + label, Body: job.Title, Fields: []MessageField{},
		SubscriptionID: job.SubscriptionID, EventAt: &job.EventAt,
	}
	day, err := FlexToPlainDate(job.EventAt, tz)
	if err != nil {
		return ReminderMessage{}, err
	}
	loc, err := LoadZone(tz)
	if err != nil {
		return ReminderMessage{}, err
	}
	days := day.epochDays() - PlainDateOf(c.Now().In(loc)).epochDays()
	if days <= 1 {
		msg.Level = "warning"
	}
	msg.Fields = append(msg.Fields, MessageField{Label: "日期", Value: day.String() + "（" + daysText(days) + "）"})
	if job.SubscriptionID == nil {
		return msg, nil
	}
	sub, err := queryFirst[Subscription](c, tblSubscriptions, whereID(tblSubscriptions), *job.SubscriptionID)
	if err != nil || sub == nil {
		// 订阅已经删除：只发任务里记下的标题
		return msg, err
	}
	service, err := queryFirst[Service](c, tblServices, whereID(tblServices), sub.ServiceID)
	if err != nil {
		return ReminderMessage{}, err
	}
	serviceName := ""
	if service != nil {
		serviceName = service.Name
	}
	title := subscriptionTitle(serviceName, sub)
	msg.SubscriptionTitle = &title
	if job.EventType == "charge" || job.EventType == "manual_renewal" {
		promo, err := promoEnd(sub, tz)
		if err != nil {
			return ReminderMessage{}, err
		}
		quote := quoteCharge(sub, day, promo)
		value := "未知"
		switch {
		case quote.Cost == CostCovered && quote.CoveredBy != nil:
			value = "0（" + *quote.CoveredBy + " 抵扣）"
		case quote.Cost == CostCovered:
			value = "0（权益抵扣）"
		case quote.Cost == CostFree:
			value = "免费"
		case quote.Amount != nil && quote.Currency != nil:
			value = *quote.Amount + " " + *quote.Currency
		}
		msg.Fields = append(msg.Fields, MessageField{Label: "金额", Value: value})
	}
	if sub.AccountID != nil {
		account, err := queryFirst[Account](c, tblAccounts, whereID(tblAccounts), *sub.AccountID)
		if err != nil {
			return ReminderMessage{}, err
		}
		if account != nil {
			msg.Fields = append(msg.Fields, MessageField{Label: "账号", Value: account.Alias})
		}
	}
	return msg, nil
}

// TestMessage 是「发送测试消息」的内容。
func TestMessage(channelName, channelType string) ReminderMessage {
	return ReminderMessage{
		Event: "test", EventLabel: "测试", Level: "info",
		Title:  "Tessera · 测试消息",
		Body:   "通知渠道「" + channelName + "」（" + ChannelTypeLabels[channelType] + "）可以正常接收提醒。",
		Fields: []MessageField{},
		Test:   true,
	}
}
