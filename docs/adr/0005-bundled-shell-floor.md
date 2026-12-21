# ADR-0005: 内置 POSIX shell 的 Windows 7 下限

状态：已决定（2026-12-21，用真机与权威导出表测出来的）。

测量结果（同一个 `msys-2.0.dll`，两条 msys2-runtime 版本线）：

| msys2-runtime | 子系统下限 | 导入的 Win8+ 函数 |
| --- | --- | --- |
| 3.6.11-4（上游 lock 当前钉的版本） | 5.2 | `RtlWaitOnAddress`、`RtlWakeAddressSingle`、`PrefetchVirtualMemory` |
| 3.3.6-16（mirror 上仍提供的最后 3.3.x） | 5.2 | 无 |

真机上的对应现象：内置 shell 的 `ls/grep/sed/tar/which/cygpath/cat` 全部可用，
而 `bash.exe`/`sh.exe` 因为链接 `msys-2.0.dll` 得到 `STATUS_ENTRYPOINT_NOT_FOUND (0xC0000139)`。

决定：**不降版本，缺口由我们这一侧在二进制层吸收。** 保持上游 lock 钉住的 3.6.11-4。
曾把 runtime 降到 3.3.x 并实现了替换机制（`config/windows-bash-win7.json` 的 `replaces`），
方向已收回：那是替第三方运行时维护它自己已经放弃的配置；而模型与工具链的行为都是按新版本写的，
降版本等于直接降低 Agent 能力。

2026-12-22 实测：三条缺口不需要降版本也不需要换运行时 —— 把 msys-2.0.dll 的 kernel32/ntdll
两条 import descriptor **改归属**到 `win7fixups.dll`（数组、地址、槽位置一字未动），
其余名字由 kit 生成转发导出。构建主机上 `bash.exe` 报出 5.3.15 并执行文件/管道/sleep 全部通过；
打包链路的 `win7 graph` 对 shell 链 0 unresolved，不再需要 known-open 豁免。
机制与它的限制写在 `docs/win7-compat.md`「第三层的另一半」。

尚未启用的一条路（只有真机证明这条二进制链路不成立时才做）：从上游源码构建 3.6.11-4。
`vendor/downloads/msys2-runtime-3.6.11-4.src.tar.zst` 的 sha256 已核对与上游 lock 的 sourceSha256 一致，
解包在 `vendor/downloads/rt-src/msys2-runtime/`。

### 为什么不是「把导入表搬个地方」（测量记录，免得重新发明）

| 做法 | 结果 |
| --- | --- |
| 逐字节复制导入目录到我们为它腾出的位置，只改 data directory | 镜像拒绝加载（0xC0000135） |
| 追加一个新的节头 | Cygwin 系运行时拒绝加载 |
| 只扩大某个节的 raw 范围（零填充 VA 变文件支撑），不动目录指针 | 正常 |
| 该镜像 `.idata` 里真正的死空间 | 42 字节（拆分描述符需要 ~3.5 KB） |

## 背景

Desktop 在 Windows 上自带一套便携 Git-Bash（`apps/desktop/scripts/prepare-windows-bash.mjs`），
包列表由 `apps/desktop/build/windows-bash-packages.lock.json` 钉住，来源是 msys2 的
`mirror.msys2.org/msys/x86_64`，当前 pin 包含 `bash 5.3.20-2` 与新版 `msys2-runtime`。
agent 的 shell 工具依赖它，所以这不是可选项：**Win7 上这套运行库必须能跑**。

`msys2-runtime` 自身有操作系统下限（新版本使用了较新的 Win32 同步原语），
而 lock 文件是上游产物，会随 bump 变化。

## 决策

1. 用 `20-build` 的一条补丁把「shell 运行库的选择」变成**可覆盖的输入**：lock 文件路径由环境变量
   （`KIMI_WINDOWS_BASH_LOCK`）指定，默认仍是上游文件。这样 Win7 的组合是一份独立数据
   （`vendor/windows-bash/…`），不与上游 lock 混在一起。
2. 选择过程：在 Win7 VM 上按 msys2-runtime 版本降序试，第一个「bash + coreutils + grep/sed +
   cygpath 全部工作」的版本即下限；结果写进 `docs/win7-compat.md#bundled-shell`，并把
   上游 bump 之后 lock 的变化当作 `audit --win7` 的 `bundled-shell-runtime` 信号（已实现，实测 116 命中）。
3. 若某个上游版本把 msys2 升到超过 Win7 下限：**降 Our 的 override，不降上游功能**；
   工具脚本（grep/sed/bash）版本差异由 smoke 测试覆盖，而不是要求用户装 Git for Windows。

## 后果

- 多一个需要跟踪的第三方版本轴（msys2 包），但它是一份数据文件，升级/回滚都是 diff；
- 需要在 CI 里加一个「lock 文件变化」的显式提示（`audit --win7` 已经会在出现新命中时报红）；
- 便携 shell 的安装体积不变（不引入系统依赖），符合「不要求用户安装任何东西」。
