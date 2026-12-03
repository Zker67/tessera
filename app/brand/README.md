# brand/

Tessera 应用图标的源文件，方向 D「票根 + 镶嵌」：墨蓝底上一张斜放的票，票面是分类色拼成的月均拼图，票根是票面黄，交界处是打孔虚线，票根上有一个检票孔。颜色全部取自 [`.ui/tokens.md`](../../.ui/tokens.md)，SVG 手写，不用 AI 生图。

| 文件                  | 作用                                                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `icon.svg`            | 完整图标（带圆角底板），生成 `../resources/icon.png`                                                                         |
| `icon-foreground.svg` | Android 自适应图标的前景层：同一张票缩小到中间安全区，透明底；底色 `#18243D` 写在 `mygo.config.ts` 的 `android.adaptiveIcon` |
| `icon-foreground.png` | 由上一项生成，`mygo.config.ts` 引用                                                                                          |
| `main.go`             | 栅格化程序：用本机 Chrome / Edge 无头模式把两个 SVG 渲染成 1024 × 1024 的 PNG                                                |

改了 SVG 之后，在 `app/` 下重新生成 PNG，再打包：

```bash
go run ./brand
vp run mygo:build              # Windows
vp run mygo:build:android      # Android
```

图标好不好看由用户在桌面、任务栏、安装包和手机启动器上确认，不用截图自验。
