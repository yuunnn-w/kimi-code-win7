# reports/ — 工具生成的清单与门禁结果

`*.json`（不带 `baseline/` 前缀的）是**本次运行的产物**，随时可重新生成；
`baseline/` 下的文件是**提交进仓库的对比基线**，`make check` 用它判断上游是否带来了新的面。

| 文件 | 生成者 | 含义 |
| --- | --- | --- |
| `patch-drift.json` | `tools/patch/verify.mjs` | 每条补丁对某个 ref 的三态结果（exact / 3way / conflict）与冲突文件 |
| `edition-surface.json` | `tools/audit --edition` | 商业面信号命中：文件、次数、样例 |
| `win7-surface.json` | `tools/audit --win7` | Win7 风险面信号命中 |
| `win7-imports.json` | `tools/win7/imports.mjs` | 扫描到的 PE 导入表结论：需要兼容层补的符号、UCRT 导入者、未知 DLL |
| `win7-depends.json`, `analyzer/*.md` | `tools/win7/depends.mjs` | YY.Depends.Analyzer 的原始结论（发布门禁） |
| `sync.json` | `tools/upstream/sync.mjs` | 抓取到的上游 commit 与来源信息 |
| `manual/` | 人 | 真机验证记录（文本结论，不放二进制） |

更新基线只在两种情况下：

1. `make bump APPLY=1` 成功（补丁基线随 pin 前移，`Verified:` 会更新）；
2. 你确实处理了新出现的面（加别名 / 加特性 / 决定 watch），然后
   `node tools/cli.mjs audit --edition --update-baseline`。

不要为了「让 CI 变绿」而更新基线 —— 那正是这个目录存在的意义。
