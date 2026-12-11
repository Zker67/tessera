package main

import (
	"encoding/json/v2"
	"errors"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"sync"

	"github.com/Zker67/tessera/app/internal/remote"
)

// prefs 是客户端自己的设置，存在用户数据目录的 settings.json 里。
// 设备令牌不在这里，在系统凭据库里。
type prefs struct {
	// ServerURL 是服务地址，已经整理过（见 remote.NormalizeBaseURL）。
	ServerURL string `json:"server_url,omitzero"`
	// Device 是本机在服务端登记的设备，用于设置页显示。
	Device *remote.Device `json:"device,omitzero"`
	// Theme 是外观，空为跟随系统。
	Theme Theme `json:"theme,omitzero"`
	// UpdateCheck 是自动检查新版本的方式，空为启动时检查；UpdateInterval 是定时检查的小时数（见 updates.go）。
	UpdateCheck    UpdateCheck `json:"update_check,omitzero"`
	UpdateInterval int         `json:"update_interval,omitzero"`
}

func (p prefs) theme() Theme {
	if p.Theme == "" {
		return ThemeSystem
	}
	return p.Theme
}

// prefsFile 读写 settings.json，并在内存里保留一份。
type prefsFile struct {
	path string

	mu  sync.Mutex
	cur prefs
}

// openPrefs 读取 dir 下的 settings.json；文件不存在或损坏时从空设置开始。
func openPrefs(dir string) *prefsFile {
	f := &prefsFile{path: filepath.Join(dir, "settings.json")}
	data, err := os.ReadFile(f.path)
	switch {
	case errors.Is(err, fs.ErrNotExist):
	case err != nil:
		log.Println("读取设置:", err)
	default:
		if err := json.Unmarshal(data, &f.cur); err != nil {
			log.Println("设置文件已损坏，按空设置处理:", err)
			f.cur = prefs{}
		}
	}
	return f
}

// memoryPrefs 是只在内存里的空设置，不读也不写文件。
func memoryPrefs() *prefsFile {
	return &prefsFile{}
}

func (f *prefsFile) get() prefs {
	f.mu.Lock()
	defer f.mu.Unlock()
	p := f.cur
	if p.Device != nil {
		d := *p.Device
		p.Device = &d
	}
	return p
}

// update 修改设置并写回文件（先写临时文件再改名，避免写到一半）；内存设置只改内存。
func (f *prefsFile) update(change func(*prefs)) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	next := f.cur
	change(&next)
	if f.path == "" {
		f.cur = next
		return nil
	}
	data, err := json.Marshal(next)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(f.path), 0o755); err != nil {
		return err
	}
	tmp := f.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, f.path); err != nil {
		return err
	}
	f.cur = next
	return nil
}
