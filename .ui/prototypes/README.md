# F1 设计原型

客户端视觉方向的静态 HTML 原型（2026-11-02 为 Flutter 客户端制作，用户选定方向 D，现作为 MyGo 客户端的美术依据保留）。信息架构见 [01-design.md](../../plans/archive/2026-11-02-flutter-client/01-design.md)。

## 怎么看

直接用浏览器打开 [index.html](./index.html)，从入口页进入各个方向。每个方向的页面顶部都可以切换：

- 手机 / 桌面：Android 竖屏布局，或 Windows 窗口布局。
- 亮 / 暗：两套主题。

原型可以点击：底部导航、新建、进入订阅详情、桌面三栏、Ctrl+K 搜索。字体从 Google Fonts 加载，连不上时会回退到系统字体，观感会有差别。

## 目录

| 路径                                             | 内容                                    |
| ------------------------------------------------ | --------------------------------------- |
| [index.html](./index.html)                       | 入口页，并排列出各个方向                |
| [data.js](./data.js)                             | 共用虚构数据（"今天"固定为 2026-11-02） |
| [a-ticket/](./a-ticket/index.html)               | 方向 A：票根                            |
| [b-mosaic/](./b-mosaic/index.html)               | 方向 B：镶嵌                            |
| [c-gauge/](./c-gauge/index.html)                 | 方向 C：仪表                            |
| [d-ticket-mosaic/](./d-ticket-mosaic/index.html) | 方向 D：A 票根 + B 色块树图，已选定     |

## 约定

- 只用虚构数据；服务名、金额、日期都不对应真实账户。
- 原型只用于比较设计，不是最终实现；选定后写成 `.ui/` 设计合同，再用 Flutter 实现。
- 视觉效果由用户在真实浏览器里验收，Agent 不截图自验。
