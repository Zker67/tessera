# Tessera App（Flutter）

Tessera 的原生客户端，覆盖 **Android 手机**和 **Windows 桌面**。App 不存数据，连接你自己部署的 Tessera 服务端（`apps/server`），用访问密码换取本机设备令牌后访问 `/api/*`。

- 设计依据：[.ui/](../../.ui/README.md)（方向 D「票根 + 镶嵌」）
- 路线图：[plans/2026-11-02-flutter-client/](../../plans/2026-11-02-flutter-client/00-overview.md)
- 接口合同：[docs/api.md](../../docs/api.md)、[F2 设计](../../plans/2026-11-02-flutter-client/02-server.md)

当前状态：F4 + F5 已实现，等待用户验收。

| 页面        | 内容                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| 近期        | 本月实付（按币种，换算只作附注）、未处理提醒（检票打孔）、需核对与余额待更新入口、未来 30 天票根       |
| 订阅        | 搜索与状态筛选、票根列表、详情（概况 / 权益与余额 / 付款 / 更多）、新建与编辑、关闭续费、归档与删除    |
| 花费        | 实付与预计、月均拼图（按币种）、近 6 个月趋势、今年合计                                                |
| 资料        | 服务（含入口、用途、标签）、账号、分类与标签、汇率                                                     |
| 设置 / 我的 | 连接与本机设备、MCP 令牌、全局提醒规则、偏好、主题、导出与备份、退出登录                               |
| 搜索        | 桌面 Ctrl+K 浮层、手机全屏；同时搜订阅（名称、套餐、用途）和服务                                       |

## 技术

| 层次     | 选择                                                                 |
| -------- | -------------------------------------------------------------------- |
| SDK      | Flutter 3.47 / Dart 3.13（`pubspec.yaml` 锁定 `sdk: ^3.13.0`、`flutter: >=3.47.0`） |
| UI 底座  | Forui 0.27（手机用 touch 变体，桌面用 desktop 变体）；Forui 依赖 `material_ui` 包 |
| 状态     | flutter_riverpod 3                                                   |
| 路由     | go_router 18                                                         |
| 网络     | dio 5，手写客户端和模型（不做代码生成）                              |
| 令牌存储 | flutter_secure_storage 11                                            |
| 字体     | 数字用 Barlow Condensed（随包，OFL，见 `assets/fonts/OFL.txt`）；Windows 正文用 Microsoft YaHei UI（回退 Microsoft YaHei、Segoe UI），Android 用系统默认字体 |
| 骨架屏   | skeletonizer 3（首次加载按真实布局画灰色占位）                        |
| 打开链接 | url_launcher 6（用系统浏览器打开功能 / 管理 / 取消入口）              |
| 另存为   | file_selector 1（Windows 导出用系统"另存为"对话框；该包在 Android 上不支持保存位置，Android 导出仍复制到剪贴板） |

## 目录

| 路径                            | 职责                                                                                                     |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `lib/main.dart`、`lib/app.dart` | 入口；Forui 主题、亮暗模式、路由挂载；读取失败只自动重试 `retryable` 的错误                               |
| `lib/router.dart`               | 全部路由（见文件头的表格）；页面切换淡入                                                                 |
| `lib/theme/`                    | `tokens.dart`（颜色与尺寸）、`fonts.dart`（字体）、`motion.dart`（动效令牌与组件）、`category.dart`、`patterns.dart`、`theme.dart`（映射到 Forui，主题模式持久化） |
| `lib/api/`                      | `client.dart`（dio、幂等键、统一入口，导出下面全部）、`errors.dart`、`json.dart`、`*_models.dart`、按领域拆分的 `*_api.dart` 扩展 |
| `lib/data/providers.dart`       | 全部远程数据的 Riverpod provider 和写后刷新 `refreshTessera()`                                          |
| `lib/auth/`                     | 安全存储与登录状态                                                                                       |
| `lib/shell/`                    | 外壳（`shell.dart`）、导航目标与路由标题（`destinations.dart`）、页面外框 `PageFrame`、断点（`layout.dart`） |
| `lib/widgets/`                  | 共用组件：票根、小方章、表单控件、自适应弹出、反馈、徽标、分区、异步视图、空状态                          |
| `lib/l10n/labels.dart`          | 枚举与字段的中文文案（由 `apps/web/src/lib/labels.ts` 生成，保持一致）                                   |
| `lib/util/format.dart`          | 金额与日期格式化（金额只做显示，不参与计算）                                                             |
| `lib/features/`                 | 各页面，按功能分目录：`upcoming`、`subscriptions`（`detail/` 为详情各分段）、`spending`、`library`、`settings`、`search`、`setup` |
| `test/`                         | 单元 / 组件测试，以及连接真实服务端的集成测试（`support/real_server.dart`）                              |

## 运行

Flutter 装在 `C:\Users\Windows\develop\flutter`，已加入用户 PATH。以下命令在本目录执行。

### Windows

```bash
flutter run -d windows
```

**首次需要开启 Windows「开发者模式」**（设置 → 系统 → 开发者选项），否则会报 `Building with plugins requires symlink support`。

### Android 真机

1. 手机开启 USB 调试或无线调试，`flutter devices` 能看到设备。
2. 服务端默认只监听 `127.0.0.1`，手机连不到。开发时用局域网地址启动服务端：

   ```bash
   # 在 apps/server 目录
   HOST=0.0.0.0 node --env-file-if-exists=.env src/index.ts
   ```

3. 运行 App，首次在"服务器地址"里填电脑的局域网 IP，例如 `http://192.168.1.10:3000`。
4. `flutter run -d <设备 ID>`

debug 构建允许明文 HTTP（只用于局域网开发）；release 构建只允许 HTTPS，正式使用时连部署在 HTTPS 反向代理后的服务。

## 测试

```bash
flutter analyze
flutter test
```

集成测试用 `test/support/real_server.dart` 以临时数据目录、随机端口启动真实的 `apps/server`（需要本机有 Node.js 26，且已在仓库根目录安装依赖），结束后关闭进程并删除临时目录。不读取 `apps/server/.env`，只用虚构数据，不影响开发用的 3000 端口。

- `api_integration_test.dart`：换取令牌、读写订阅、登出失效。
- `api_full_integration_test.dart`：按使用流程覆盖服务端每个 `/api` 接口（含版本冲突、幂等重放、依赖冲突、提醒调度）。
- `subscriptions_*`、`upcoming_*`、`spending_*`、`library_*`、`settings_*`、`search_*`：各页面的组件测试与连真实服务端的集成测试。

在同一个文件里混用 `testWidgets` 和真实 HTTP 时，要在 `main` 开头执行 `TestWidgetsFlutterBinding.ensureInitialized(); HttpOverrides.global = null;`，否则测试框架会拦截全部 HTTP；页面卸载后再 `pump` 20 秒，让空闲连接的计时器走完。

想手动看效果，用演示数据启动一个服务端（见 [docs/operations.md](../../docs/operations.md)「演示数据」），App 里填 `http://127.0.0.1:<端口>`。

## 构建

```bash
flutter build apk --debug       # Android（首次会下载 Gradle 依赖和 NDK）
flutter build windows --debug   # Windows（需要开发者模式）
```

签名的 release 包在 F6 处理。

## 开发约定

### 共用层

`lib/api/`、`lib/theme/`、`lib/widgets/`、`lib/router.dart`、`lib/shell/` 是共用层。多人并行做页面时只读这些目录；确实缺少能力时，先在页面目录里局部实现，汇总时再统一上提。页面只写在 `lib/features/<功能>/` 下。

### 页面结构

- 每个页面用 `PageFrame(actions: [...], child: ...)` 包住：手机上它画标题栏（顶层页大标题 + 搜索，子页返回 + 标题），桌面上标题和返回在外壳顶栏里。标题默认取 `routeTitle()`。
- 异步数据用 `AsyncView(value: ref.watch(xxxProvider), skeleton: () => 用假数据画的真实布局, data: ...)`：首次加载显示骨架屏，刷新时保留旧内容，失败显示错误和重试。
- 手机和桌面用 `isDesktopLayout(context)`（宽度 ≥ 720）区分，同一个路由各自布局。
- 跳转：顶层用 `context.go()`，进入子页用 `context.push()`；返回用 `goBack(context)`。

### 读数据与写后刷新

- 读：只通过 `lib/data/providers.dart` 里的 provider，例如 `subscriptionDetailProvider(id)`、`upcomingProvider`、`spendingProvider(SpendingQuery(...))`、`servicesProvider(false)`。
- 写：`final api = ref.read(requireApiProvider);` 调用 `api.createRecord / updateRecord / deleteRecord / setRenewal / recordBalance ...`，成功后调用 `ref.refreshTessera()`，它会失效全部远程数据。个人数据量小，统一失效比逐个维护依赖可靠。
- 写操作用 `runWrite(context, () => ..., success: '已保存', onConflictRefresh: ref.refreshTessera)` 包住：成功提示、版本冲突弹出"数据已被修改 → 刷新后重试"、其他错误提示一次处理。需要就地显示字段错误时传 `rethrowValidation: true`，从 `ApiException.fieldErrors[字段]` 取文案。
- 更新和删除都要带读取时的 `version`；冲突时 `ApiException.current` 是服务端的当前记录。

### 共用组件

| 组件 | 文件 | 用途 |
| ---- | ---- | ---- |
| `showAdaptiveSheet` | `widgets/adaptive_sheet.dart` | 手机底部面板（弹性滑入）/ 桌面居中对话框（缩放淡入） |
| `showConfirm`、`showSuccess`、`showFailure`、`runWrite`、`describeError` | `widgets/feedback.dart` | 确认框、toast、写操作统一处理 |
| `TextFieldX`（`.multiline`）、`IntField`、`MoneyField`、`CurrencyPicker`、`EnumSelect`、`CycleField`、`DateField`、`SwitchField`、`TagPicker`、`TagChip`、`FieldColumn` | `widgets/fields.dart` | 表单控件；空值回调 `null`（= 未知），金额始终是字符串，最多 6 位小数 |
| `StatusBadge`、`AvailabilityBadge`、`UsageBadge`、`RenewBadge` | `widgets/badges.dart` | 图标 + 文字的胶囊徽标 |
| `Section`、`Panel`、`PropertyRow` | `widgets/section.dart` | 分区标题、面板、属性行（空值显示"未知"） |
| `AsyncView`、`TesseraSkeleton` | `widgets/async_view.dart` | 加载 / 错误 / 数据三态与骨架屏 |
| `EmptyState`、`ErrorState` | `widgets/states.dart` | 空状态与错误 |
| `TicketCard`、`CategorySeal` | `widgets/` | 票根、小方章；`TicketCard(heroTag: 'ticket-$id')` 用于列表到详情的共享元素过渡 |
| `showSubscriptionEditor` | `features/subscriptions/subscription_editor.dart` | 新建 / 编辑订阅（外壳"新建"、Ctrl+N 都调用它） |
| `openSearch` | `features/search/search_overlay.dart` | 桌面浮层（Ctrl+K）/ 手机 `/search` 页 |

文案取 `lib/l10n/labels.dart`：`label('usage_status', value)`、`enumOptions(group)`、`fieldLabel(field)`；不要在页面里另写枚举文案。

### 动效

只用 `lib/theme/motion.dart` 的令牌，不写死时长：`final m = Motion.of(context);` 然后用 `m.fast`（120ms，按压、悬停、选中）、`m.base`（200ms，切换、展开、弹出）、`m.slow`（320ms，面板滑入、强调）、`m.staggerDelay(i, count)`（列表错峰，每项 30ms，总计不超过 400ms）；曲线用 `Motion.standard` 和 `Motion.emphasized`。系统开启"减少动态效果"时所有时长为 0。现成组件：`PressScale`（按压回弹）、`HoverLift`（桌面悬停抬起）、`FadeSwitch`（内容切换淡入，可带轻微上移）。

### 新增接口

1. 服务端先在 `docs/api.md` 定义并实现。
2. 在 `lib/api/` 对应领域的 `*_api.dart` 扩展里加方法，返回 `lib/api/*_models.dart` 里的类型；模型保留 `raw`，字段用 getter 读取，未知值为 `null`，不默认成 0。
3. 在 `lib/data/providers.dart` 加 provider，并加进 `_invalidateAll` 列表。
4. 在 `test/api_full_integration_test.dart` 加真实服务端测试。

### 测试命名

测试名用 `<接口或领域>：<行为>`，例如 `records：旧版本号返回 version_conflict`、`表单控件 金额输入回调字符串`。集成测试只连真实服务端（`RealServer`），不 mock。

### 启动真实服务端

- 开发：`apps/server` 里 `pnpm start`（端口 3000，读 `.env`）。
- 演示：`pnpm run seed:demo` 后 `TESSERA_DATA_DIR=data/demo PORT=3001 pnpm start`（另需 `TESSERA_PASSWORD`）。
- 测试：`RealServer().start()` 自动起一个临时实例。
