# tools/presets

服务预设的源表和生成工具。产物有两份：服务端嵌入的 `internal/presets/catalog.json`，客户端静态图标 `app/public/presets/<key>.webp`。

## 数据来源

- 上游：[capllen/Subnook](https://github.com/capllen/Subnook) 的预设表和品牌图标，commit `7c8da20`，许可证 PolyForm Noncommercial 1.0.0。2026-12-09 用户确认 Tessera 属于个人非商业使用，可以复用，声明见仓库根 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)。
- Tessera 增量：上游没有的 AI、开发与云服务，以及把上游的云主机类预设改到「开发与云」分类。
- 上游没有图标的预设：优先用 [Simple Icons](https://simpleicons.org/)（CC0）的图形绘制；Simple Icons 没收录的品牌用官网图标；通用预设（房租、宽带等）和官网图标太小的品牌用 [Material Icons](https://github.com/google/material-design-icons)（Apache-2.0）的设计图标。

## 文件

| 文件                   | 职责                                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `upstream_subnook.psv` | 上游 `Subnook/tools/presets.psv` 原样拷贝，不要手改，方便以后 diff 同步                                                                                        |
| `extra.psv`            | Tessera 增量表，格式与上游相同；同 key 的行整行覆盖上游                                                                                                        |
| `overrides.json`       | 按 key 合并的可选字段：`name`（清洗上游名称为纯服务名）、`aliases`（搜索别名）、`plans`（同一服务的多个订阅层级）、`credit_based`、`manage_url`、`website_url` |
| `gen/main.go`          | 合并三份输入、校验，写出 `internal/presets/catalog.json`                                                                                                       |
| `icons.py`             | 把上游图标和增量图标转成 96×96 WebP，写到 `app/public/presets/`                                                                                                |

## 表格格式

竖线分隔，13 列，`#` 开头的行和空行忽略：

```text
key|名称|分类|品牌色|参考价|币种|周期数|周期单位|默认付款方式|Google Play 包名|App Store 搜索词|网站域名|无图时的设计图标
```

- key：上游有 `g_phone` 这类带下划线的通用预设；新增 key 只能用小写字母和数字。key 也是图标文件名。
- 分类：上游的 `VIDEO`、`MUSIC`、`AI`、`CLOUD`、`TOOLS`、`EDU`、`SHOPPING`、`SOCIAL`、`GAME`、`VPN`、`TELECOM`、`NEWS`、`LIFE`，加上 Tessera 的 `DEV`（开发与云）。显示顺序和中文名写在 `gen/main.go` 的 `categories`。
- 参考价：正的十进制数；留空表示没有参考价（按量计费、充值或拿不准的价格都留空）。
- 周期：`1 MONTH` → `monthly`，`1 YEAR` → `yearly`，`N MONTH` / `N YEAR`（N > 1）→ `custom` + 月数，`DAY` / `WEEK` → `unknown` + `cycle_note`（如「每 7 天」）。
- 付款方式：Subnook 的 `PayMethod` 枚举，输出时转小写。`MANUAL`、`OTHER` 的预设 `auto_renew = unknown`，其余为 `on`（按 Subnook 的 `defaultAuto` 判断）。不用 `off`：Tessera 的 `off` 表示「已关闭续费」，会取消扣费提醒。
- 第 10、11 列只是上游抓图用的来源，生成时不使用。

## 命令（在仓库根目录运行）

```sh
# 1. 生成图标（需要上游克隆；Simple Icons、官网图标、Material Icons 会下载到系统临时目录缓存）
uv run --with pillow python tools/presets/icons.py --src C:/Users/Windows/.tessera/subnook-ref

# 2. 生成目录（has_icon 看第 1 步的产物，所以要后跑）
go run ./tools/presets/gen

# 只检查 catalog.json 是否最新，不写文件
go run ./tools/presets/gen -check

# 3. 校验
go test ./internal/presets/...
```

`icons.py` 的选项：`--size 72` 缩小尺寸，`--quality 70` 降低质量，`--no-simple-icons` 离线时跳过所有外部图标下载（保留上次生成的）。图标总大小超过 800 KB 时脚本以状态 2 退出。

## 从上游同步

1. 更新上游克隆：`git -C C:/Users/Windows/.tessera/subnook-ref pull`，记下新的 commit。
2. 先看差异：`git diff --no-index tools/presets/upstream_subnook.psv C:/Users/Windows/.tessera/subnook-ref/Subnook/tools/presets.psv`。
3. 确认后整份拷贝覆盖 `upstream_subnook.psv`，同时把 `gen/main.go` 里的 `upstream.Commit` 和 `THIRD_PARTY_NOTICES.md` 里的 commit 改成新值。
4. 如果上游新增了 `extra.psv` 里已有的 key，决定保留哪一份：保留上游就删掉 `extra.psv` 里那一行。
5. 依次运行上面的命令 1、2、3。

## 加一个增量预设或层级

1. 在 `extra.psv` 对应分类下加一行（名称只写纯服务名），key 不能和上游重复（重复就是覆盖上游那一行）。同一服务的多个订阅档位不要拆成多行，统一写进 `overrides.json` 的 `plans`。
2. 需要清洗上游名称、加别名、定义 `plans` 层级、按额度计费标记或管理页链接时，在 `overrides.json` 加同 key 的条目。
3. 在 `icons.py` 的 `EXTRA_ICONS` 加一项图标来源，按顺序选：`("upstream", <上游 key>)` 复用上游图标；`("simpleicons", <slug>)` 用 Simple Icons（slug 见 simpleicons.org）；`("favicon", <域名>)` 用官网图标（不足 64px 会跳过）；`("material", <图标名>)` 用 Material Icons 的设计图标（名称见 fonts.google.com/icons，用小写下划线写法），适合通用预设。都不加时客户端用品牌色首字母。上游行没有图标时也可以这样补。
4. 运行命令 1、2、3。

## 已按官方价格核对的层级

下面几项的层级和参考价按官方价格页核对过（美元、按月、不含税）。改这几项前先重新核对，并更新核对日期。其余层级来自上游或手工整理，没有逐一核对。

| key       | 核对日期   | 层级与参考价                                                                     | 来源                                                                                                                                                        |
| --------- | ---------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chatgpt` | 2026-12-09 | Go $8、Plus $20、Pro 100 $100、Pro 200 $200、Pro 500 $500、Business $25/人       | [chatgpt.com/pricing](https://chatgpt.com/pricing)、[About ChatGPT Pro tiers](https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers)          |
| `claude`  | 2026-12-09 | Pro $20（按年 $200）、Max $100、Ultra $200（原 Max 20x 已并入 Ultra）            | [claude.com/pricing](https://claude.com/pricing)、[Ultra 计划说明](https://claude.com/changelog/ultra-plan)                                                 |
| `gemini`  | 2026-12-09 | AI Plus $4.99、AI Pro $19.99、AI Ultra 5x $99.99、AI Ultra 20x $199.99           | [gemini.google/subscriptions](https://gemini.google/subscriptions/)（美国区）                                                                               |
| `cursor`  | 2026-12-09 | Plus $8、Premium $30、Super $100、Ultra $200（X Subscription，与 Grok 共用额度） | [cursor.com/pricing](https://cursor.com/pricing)、[X Subscription 价格](https://docs.grok.com/x-subscription/pricing)（按年分别为 $80、$300、$1000、$2000） |
