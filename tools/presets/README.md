# tools/presets

服务预设的源表和生成工具。产物有两份：服务端嵌入的 `internal/presets/catalog.json`，客户端静态图标 `app/public/presets/<key>.webp`。

## 数据来源

- 上游：[capllen/Subnook](https://github.com/capllen/Subnook) 的预设表和品牌图标，commit `7c8da20`，许可证 PolyForm Noncommercial 1.0.0。2026-12-09 用户确认 Tessera 属于个人非商业使用，可以复用，声明见仓库根 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)。
- Tessera 增量：上游没有的 AI、开发与云服务，以及把上游的云主机类预设改到「开发与云」分类。
- 部分增量预设的图标用 [Simple Icons](https://simpleicons.org/)（CC0）的图形绘制。

## 文件

| 文件                   | 职责                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `upstream_subnook.psv` | 上游 `Subnook/tools/presets.psv` 原样拷贝，不要手改，方便以后 diff 同步                                       |
| `extra.psv`            | Tessera 增量表，格式与上游相同；同 key 的行整行覆盖上游                                                       |
| `overrides.json`       | 按 key 合并的可选字段：`aliases`（搜索别名）、`credit_based`、`manage_url`、`website_url`（覆盖由域名拼出的） |
| `gen/main.go`          | 合并三份输入、校验，写出 `internal/presets/catalog.json`                                                      |
| `icons.py`             | 把上游图标和增量图标转成 96×96 WebP，写到 `app/public/presets/`                                               |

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
# 1. 生成图标（需要上游克隆；Simple Icons 会下载到系统临时目录缓存）
uv run --with pillow python tools/presets/icons.py --src C:/Users/Windows/.tessera/subnook-ref

# 2. 生成目录（has_icon 看第 1 步的产物，所以要后跑）
go run ./tools/presets/gen

# 只检查 catalog.json 是否最新，不写文件
go run ./tools/presets/gen -check

# 3. 校验
go test ./internal/presets/...
```

`icons.py` 的选项：`--size 72` 缩小尺寸，`--quality 70` 降低质量，`--no-simple-icons` 离线时跳过下载。图标总大小超过 800 KB 时脚本以状态 2 退出。

## 从上游同步

1. 更新上游克隆：`git -C C:/Users/Windows/.tessera/subnook-ref pull`，记下新的 commit。
2. 先看差异：`git diff --no-index tools/presets/upstream_subnook.psv C:/Users/Windows/.tessera/subnook-ref/Subnook/tools/presets.psv`。
3. 确认后整份拷贝覆盖 `upstream_subnook.psv`，同时把 `gen/main.go` 里的 `upstream.Commit` 和 `THIRD_PARTY_NOTICES.md` 里的 commit 改成新值。
4. 如果上游新增了 `extra.psv` 里已有的 key，决定保留哪一份：保留上游就删掉 `extra.psv` 里那一行。
5. 依次运行上面的命令 1、2、3。

## 加一个增量预设

1. 在 `extra.psv` 对应分类下加一行，key 不能和上游重复（重复就是覆盖上游那一行）。
2. 需要别名、按额度计费标记或管理页链接时，在 `overrides.json` 加同 key 的条目。
3. 有图标来源时，在 `icons.py` 的 `EXTRA_ICONS` 加一项：`("upstream", <上游 key>)` 复用上游图标，或 `("simpleicons", <slug>)` 用 Simple Icons（slug 见 simpleicons.org）。没有来源就不加，客户端用品牌色首字母。
4. 运行命令 1、2、3。
