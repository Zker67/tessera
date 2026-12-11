package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Zker67/tessera/internal/core"
)

// 通知渠道的发送（SV18，见 docs/product-scope.md「多渠道通知」）：把 core.ReminderMessage 转成各家的格式发出去。
//   - Telegram：Bot API sendMessage，HTML 格式
//   - 企业微信群机器人：Webhook，markdown 消息（内容不超过 4096 字节）
//   - 飞书应用机器人：先用 App ID / Secret 换 tenant_access_token，再发交互卡片
//   - 通用 Webhook：POST 统一消息的 JSON
// 返回的错误会写进任务的 last_error 和渠道的最近结果：网络错误不带请求地址（Telegram 的地址里有 Bot Token），
// 再把渠道的全部密钥从错误信息里抹掉。

const (
	notifyTimeout       = 10 * time.Second
	defaultTelegramBase = "https://api.telegram.org"
	defaultFeishuBase   = "https://open.feishu.cn"
	wecomContentMax     = 4096
)

// Deliver 把一条消息发到一个外部渠道。
type Deliver func(ctx context.Context, ch *core.DeliveryChannel, msg core.ReminderMessage) error

func (s *Server) notifyHTTP() *http.Client {
	if s.notifyClient != nil {
		return s.notifyClient
	}
	return http.DefaultClient
}

// SendToChannel 按渠道类型发送消息。
func (s *Server) SendToChannel(ctx context.Context, ch *core.DeliveryChannel, msg core.ReminderMessage) error {
	var err error
	switch ch.Type {
	case "telegram":
		err = s.sendTelegram(ctx, ch, msg)
	case "wecom_robot":
		err = s.sendWecom(ctx, ch, msg)
	case "feishu_app":
		err = s.sendFeishu(ctx, ch, msg)
	case "webhook":
		err = s.sendWebhook(ctx, ch, msg)
	default:
		err = fmt.Errorf("不支持的渠道类型 %s", ch.Type)
	}
	if err == nil {
		return nil
	}
	text := err.Error()
	for _, secret := range ch.Secrets() {
		if secret != "" {
			text = strings.ReplaceAll(text, secret, "***")
		}
	}
	return errors.New(text)
}

// postJSON 发一个 JSON POST，返回状态码和响应体（最多 64 KB）。
func (s *Server) postJSON(ctx context.Context, target string, headers map[string]string, body any) (int, []byte, error) {
	data, err := json.Marshal(body)
	if err != nil {
		return 0, nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, notifyTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(data))
	if err != nil {
		return 0, nil, errors.New("地址无效")
	}
	req.Header.Set("Content-Type", "application/json; charset=utf-8")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := s.notifyHTTP().Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return 0, nil, fmt.Errorf("请求超时（%d 秒）", int(notifyTimeout.Seconds()))
		}
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err // 不带请求地址
		}
		return 0, nil, fmt.Errorf("请求失败：%v", err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	return res.StatusCode, b, nil
}

func ok2xx(status int) bool { return status >= 200 && status <= 299 }

// ---------- Telegram ----------

func telegramText(msg core.ReminderMessage) string {
	var b strings.Builder
	b.WriteString("<b>" + html.EscapeString(msg.Title) + "</b>\n" + html.EscapeString(msg.Body))
	for _, f := range msg.Fields {
		b.WriteString("\n" + html.EscapeString(f.Label) + "：" + html.EscapeString(f.Value))
	}
	return b.String()
}

func (s *Server) sendTelegram(ctx context.Context, ch *core.DeliveryChannel, msg core.ReminderMessage) error {
	target := s.telegramBase + "/bot" + ch.Str("bot_token") + "/sendMessage"
	status, body, err := s.postJSON(ctx, target, nil, map[string]any{
		"chat_id":              ch.Str("chat_id"),
		"text":                 telegramText(msg),
		"parse_mode":           "HTML",
		"link_preview_options": map[string]any{"is_disabled": true},
	})
	if err != nil {
		return err
	}
	var r struct {
		OK          bool   `json:"ok"`
		Description string `json:"description"`
	}
	if json.Unmarshal(body, &r) != nil {
		if ok2xx(status) {
			return errors.New("Telegram 返回了无法识别的响应")
		}
		return fmt.Errorf("Telegram 返回 HTTP %d", status)
	}
	if !r.OK {
		return fmt.Errorf("Telegram 返回错误：%s", r.Description)
	}
	return nil
}

// ---------- 企业微信群机器人 ----------

func wecomContent(msg core.ReminderMessage) string {
	var b strings.Builder
	b.WriteString("**" + msg.Title + "**\n" + msg.Body)
	for _, f := range msg.Fields {
		value := f.Value
		if f.Label == "日期" && msg.Level == "warning" {
			value = `<font color="warning">` + value + `</font>`
		}
		b.WriteString("\n> " + f.Label + "：" + value)
	}
	return truncateBytes(b.String(), wecomContentMax)
}

// truncateBytes 按 UTF-8 字节数截断，不截断半个字符。
func truncateBytes(s string, max int) string {
	if len(s) <= max {
		return s
	}
	cut := max
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	return s[:cut]
}

func (s *Server) sendWecom(ctx context.Context, ch *core.DeliveryChannel, msg core.ReminderMessage) error {
	status, body, err := s.postJSON(ctx, ch.Str("webhook_url"), nil, map[string]any{
		"msgtype":  "markdown",
		"markdown": map[string]any{"content": wecomContent(msg)},
	})
	if err != nil {
		return err
	}
	var r struct {
		ErrCode *int   `json:"errcode"`
		ErrMsg  string `json:"errmsg"`
	}
	if json.Unmarshal(body, &r) != nil || r.ErrCode == nil {
		if ok2xx(status) {
			return errors.New("企业微信返回了无法识别的响应")
		}
		return fmt.Errorf("企业微信返回 HTTP %d", status)
	}
	if *r.ErrCode != 0 {
		return fmt.Errorf("企业微信返回错误 %d：%s", *r.ErrCode, r.ErrMsg)
	}
	return nil
}

// ---------- 飞书应用机器人 ----------

type feishuReply struct {
	Code  *int   `json:"code"`
	Msg   string `json:"msg"`
	Token string `json:"tenant_access_token"`
}

func (s *Server) feishuCall(ctx context.Context, path string, headers map[string]string, body any, what string) (*feishuReply, error) {
	status, raw, err := s.postJSON(ctx, s.feishuBase+path, headers, body)
	if err != nil {
		return nil, err
	}
	var r feishuReply
	if json.Unmarshal(raw, &r) != nil || r.Code == nil {
		return nil, fmt.Errorf("飞书%s返回 HTTP %d", what, status)
	}
	if *r.Code != 0 {
		return nil, fmt.Errorf("飞书%s失败 %d：%s", what, *r.Code, r.Msg)
	}
	return &r, nil
}

func feishuCard(msg core.ReminderMessage) map[string]any {
	template := "blue"
	if msg.Level == "warning" {
		template = "orange"
	}
	elements := []any{
		map[string]any{"tag": "div", "text": map[string]any{"tag": "plain_text", "content": msg.Body}},
	}
	if len(msg.Fields) > 0 {
		fields := make([]any, len(msg.Fields))
		for i, f := range msg.Fields {
			fields[i] = map[string]any{"is_short": true, "text": map[string]any{"tag": "plain_text", "content": f.Label + "：" + f.Value}}
		}
		elements = append(elements, map[string]any{"tag": "div", "fields": fields})
	}
	return map[string]any{
		"config":   map[string]any{"wide_screen_mode": true},
		"header":   map[string]any{"template": template, "title": map[string]any{"tag": "plain_text", "content": msg.Title}},
		"elements": elements,
	}
}

func (s *Server) sendFeishu(ctx context.Context, ch *core.DeliveryChannel, msg core.ReminderMessage) error {
	auth, err := s.feishuCall(ctx, "/open-apis/auth/v3/tenant_access_token/internal", nil,
		map[string]any{"app_id": ch.Str("app_id"), "app_secret": ch.Str("app_secret")}, "获取 tenant_access_token ")
	if err != nil {
		return err
	}
	card, err := json.Marshal(feishuCard(msg))
	if err != nil {
		return err
	}
	_, err = s.feishuCall(ctx, "/open-apis/im/v1/messages?receive_id_type="+url.QueryEscape(ch.Str("receive_id_type")),
		map[string]string{"Authorization": "Bearer " + auth.Token},
		map[string]any{"receive_id": ch.Str("receive_id"), "msg_type": "interactive", "content": string(card)}, "发送消息")
	return err
}

// ---------- 通用 Webhook ----------

// webhookPayload 是通用 Webhook 的请求体：统一消息加上来源和渠道。
type webhookPayload struct {
	core.ReminderMessage
	Source  string `json:"source"`
	Channel struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	} `json:"channel"`
}

func (s *Server) sendWebhook(ctx context.Context, ch *core.DeliveryChannel, msg core.ReminderMessage) error {
	payload := webhookPayload{ReminderMessage: msg, Source: "tessera"}
	payload.Channel.ID, payload.Channel.Name = ch.ID, ch.Name
	status, _, err := s.postJSON(ctx, ch.Str("url"), ch.Headers(), payload)
	if err != nil {
		return err
	}
	if !ok2xx(status) {
		return fmt.Errorf("Webhook 返回 HTTP %d", status)
	}
	return nil
}
