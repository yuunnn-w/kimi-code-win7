# 线上 v0.2.0 Release 资产下载与 Win7 真机复核（2026-12-23）

线上 Release：[v0.2.0](https://github.com/yuunnn-w/kimi-code-win7/releases/tag/v0.2.0)（标题 `v0.2.0 (Kimi Code Desktop 1.8.0-canary.20261222081704-f36086c)`，`draft=false`、`prerelease=false`），CI run `51256713750`（源码 commit `bb6aa09f6bf8d8fb13828b8079b327fba9504ddc`，`series` 与 `app` 均 `success`）。

## 线上资产核对（下载实测 sha256 与 GitHub API `digest` 逐字节一致）

- 主安装包 `kimi-code-win7-0.2.0+upstream-1.8.0.canary.20261222081704.f36086c-win-x64.exe`：`334853208` 字节，sha256 `sha256:0a15f2b3a639eed8e24f486ee1cf104ae0e9fb0c85df3b4dda3e844c11cdfa5d`，`state=uploaded`。
- 独立 Git 安装包 `Git-2.56.1.2-Win7-x64.exe`：`78334649` 字节，sha256 `sha256:2eb395da4ba9162ecc4c994ac9b344d130545a0bc74896c8df844066e5143a04`，`state=uploaded`。

## Win7 SP1 x64（`6.1.7601`）线上包本身实测结果（`allOk = true`）

- **线上 `v0.1.0` → 线上 `v0.2.0` 运行中覆盖升级**：先在 Win7 安装旧线上 `v0.1.0`（基线 `DisplayVersion=1.7.2`，`app.asar` sha256 `543edd36746b5e3ab56799d3fc562d0f6146d9ad03e6495dbdd7ff5cb9fdb8e6`），启动它到 `7 个进程运行中`，直接执行下载来的线上 `v0.2.0` 主安装包 `/S`（默认参数）：退出码 `0`、旧 PID 剩余 `0`、程序目录预置残留文件清除（`strayRemoved=true`）、新 `app.asar` 哈希 `7fdc27c6da366c384a19ba8b25a6eecaa770d38b2f17aa3f71a679b822406ba0` 与旧版不同且确实替换。升级后 `DisplayVersion=1.8.0-canary.20261222081704-f36086c`、`DisplayName=KimiCodeCommunity 1.8.0`，仅一个 `HKLM` 卸载项。
- **数据与捆绑组件保留**：`config.toml` sha256 不变，社区 home 与 Electron userData 标记文件全保留；PS `7.2.24`、Git `git version 2.56.1.windows.2`、系统 `powershell.exe` `2.0` 均符合预期。
- **线上 `v0.2.0` 启动与真实模型 + Bash 工具**：升级后重启到达 `2026-12-23T05:53:27.259Z INFO  [m5424] [startup] ui-ready at=+1691ms`，启动横幅 `2026-12-23T05:53:25.632Z INFO  [m5424] [launch] version=1.8.0 channel=stable launch=b1d1ada68250 os=win32 6.1.7601 (kernel 6.1.7601) arch=x64 electron=45.1.0 chrome=156.0.8078.49 cpus=20 cpu_model="12th Gen Intel(R) Core(TM) i7-12700" mem=65346MB log=~\.kimi-code-community\logs\kimi-code-desktop.log`（`version=1.8.0`），Bash 选择日志 `2026-12-23T05:53:26.669Z INFO  [m5424] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"`。用内嵌 kap-server 对 `http://192.168.0.112:8080/v1` 跑两轮对话，Bash 工具真实创建 `bash-proof.txt` 并读回标记串（`toolOutputExact=true`、`fileOnDiskExact=true`、第二轮回复含精确标记 `llmAssistant2HasMarker=true`）。
- **线上独立 Git 安装包**：在自定义隔离目录（路径含空格）安装与运行 `2.56.1.windows.2`、运行中进程在卸载时被清理并删净目录，再恢复 `C:\Program Files\Git` 全过（`onlineStandaloneGitCustomIsoOk=true`），测试期间系统 Git 未受影响。
- **官方与系统完整性**：官方 `Kimi Code.exe` sha256 不变、官方 `~/.kimi-code/logs/kimi-code-desktop.log` 字节数前后不变、`System32\ucrtbase.dll` sha256 不变；结束时社区版已安装且未在后台驻留进程。

机器可读原始证据见同目录 `win7-online-v020-verification-2026-12-23.json` 与 `online-v020-release-metadata-2026-12-23.json`。
