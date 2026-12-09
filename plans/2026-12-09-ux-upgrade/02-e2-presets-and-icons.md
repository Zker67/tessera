# 阶段 E2：复用 Subnook 264 服务预设与高清图标（+ AI/开发增量扩展）

上级：[00-overview.md](./00-overview.md) · 状态：`[partial]`（实现与自动测试完成，界面待用户验收）

## 1. 目标

1. **直接复用** `capllen/Subnook` 现成的 **264 个国内外服务预设** 与 **约 249 个已人工审校的高清品牌图标**（非商业开源合规，保留 PolyForm Noncommercial 1.0.0 版权声明），跳过从零收集与逐图审校的重复工作。
2. 在不污染上游表的前提下，叠加一份独立增量表（`tools/presets/extra.psv`），补齐个人高频的 AI 与开发者订阅（如 Cursor、Windsurf、Railway、Supabase、Cloudflare、Linear、Raycast、Setapp 等）。
3. 为 `services` 表增加视觉标识字段（`preset_key`、`icon_key`、`brand_color`），让品牌图标统一出现在票根列表、首页总览、统计排行与账单日历中。

## 2. 参考源码与直接复用的上游资产位置（`capllen/Subnook` @ `7c8da20`）

| 用途                            | 上游精确路径（`https://github.com/capllen/Subnook`）                                                                                             | 复用方式                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| 264 个服务预设源表（13 列 PSV） | `Subnook/tools/presets.psv`                                                                                                                      | 直接拷贝至 `tools/presets/upstream_subnook.psv` 作为上游基线         |
| ~249 个已审校高清品牌图标       | `Subnook/app/src/main/res/drawable-nodpi/preset_*.png`（及 `.webp`）                                                                             | 直接批量转码优化（96×96 WebP）输出至 `app/public/presets/<key>.webp` |
| 预设代码生成与抓图脚本参考      | `Subnook/tools/gen_presets.sh`、`Subnook/tools/preset_line.awk`、`Subnook/tools/fetch_icons.sh`、`Subnook/tools/IconSheet.java`                  | 参考其校验与抓图顺序，用 Go 写跨平台脚本支持增量预设抓图             |
| 运行时预设模型与图标渲染参考    | `Subnook/app/src/main/java/com/subnook/app/data/PresetCatalog.kt`、`Subnook/app/src/main/java/com/subnook/app/ui/components/SubscriptionIcon.kt` | 参考分类映射与无图回退设计图标逻辑                                   |
| 许可证与版权声明                | `LICENSE`（PolyForm Noncommercial 1.0.0）                                                                                                        | 纳入仓库 `THIRD_PARTY_NOTICES.md` 与 `app/public/presets/NOTICE.txt` |

本地分析笔记：[references/external-repos/capllen__Subnook/04-presets-data.md §1](../../references/external-repos/capllen__Subnook/04-presets-data.md)。

## 3. 许可证合规清单（PolyForm Noncommercial 1.0.0）

- Tessera 为个人自用与免费非商业开源项目，符合 PolyForm Noncommercial 1.0.0 许可范围。
- 必须随代码/资产一同提交以下两项：
  1. 仓库根目录 `THIRD_PARTY_NOTICES.md` 与 `app/public/presets/NOTICE.txt` 写入 PolyForm Noncommercial 1.0.0 条款及必填声明：
     `Required Notice: Copyright (c) 2026 capllen (https://github.com/capllen/Subnook)`；
  2. 同步更新 `references/external-repos/capllen__Subnook/05-adoption.md` 与 `README.md` 记录本次非商业复用决策。

## 4. 数据库与接口设计

### 4.1 SQL 迁移：`internal/store/migrations/0003_service_visuals.sql`

```sql
ALTER TABLE `services` ADD COLUMN `preset_key` text;
--> statement-breakpoint
ALTER TABLE `services` ADD COLUMN `icon_key` text;
--> statement-breakpoint
ALTER TABLE `services` ADD COLUMN `brand_color` text;
```

- 同步登记 `internal/store/migrations/meta/_journal.json`（`idx: 3`，`tag: "0003_service_visuals"`，`when` 严格递增）。
- 三列全部可空，已有数据和旧 MCP 请求无需提供即可正常运行。

### 4.2 预设双层合并机制（上游基线 + Tessera 增量）

1. **`tools/presets/upstream_subnook.psv`**：原样保留 Subnook `Subnook/tools/presets.psv`（264 条），后续上游更新可直接 diff 同步。
2. **`tools/presets/extra.psv`**：同格式增量表，覆盖或追加 Tessera 高频场景：
   - 补齐 AI / 开发者工具（Cursor、Windsurf、GitHub Copilot、Railway、Cloudflare、Vercel、Supabase、Linear、Raycast、Setapp、OpenAI API、Anthropic API、Kling、Gamma 等）；
   - 为 AI 类预设额外配置可选扩展字段（`credit_based`、`website_url`、`manage_url`、中英文搜索别名 `aliases`），存放于 `tools/presets/overrides.json` 按 `key` 合并，不破坏上游 PSV 格式。
3. **周期映射规则**（Subnook → Tessera）：
   - `1 月` → `billing_cycle = monthly`
   - `1 年` → `billing_cycle = yearly`
   - `N 月`（N > 1）/ `N 年`（N > 1）→ `billing_cycle = custom`，`billing_cycle_months = N` 或 `12*N`
   - 极少数按天/周计费的上游预设（如部分日卡/周卡）→ `billing_cycle = unknown`（并把周期提示写入预设副标题，避免违反 Tessera 按日历月计费规则，或按需后续扩展）。

### 4.3 工具链与运行产物

| 文件 / 命令                                                                                            | 职责                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tools/presets/sync_from_subnook.go`（`go run ./tools/presets/sync_from_subnook -src <subnook-path>`） | 从本地浅克隆的 `capllen/Subnook` 导入 `presets.psv` 和全部 `drawable-nodpi/preset_*`，统一缩放转为 96×96 WebP 写入 `app/public/presets/<key>.webp` |
| `tools/presets/gen.go`（`go run ./tools/presets/gen`）                                                 | 合并 `upstream_subnook.psv` + `extra.psv` + `overrides.json`，校验唯一 `key`、币种、色值与图标存在性，生成 `internal/presets/catalog.json`         |
| `tools/presets/fetch_extra_icons.go`                                                                   | 只为 `extra.psv` 中新增的服务抓取图标（Simple Icons / iTunes Search API / favicon）并输出审校 HTML 联系表                                          |
| `internal/presets/presets.go`                                                                          | `//go:embed catalog.json` 提供全量只读目录与按 `key` 查询                                                                                          |
| `internal/server/routes.go`                                                                            | 新增 `GET /api/presets`（返回全部 264+ 条预设，体积 ~45 KB，前端 TanStack Query 长缓存）                                                           |

### 4.4 后端模型与前端组件改动

| 文件                                                       | 改动内容                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `internal/core/models.go`、`entities.go`、`views.go`       | `Service` 和 `ViewService` 增加 `PresetKey`、`IconKey`、`BrandColor` 字段与校验（`brand_color` 校验 `#RRGGBB`）                                                                                                          |
| `app/src/components/service-icon/service-icon.tsx`（新增） | 统一图标组件：优先加载 `/presets/<icon_key>.webp`（加载失败自动降级）→ 若无图片则渲染 `brand_color` 底色 + 映射的 Lucide 图标或首字母；支持 `xs`（18px，日历）、`sm`（28px，排行/明细）、`md`（36px，票根/详情）三种规格 |
| `app/src/components/ticket/ticket-card.tsx`                | 用 `<ServiceIcon size="md" />` 替换纯文字 `<span className="t-mark">`                                                                                                                                                    |
| `.ui/components.md`                                        | 增补「服务图标与品牌色」合同条文（深色模式下给纯黑/深色图标加细微描边，保证清晰可见）                                                                                                                                    |

## 5. 验收标准

1. `THIRD_PARTY_NOTICES.md`、`app/public/presets/NOTICE.txt` 与 `05-adoption.md` 许可证声明完整无误。
2. `go run ./tools/presets/gen` 零错误通过，预设总数 ≥ 264（含增量 AI/开发服务）；`app/public/presets/*.webp` 总大小控制在 **800 KB 以内**。
3. 迁移测试：`0003_service_visuals.sql` 在空库与旧库升级上均无损通过；`GET /api/presets` 与 `POST /api/records/services`（含视觉字段）集成测试通过。
4. 客户端票根、服务资料页、详情头部正确显示高清图标与品牌色。

## 6. 回滚点

- 预设目录与静态图标为纯新增只读资源，随时可移除或重建。
- `services` 新增三列为可空字段，旧数据和 MCP 调用不传时行为 100% 兼容。
