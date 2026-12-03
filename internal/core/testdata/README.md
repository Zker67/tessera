# internal/core/testdata

`fixtures_test.go` 和 `internal/store` 测试使用的对照基准。**基准来自 Node 版，生成脚本见提交 bf6b048**（`internal/parity/node/gen-fixtures.ts`）；G6 删除 Node 代码后不再重新生成，这些文件就是 Go 版行为的固定基准，不要手改。

确实要改某条行为时，先改代码和对应的手写测试，再在这里有针对性地更新相应条目，并在提交说明里写明原因。

| 文件                | 内容                                                                         |
| ------------------- | ---------------------------------------------------------------------------- |
| `zod_cases.json`    | 各输入结构对一批输入的校验结果（成功值或 issues）                            |
| `describe.json`     | `describeAll`、各实体说明和输入 JSON Schema                                  |
| `temporal.json`     | 日期精度、时刻解析与格式化、本地日期、提醒触发时间、日历月推算、日期差、时区 |
| `money.json`        | 金额规范化、定点转换、舍入、除法                                             |
| `jsstrings.json`    | 数字转字符串、字符串长度与转义、比较、大小写、`trim`、按空白切分、默认排序   |
| `stable_hash.json`  | 幂等请求哈希                                                                 |
| `fresh_schema.json` | Node 版新建数据库的 `sqlite_master` 和迁移记录                               |

超过 64 个字符的重复字符串写成 `{"$rep": 单元, "n": 次数}`，测试读取时展开。
