package main

import (
	"context"
	"encoding/json/jsontext"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

// System 是页面要用的几项系统能力：用系统浏览器打开链接、写剪贴板、把导出文件存到用户选的位置。
// 都只接受页面给的普通数据；导出由 Go 带令牌取数据，令牌不经过页面。
type System struct{ s *session }

// OpenURL 用系统默认浏览器打开 http / https 链接（订阅的功能入口、管理页等）。
func (*System) OpenURL(link string) error {
	u, err := url.Parse(strings.TrimSpace(link))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return errors.New("只能打开 http 或 https 链接")
	}
	return mygo.Shell.OpenExternal(u.String())
}

// CopyText 把文字写进系统剪贴板（例如新建 MCP 令牌后复制明文）。
func (*System) CopyText(text string) {
	mygo.Clipboard.WriteText(text)
}

// ExportResult 是导出的结果：Saved 为空表示用户取消了保存。
type ExportResult struct {
	// Saved 是文件存到的位置（桌面是路径，Android 是系统给的 content URI）。
	Saved string `json:"saved"`
	// Name 是建议的文件名，例如 tessera-export-2026-12-02.json。
	Name string `json:"name"`
	// Status 是服务端的状态码；400 及以上时 Error 是错误体（见 docs/api.md），没有保存文件。
	Status int            `json:"status"`
	Error  jsontext.Value `json:"error,omitzero"`
}

// ExportData 取 GET /api/export 的全部业务数据，让用户选位置保存成 JSON 文件。
// 文件名带上日期；服务端返回错误时把状态码和错误体交给页面处理（与 API.Request 相同）。
func (sys *System) ExportData(ctx context.Context) (ExportResult, error) {
	api := &API{s: sys.s}
	res, err := api.Request(ctx, APIRequest{Method: "GET", Path: "/api/export"})
	if err != nil {
		return ExportResult{}, err
	}
	if res.Status >= 400 {
		return ExportResult{Status: res.Status, Error: res.Body}, nil
	}
	name := exportName(time.Now())
	dir, err := os.MkdirTemp("", "tessera-export-")
	if err != nil {
		return ExportResult{}, errors.New("无法准备导出文件：" + err.Error())
	}
	defer os.RemoveAll(dir)
	tmp := filepath.Join(dir, name)
	if err := os.WriteFile(tmp, res.Body, 0o600); err != nil {
		return ExportResult{}, errors.New("无法写入导出文件：" + err.Error())
	}
	saved, err := mygo.Dialog.SaveCopy(tmp, name)
	if err != nil {
		return ExportResult{}, errors.New("保存导出文件失败：" + err.Error())
	}
	return ExportResult{Saved: saved, Name: name, Status: res.Status}, nil
}

// exportName 是导出文件名：tessera-export-YYYY-MM-DD.json（本机日期）。
func exportName(now time.Time) string {
	return "tessera-export-" + now.Format("2006-01-02") + ".json"
}
