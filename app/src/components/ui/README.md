# components/ui

通用组件库。底层用 Animate UI（Base UI 版）的原件，缺的直接用 Base UI；样式全部按 [.ui/](../../../../.ui/README.md) 和 zker67-ui-way 自建。手机主要控件高 ≥ 44、输入框字号 ≥ 16，桌面紧凑一档（Tailwind 前缀 `desk:`，即宽度 ≥ 720）。

| 文件                  | 组件                                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `button.tsx`          | `Button`：图标 + 文字，primary / secondary / ghost / danger，`pending` 时转圈                                          |
| `icon-button.tsx`     | `IconButton`：只有图标，名字在 tooltip 和 aria-label 里，可带快捷键                                                    |
| `tooltip.tsx`         | `Tip`、`TooltipProvider`：悬停说明（说明文字都放这里，界面上不写）                                                     |
| `kbd.tsx`             | `Kbd`：键帽                                                                                                            |
| `input.tsx`           | `Input`（可带图标、末尾内容）、`SearchInput`（清空按钮，Esc 先清空再离开）                                             |
| `field.tsx`           | `Field`：标签 + 控件 + 就地错误（带动画），自动关联 id 和 aria                                                         |
| `select.tsx`          | `Select`：自建下拉，选项可带图标                                                                                       |
| `segmented.tsx`       | `Segmented`：分段选择（外观「跟随系统 / 浅色 / 深色」、详情分段），方向键切换                                          |
| `chips.tsx`           | `Chips`：筛选胶囊，可带数量；手机横向滚动，桌面换行                                                                    |
| `switch.tsx`          | `Switch`                                                                                                               |
| `stepper.tsx`         | `Stepper`：− 数值 + 加快捷值（如提醒提前「1 / 3 / 7 / 14 天」）                                                        |
| `badge.tsx`           | `Badge`：状态徽标（ok / warn / bad / neutral）                                                                         |
| `list-row.tsx`        | `ListRow`：设置行，第二行只写状态                                                                                      |
| `skeleton.tsx`        | `Skeleton`、`LoadingLabel`：与最终内容同尺寸的占位                                                                     |
| `empty-state.tsx`     | `EmptyState`：一句话 + 一个动作（「新建订阅」「清除筛选」）                                                            |
| `dialog.tsx`          | `Dialog`（桌面居中对话框，缩放 + 淡入）、`ConfirmDialog`（写后果，焦点先在「取消」，可给更轻的替代做法如「改为归档」） |
| `sheet.tsx`           | `Sheet`：手机底部面板，拖动条、向下拖关闭，底部按钮固定                                                                |
| `modal.tsx`           | `Modal`：新建 / 编辑用，桌面是对话框、手机是底部面板                                                                   |
| `menu.tsx`            | `Menu`：「更多」菜单，危险操作红字放最后                                                                               |
| `command.tsx`         | `CommandPalette`：Ctrl+K 搜索面板，↑↓ 选择、Enter 打开、Esc 先清空再关闭，末尾固定「新建订阅「q」」                    |
| `toaster.tsx`         | `Toaster`：顶部正中的提示（配合 `lib/toast.ts`），带「撤销」按钮；鼠标悬停、键盘焦点在提示里、窗口在后台时暂停计时     |
| `popover.tsx`         | `PickerPopover`：选择器共用的弹出层和选项样式                                                                          |
| `combobox.tsx`        | `Combobox`：可搜索的单选，可清空，搜不到时「新建「q」」；输入法组字时回车不提交                                        |
| `currency-picker.tsx` | `CurrencyPicker`：常用币种（可按中文名搜）+ 自定义代码，「币种未知」单列，不默认任何币种                               |
| `date-picker.tsx`     | `Calendar`（周一开头）、`DateInput`：可直接输入日期，旁边日历，下方建议日期                                            |
| `cycle-picker.tsx`    | `CyclePicker`：每 N 月 / 年，另有一次性、不适用、未知                                                                  |
| `tag-input.tsx`       | `TagInput`：标签输入，回车或逗号成标签，带建议                                                                         |
| `tabs.tsx`            | `Tabs`：桌面页签（role=tablist，滑动指示条，方向键切换）                                                               |
| `panel.tsx`           | `Panel`（卡片 + 标题行 + 操作）、`PropList`（属性名 / 值）、`Faint`（「未记录」等弱化文字）                            |
| `data-table.tsx`      | `DataTable`：资料页的表格，表头吸顶，整行可点                                                                          |
| `info-tip.tsx`        | `InfoTip`：问号图标，点击或悬停看说明                                                                                  |
| `textarea.tsx`        | `Textarea`：固定高度的多行输入                                                                                         |

弹层（对话框、底部面板、搜索面板）都不锁 `html` / `body` 的滚动，靠遮罩的 `overflow: hidden` + `overscroll-behavior: contain` 挡住滚动；要让 Android 返回键能关闭，用 `lib/overlay.ts` 的 `useOverlay` 管开关。

开发时打开 `/gallery` 能看到每个组件的状态和交互。
