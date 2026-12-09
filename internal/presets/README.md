# internal/presets

内置服务预设目录（只读）。`catalog.json` 通过 `//go:embed` 打进服务端，由 `go run ./tools/presets/gen` 生成，不要手改；源表和生成方法见 [tools/presets/README.md](../../tools/presets/README.md)。

| 导出                       | 说明                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `Load() (*Catalog, error)` | 解析嵌入的目录，只解析一次；返回值只读                                                   |
| `Get(key) (Preset, bool)`  | 按 key 查一个预设                                                                        |
| `Catalog`                  | `version`、`upstream`（来源仓库、commit、许可证）、`categories`（按显示顺序）、`presets` |
| `Preset`                   | 一个预设；指针字段为 `null` 表示没有该信息                                               |

约定：

- `price` 为 `null` 表示没有参考价，不是 0。
- `has_icon` 为 `true` 时客户端有 `/presets/<key>.webp`（`app/public/presets/`），否则用 `brand_color` 和 `fallback_icon` 回退。
- `origin = "subnook"` 的条目来自 Subnook（PolyForm Noncommercial 1.0.0），见仓库根 `THIRD_PARTY_NOTICES.md`。
- 本包不依赖 `net/http`；REST 路由在 `internal/server` 里调用 `Load()`。

测试：`go test ./internal/presets/...`，检查条数、key 唯一、颜色和币种格式，以及 `has_icon` 与图标文件一一对应。
