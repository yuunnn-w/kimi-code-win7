# vendor/ — 下载得到的第三方构建工件

`manifest.json` 是声明：名称、用途、URL、sha256、解压到哪里。`make vendor` 下载并校验；
哈希不匹配直接失败（一个悄悄变了的二进制正是「发布版在 Win7 上起不来」的来源）。

- `vendor/downloads/` 是缓存，不提交；
- `status: unresolved` 表示这条还没有确认过的来源与版本，工具会跳过并说明原因 ——
  宁可留空，也不要放一个看起来能用的 URL。

解压：`.zip` 由 `tools/lib/zip.mjs`（本仓库自己的读取器）按 `extract.targets` 精确取出，`.7z` 交给 7-Zip。
`extract.targets` 可以是文件路径，也可以是**以 `/` 结尾的目录前缀**（`Config/x64/` = 那目录下全部条目），
因为消费方读的就是整个目录（`tools/win7/symbols.mjs`）。任何一条 pin 的路径取不出来 → 这一步直接失败，
并打印归档里真实存在、名字相近的条目。把解压交给宿主的 zip 实现出过一次事：GitHub runner 上的
`Expand-Archive` 抛了内部错误却退出 0，于是一步「成功」而什么都没解出来，下一道门禁只能报「找不到工具」。
`make vendor` 默认在解出后删除归档；`node tools/cli.mjs vendor fetch --no-clean` 保留它，
这样下一次可以离线重新校验同一个字节串。

当前条目：YY-Thunks 桩与 `YY.Depends.Analyzer`、VC-LTL5 导入库（MSVC 路径）、
以及内置 POSIX shell 的 Win7 组合（见 `docs/adr/0005-bundled-shell-floor.md`）。
