# `0.2.3` 双轨线上 Release（Stable 1.8.1 + Canary 1.9.0-canary.5196b4b）发布与 Win7 真机完整复核（2026-12-27）

## 本轮漏追的原因与通用化修复

- 上游预览版更新到 `kimi-code-desktop@1.9.0-canary.20261225211823-be117e0`（`2026-12-25T21:49:00Z`）与 `kimi-code-desktop@1.9.0-canary.20261227022320-5196b4b`（`2026-12-27T02:42:48Z`），正式版在 `2026-12-27T08:06:04Z` 更新到 `kimi-code-desktop@1.8.1`。
- 原因（run `51870006866`）：`12-26 00:20 UTC` 定时 gate 正确识别 `be117e0` 并启动 `track-canary`，但 `work prepare` 报 `patch 00-edition/0004-do-not-update-the-community-build-from-a-commercial-feed.patch does not apply`。上游在 `apps/desktop/src/main/app/lifecycle.ts` 的 `import { initAutoUpdater } from '../release/updater';` 下一行新增无关的 `import { stopExtraPrPreviewProcesses } from '../release/pr-preview-extra-window';`，冲掉了 `0004` 的 import hunk 上下文。随后多次定时运行按用户规则 `previous-run-failed-and-repo-unchanged` 暂停 Canary，直到本仓库有新提交。
- **通用化重构（提交 `baf1a93`，版本 `0.2.2` → `0.2.3`）**：
  - 退役易碎行补丁 `00-edition/0004`（删除文件并从 `patches/series` 移除，补丁序列 19 → **18**）。
  - 新增整模块 L1 替换：`aliases.json` 非可选规则 `apps/desktop/src/main/release/updater.ts` → `overlay/companion/build/stubs/updater.ts`。该文件在全部受支持版本存在且 20 个导出面完全一致；`initAutoUpdater`/`startAutoUpdater` 空操作/返回 null，`requestUpdateCheck` 返回 `{ outcome: 'unsupported' }`，`fetchReleaseNotes` 返回 `{}`，下载/安装/自动下载全部惰性，`updateChannelFromVersion` 保留纯函数逻辑。`electron-updater` 原本只被 `updater.ts` 引用，现在彻底不进主进程 bundle。上游再重构 `lifecycle.ts` 或调用方都不会影响自动更新门禁。
  - `20-build/0006`（`publish: null`）保持不变；`channels.autoUpdate=false`/`autoUpdateEnabled()` 保留给 edition API 与单测。
  - 规则数变为 **9 非 optional + 12 optional = 21 条**；激活数：主 pin `f36086c` 13、`1.8.0` 16、`23f733c` 16、`1b73a93`/`be117e0`/`5196b4b` 各 17。本地对 6 个 pin 全部验证：`work prepare` 18/18、`check-stubs`（13/16/16/17/17/17 全过）、`overlay check` 28 files 0 errors、`audit statusFindings=[]`；`npm test` 60 条（58 pass / 2 预期 skip / 0 fail）、`make check` 7/7。

## CI 构建与线上 Release 核实

- CI run **`52079263021`**（`force=true` 双轨并行，`head=baf1a93`）：`gate`、`track-stable`、`track-canary` 全部 **`success`**。两轨道 `work prepare`（18/18）、`check-stubs`（Canary 17、Stable 16）、完整 `build dist`（含 `check-bundle` 新 updater stub 规则与其余全部生效规则触发、`package-check`、Win7 依赖门禁）全过。同提交 `ci` push run `52079262689` `series` 也 `success`（`app` skipped）。
- 线上当前**恰好 2 份非草稿 Release**，各 **1 个**主安装包资产（旧 `win7-1.8.0` 与旧 Canary `1b73a93` Release 已被 prune 清理，git tag 保留）：
  1. **Stable**：tag `win7-1.8.1`，标题 `v0.2.3 (Kimi Code Desktop 1.8.1) [Stable]`，`prerelease=false`。资产 `kimi-code-win7-0.2.3+upstream-1.8.1-win-x64.exe`，`334831203` 字节，sha256 `81f78c674da30e356d4f7ab93352afd1b8b58c50850a47de2454013819afd0b2`（本机下载实测 sha256 与大小均与 API `digest`/`size` 一致）。
  2. **Canary**：tag `win7-1.9.0-canary.20261227022320-5196b4b`，标题 `v0.2.3 (Kimi Code Desktop 1.9.0-canary.20261227022320-5196b4b) [Canary]`，`prerelease=true`。资产 `kimi-code-win7-0.2.3+upstream-1.9.0.canary.20261227022320.5196b4b-win-x64.exe`，`335800739` 字节，sha256 `f488b6a929a03aa87933ea08d1057e92e4217ba5ce514bc9c038aa06eb03f670`（本机下载实测 sha256 与大小均与 API `digest`/`size` 一致）。
- 发布后复核上游：最新正式版即 `kimi-code-desktop@1.8.1`，最新预览即 `kimi-code-desktop@1.9.0-canary.20261227022320-5196b4b`。用真实线上数据调 `runGate`：`include=[]`，两轨道均 `track-release-already-up-to-date`。

## 线上两份 `0.2.3` 安装包在 Win7 SP1 x64（`6.1.7601`）真机实测（全部通过）

测试机 `azusa@192.168.0.107`，全程官方版与社区版严格分开（不杀/不改 `Kimi Code.exe`、`C:\Program Files\Kimi Code`、`~/.kimi-code` 与 `System32`）。两份安装包上传到 Win7 后与 API 字节数一致。

### 1. 线上 Stable `0.2.3`（上游 `1.8.1`）

- 默认 `/S` 安装退出码 **`0`**，`DisplayVersion` 精确为 **`1.8.1`**。
- **`C:\Program Files\KimiCodeCommunity\resources\app-update.yml` 不存在（`APP_UPDATE_YML_ABSENT=True`）**——新 updater stub + `20-build/0006` 下商业更新源配置不再随包发布。
- 桌面会话 `schtasks` 启动到达 `ui-ready`（7 个进程）：
  - `2026-12-27T08:36:35.003Z INFO  [m1656] [launch] version=1.8.1 channel=stable ... os=win32 6.1.7601 (kernel 6.1.7601) ... electron=45.1.0 chrome=156.0.8078.49`
  - `2026-12-27T08:36:40.148Z INFO  [m1656] [startup] ui-ready at=+5208ms`

### 2. 线上 Canary `0.2.3`（上游 `1.9.0-canary.20261227022320-5196b4b`）

- **覆盖升级与捆绑组件**：`/S` 安装退出码 **`0`**，`DisplayVersion` 精确为 **`1.9.0-canary.20261227022320-5196b4b`**；`pwsh` 仍为 `7.2.24`，Git `git version 2.56.1.windows.2` 且 `LastInstallAction=skipped-same`（相等跳过），系统 PowerShell 仍为 `2.0`。
- **GUI 启动**：拉起 8 个进程并到达 `ui-ready`：
  - `2026-12-27T08:37:11.784Z INFO  [m5008] [launch] version=1.9.0 channel=stable ... os=win32 6.1.7601 ... electron=45.1.0`
  - `2026-12-27T08:37:14.620Z INFO  [m5008] [startup] ui-ready at=+2877ms`
  - `2026-12-27T08:37:14.059Z INFO  [m5008] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"`
- **真实模型对话 + Bash 工具写文件（两轮协议 + 磁盘副作用双证据，`result="PASS"`，退出码 0，50 秒）**：
  - 使用用户提供的局域网模型服务 `http://192.168.0.112:8080/v1`。注意该服务当前已把模型切换为 `deepseek-v4.1-flash-1214`（原 `qwen3.8-flash-next-iq3_s` 已卸载，请求会 404 model_not_found），测试用临时 provider 配置指向该模型；测试脚本在 `finally` 中停止进程后按**原字节恢复 `config.toml`** 并核对 sha256：**`CONFIG_SHA_MATCH_AFTER_RESTORE=True`**（无残留改动，无任何密钥写入仓库）。
  - 探针结果（通过内嵌 kap-server 驱动线上安装包本体）：第 1 轮 `turn1.outcome="completed"`，模型发起 Bash 工具调用命令精确为 `echo KIMI_WIN7_BASH_FILE_OK > bash-proof.txt && cat bash-proof.txt`；`toolCallOutcome="completed"`，`toolOutputRaw="KIMI_WIN7_BASH_FILE_OK\n"`（`toolOutputExact=true`）；Win7 磁盘事前不存在的 `D:\Code\kimi-code-win7\llm-work2\bash-proof.txt` 被真实创建且内容精确为 `"KIMI_WIN7_BASH_FILE_OK\n"`（`fileOnDiskExact=true`）；第 2 轮追问 `assistant2Text` 精确为 `"KIMI_WIN7_BASH_FILE_OK"`，`turn2.outcome="completed"`；`result="PASS"`。

### 3. 隔离与结束状态

- 测试结束时社区进程全部退出（剩余 `0`），临时计划任务均已删除；官方 `Kimi Code.exe` sha256 不变、官方进程数不变、`System32\ucrtbase.dll` sha256 不变、`config.toml` 原字节恢复后 sha256 不变。
- Win7 上最终保留**线上 Canary `0.2.3`（`5196b4b`）已安装、未驻留运行**；本机与 Win7 上本次验证下载的临时安装包副本和脚本均已清理。
