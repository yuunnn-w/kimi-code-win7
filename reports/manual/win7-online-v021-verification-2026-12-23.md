# 线上 v0.2.1 Release 资产下载与 Win7 真机复核（2026-12-23）

线上 Release：[v0.2.1](https://github.com/yuunnn-w/kimi-code-win7/releases/tag/v0.2.1)（`v0.2.1 (Kimi Code Desktop 1.8.0-canary.20261222081704-f36086c)`，`draft=false`、`prerelease=false`）。

## 线上资产 sha256 核对（本机下载实测 == GitHub API `digest` == Win7 上传副本实测）

- 主安装包 `kimi-code-win7-0.2.1+upstream-1.8.0.canary.20261222081704.f36086c-win-x64.exe`：`334858378` 字节，sha256 `sha256:23d3387ec1ee2358ee19260937d286a39ce6e2afefb6da0dce728c19920ea297`，`state=uploaded`。
- 独立 Git 安装包 `Git-2.56.1.2-Win7-x64.exe`：`78339557` 字节，sha256 `sha256:72b3f84c822025fc4f1a56041fbf43fb4cdc457aca424f5433b48620444585a8`，`state=uploaded`。

## Win7 SP1 x64（`6.1.7601`）线上 `v0.2.1` 资产本身实测（`allOk = true`）

- **线上独立 Git 安装包自身逻辑**：隔离目录全新装 `installed` → 相等默认 `skipped-same`（文件 mtime 未变）→ 卸载与系统 Git 自动修复全过（`onlineStandaloneGitIsoOk=true`）。
- **线上旧版 → 线上新版运行中升级与委托相等跳过**：先装线上 v0.2.0 并运行到 `7` 个进程，直接执行线上 v0.2.1 主安装包 `/S` → 退出码 `0`、旧 PID 剩余 `0`、新 `app.asar` 替换；PS `KimiLastPs72Action=skipped-same`、Git `LastInstallAction=skipped-same`（`KimiLastGitInstallerExit=0`），PS/Git mtime 未变（相等跳过确实未重装），配置与标记保留，`DisplayVersion=1.8.0-canary.20261222081704-f36086c`。
- **线上包可选强制重装**：线上 v0.2.1 执行 `/KIMI_REINSTALL_BUNDLES` → PS `reinstalled`（MSI 退出码 `3010`）版本 `7.2.24`、Git `reinstalled` 版本 `git version 2.56.1.windows.2`、Git Bash 正常（`V021_GIT_BASH_OK`）、系统 PS 仍 `2.0`。
- **线上 v0.2.1 启动与真实模型 + Bash**：启动横幅 `2026-12-23T06:57:18.810Z INFO  [m1068] [launch] version=1.8.0 channel=stable launch=521d2d28d33b os=win32 6.1.7601 (kernel 6.1.7601) arch=x64 electron=45.1.0 chrome=156.0.8078.49 cpus=20 cpu_model="12th Gen Intel(R) Core(TM) i7-12700" mem=65346MB log=~\.kimi-code-community\logs\kimi-code-desktop.log`，到达 `2026-12-23T06:57:20.715Z INFO  [m1068] [startup] ui-ready at=+1964ms`，Bash 选择 `2026-12-23T06:57:20.027Z INFO  [m1068] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"`；内嵌 kap-server 对 `192.168.0.112:8080/v1` 两轮对话 + Bash 写文件全过（`llmBashPass=true`、`llmToolOutputExact=true`、`llmFileOnDiskExact=true`、第二轮精确标记 `true`）。
- **官方与系统完整性**：官方 exe sha256、官方日志字节数、`System32\ucrtbase.dll` sha256 全程不变。

机器可读原始证据见 `win7-online-v021-verification-2026-12-23.json` 与 `online-v021-release-metadata-2026-12-23.json`。
