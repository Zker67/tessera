# src/

客户端的 React 页面（React 19 + TypeScript + Tailwind CSS 4，Vite+ 构建）。

| 路径                                  | 内容                                                               |
| ------------------------------------- | ------------------------------------------------------------------ |
| `main.tsx`                            | 入口：TanStack Query、路由、悬停说明、提示；令牌失效时回到登录     |
| `router.tsx`                          | 路由表（代码定义）和每页的标题；所有页面接受 `?overlay=`           |
| `index.css`                           | 主题：亮暗两套颜色、分类色与防伪纹、票根形状、骨架屏、弹层滚动     |
| `mygo.ts`                             | `mygo generate` 生成的 Go 绑定，**不要手改**（已排除在格式化之外） |
| [`lib/`](lib/README.md)               | 数据层和工具：请求、查询、连接、外观、格式化、弹层开关             |
| [`components/`](components/README.md) | 组件：通用组件库、票根、外壳                                       |
| [`pages/`](pages/README.md)           | 页面                                                               |
| [`fonts/`](fonts/README.md)           | 数字字体 Barlow Condensed                                          |

颜色、字号、圆角、动效都按 [.ui/](../../.ui/README.md) 的设计合同；交互规则见 zker67-ui-way。手机（< 720）和桌面（≥ 720）共用路由和数据层，各自有布局组件。
