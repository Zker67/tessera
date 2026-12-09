package core

import "github.com/Zker67/tessera/internal/presets"

// ListPresets 返回内置的服务预设目录（只读，来自 internal/presets）。
// 预设只是新建时的模板：保存后的服务、订阅和预设没有联动。
func ListPresets() (*presets.Catalog, error) { return presets.Load() }
