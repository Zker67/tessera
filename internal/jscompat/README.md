# internal/jscompat

在 Go 里复现 Node 版业务核心依赖的 JavaScript 运行时语义，保证 Go 版与 Node 版对同一输入给出同样的输出。

| 文件         | 内容                                                                                                                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `object.go`  | `Object`：保持键顺序的 JSON 对象（数组下标形式的键排在前面，其余按插入顺序）；`Undefined`；`Marshal`（与 `JSON.stringify` 相同的输出，不转义 `<>&`、U+2028、U+2029）；`MarshalIndent`（`JSON.stringify(v, null, indent)`） |
| `decode.go`  | `Decode`（对应 `JSON.parse`：数字一律 `float64`，重复键取最后一个值、保留第一次出现的位置）、`Normalize`、`TypeOf`、`Truthy`                                                                                               |
| `number.go`  | `NumberToString`（`String(number)`）、`StringToNumber`（`Number(string)`）、`IsInteger`、`IsSafeInteger`、`MathRound`                                                                                                      |
| `uri.go`     | `DecodeURIComponent`（非法序列返回 `ErrURIMalformed`）、`EncodeURIComponent`                                                                                                                                               |
| `strings.go` | `Trim`、按空白切分、UTF-16 长度与截取、默认排序（按 UTF-16 码元比较）、`toUpperCase` / `toLowerCase`、`JSON.stringify` 字符串转义、`localeCompare`（`golang.org/x/text/collate`，根语言）                                  |

大部分函数由 `internal/core/fixtures_test.go` 用 Node 版生成的基准（`internal/core/testdata/jsstrings.json` 等）逐条验证（G1–G2 期间还经过 Node↔Go 对照，见提交 bf6b048）；入口层用到的 `StringToNumber`、URI 编解码、`MarshalIndent` 在 `jscompat_test.go` 里按 Node 26 的结果验证。
