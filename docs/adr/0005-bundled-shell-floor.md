# ADR-0005: 内置 POSIX shell 的 Windows 7 下限

状态：待定（必须先做一次真机选择，再落地成补丁）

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
