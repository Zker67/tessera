# internal/core/testdata

`fixtures_test.go` 和 `internal/store` 测试使用的对照基准，由 Node 版 `@tessera/core` 计算得出。不要手改；Node 版行为变化后在仓库根目录重新生成：

```sh
node internal/parity/node/gen-fixtures.ts
vp check --fix internal/core/testdata    # 按仓库的格式化规则排版，否则 vp check 不通过
```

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
