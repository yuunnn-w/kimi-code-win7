# vendor/ — 下载得到的第三方构建工件

`manifest.json` 是声明：名称、用途、URL、sha256、解压到哪里。`make vendor` 下载并校验；
哈希不匹配直接失败（一个悄悄变了的二进制正是「发布版在 Win7 上起不来」的来源）。

- `vendor/downloads/` 是缓存，不提交；
- `status: unresolved` 表示这条还没有确认过的来源与版本，工具会跳过并说明原因 ——
  宁可留空，也不要放一个看起来能用的 URL。

当前条目：YY-Thunks 桩与 `YY.Depends.Analyzer`、VC-LTL5 导入库（MSVC 路径）、
以及内置 POSIX shell 的 Win7 组合（见 `docs/adr/0005-bundled-shell-floor.md`）。
