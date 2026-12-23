# 双轨线上 Release（最新 Stable 1.8.0 + 最新 Canary fba9543）发布与 Win7 真机复核（2026-12-23）

## 线上保留的两份 Release（`count = 2`，其余非轨道旧 Release 已自动清理，git tag 保留）

1. **Stable 轨道**：[win7-1.8.0](https://github.com/yuunnn-w/kimi-code-win7/releases/tag/win7-1.8.0)，标题 `v0.2.1 (Kimi Code Desktop 1.8.0) [Stable]`，`prerelease=false`。主安装包 `kimi-code-win7-0.2.1+upstream-1.8.0-win-x64.exe`（`334867537` 字节，sha256 `sha256:2f894e280d88a42fd51b3f76b9f285c56f93a3df4399de421d5b97d45373f715`）+ 独立 Git 包（sha256 `sha256:ed4de177e1e74785d6cd5b4d415727a1eebfeca2cb14742eeb2ae3292fc2a83f`）。
2. **Canary 预发布轨道**：[win7-1.8.0-canary.20261223053650-fba9543](https://github.com/yuunnn-w/kimi-code-win7/releases/tag/win7-1.8.0-canary.20261223053650-fba9543)，标题 `v0.2.1 (Kimi Code Desktop 1.8.0-canary.20261223053650-fba9543) [Canary]`，`prerelease=true`。主安装包 `kimi-code-win7-0.2.1+upstream-1.8.0.canary.20261223053650.fba9543-win-x64.exe`（`335027629` 字节，sha256 `sha256:be2fac0834d16aa07abf9876fc18674b852dddd3cccf3a11ff3749522d99db83`）+ 独立 Git 包（sha256 `sha256:9b6e6fb4143f09489cb02122d34b1d68a011a3733a5b2a853b0d8ed788b151df`）。

上述 4 个资产均已下载到本机实测 sha256，与 GitHub API `digest` 逐一完全一致（Win7 测试用的两份主安装包上传副本 sha256 也一致）。用真实线上数据调用门控验证稳态返回两条轨道均 `track-release-already-up-to-date`、`include: []`（下一次定时任务不会重复构建）。

## 线上两份安装包本身在 Win7 SP1 x64（`6.1.7601`）实测（`allOk = true`）

- **线上 Stable 包（上游 `1.8.0` 正式版）**：默认 `/S` 安装退出码 `0`，`DisplayVersion=1.8.0`。启动到真实窗口后模型对话 + Bash 工具验证 `stableLlmOk=true`；日志 `2026-12-23T11:12:45.511Z INFO  [m2088] [launch] version=1.8.0 channel=stable launch=c40c7ca9bc77 os=win32 6.1.7601 (kernel 6.1.7601) arch=x64 electron=45.1.0 chrome=156.0.8078.49 cpus=20 cpu_model="12th Gen Intel(R) Core(TM) i7-12700" mem=65346MB log=~\.kimi-code-community\logs\kimi-code-desktop.log`、`2026-12-23T11:12:47.373Z INFO  [m2088] [startup] ui-ready at=+1927ms`、Bash 选择 `2026-12-23T11:12:46.773Z INFO  [m2088] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"`。
- **运行中从线上 Stable 升级到线上 Canary 包**：先启动 Stable 到 `7` 个进程，直接执行线上 Canary 安装包 `/S` → 退出码 `0`、旧 PID 剩余 `0`、新 `app.asar` 替换（`canaryAsarChanged=true`），`DisplayVersion=1.8.0-canary.20261223053650-fba9543`（精确 canary tag）。PS 动作 `skipped-same`、Git 动作 `skipped-same`（默认相等跳过），配置与模型设置保留。
- **线上 Canary 包真实运行与对话**：启动到窗口后模型对话 + Bash 验证 `canaryLlmOk=true`；日志 `2026-12-23T11:13:38.173Z INFO  [m6052] [launch] version=1.8.0 channel=stable launch=f4314bf55361 os=win32 6.1.7601 (kernel 6.1.7601) arch=x64 electron=45.1.0 chrome=156.0.8078.49 cpus=20 cpu_model="12th Gen Intel(R) Core(TM) i7-12700" mem=65346MB log=~\.kimi-code-community\logs\kimi-code-desktop.log`、`2026-12-23T11:13:39.898Z INFO  [m6052] [startup] ui-ready at=+1771ms`、Bash 选择 `2026-12-23T11:13:39.127Z INFO  [m6052] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"`。
- **隔离与系统完整**：官方 `Kimi Code.exe` sha256 不变、`System32` UCRT sha256 不变、`~/.kimi-code-community/config.toml` 不变，系统 PowerShell 仍为 2.0、捆绑 PowerShell 仍为 7.2.24；结束时社区正式线上 Canary 版保持已安装状态且未驻留运行。

机器可读原始证据见 `win7-dual-track-online-verification-2026-12-23.json` 与 `dual-track-online-release-metadata-2026-12-23.json`。
