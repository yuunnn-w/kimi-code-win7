# ADR-0005: 内置 POSIX shell 的 Windows 7 下限

状态：已决定（2026-12-21，用真机与权威导出表测出来的）。

测量结果（同一个 `msys-2.0.dll`，两条 msys2-runtime 版本线）：

| msys2-runtime | 子系统下限 | 导入的 Win8+ 函数 |
| --- | --- | --- |
| 3.6.11-4（上游 lock 当前钉的版本） | 5.2 | `RtlWaitOnAddress`、`RtlWakeAddressSingle`、`PrefetchVirtualMemory` |
| 3.3.6-16（mirror 上仍提供的最后 3.3.x） | 5.2 | 无 |

真机上的对应现象：内置 shell 的 `ls/grep/sed/tar/which/cygpath/cat` 全部可用，
而 `bash.exe`/`sh.exe` 因为链接 `msys-2.0.dll` 得到 `STATUS_ENTRYPOINT_NOT_FOUND (0xC0000139)`。

决定（已收回）：先试过把内置 shell 的 runtime 降到 3.3.x，**这个方向被否决**，理由见下面的「为什么不降版本」。现在保持上游钉住的最新版本（3.6.11-4），把缺口放在我们这一侧解决：导入迁移（已实现，见 `tools/win7/shimimports.mjs` 的新增节回退），必要时从上游源码构建。
理由：那是 msys2 自己放弃 Win7 支持的位置；对一个第三方运行时做导入表搬移（它的 `.idata`
只有 1.5 KB 空余，需要 6.7 KB，而节表后没有插入新节头的位置）是在替别人维护一个 unsupported
配置。降低版本是一条可复核的 lock 变化，功能面（bash/grep/sed/tar）不缩水。

下一步（未做）：`tools/windows-bash/` 增加 `--override msys2-runtime=3.3.6-16` 一类的固定来源
（下载 + sha256 记入 vendor/manifest.json + 覆盖 stage 目录里的 msys-2.0.dll 等），
重新打包，并在真机上跑 `probe.cmd shell` 期望 `SHELL_OK`。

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
