# `0.2.2` 双轨线上 Release（Stable 1.8.0 + Canary 1b73a93）发布与 Win7 真机完整复核（2026-12-25）

## 本轮上游漏追的原因与修复

- 上游预览版更新到 `kimi-code-desktop@1.9.0-canary.20261224185049-1b73a93`（`2026-12-24T19:09:28Z` 发布；最新正式版仍为 `kimi-code-desktop@1.8.0`）。本仓库 Canary 停在上一版 `23f733c`。
- 时间线（线上 Actions 记录）：
  1. `2026-12-24T20:09:56Z` 定时门控（run `51658960792`）**正确识别了 `1b73a93` 并启动 `track-canary`**（说明 20 分钟错峰 cron 捕获到了新预览），`work prepare` 19/19 通过。
  2. 第 8 步 `check-stubs` 失败：`STUB CHECK apps/desktop/src/main/diagnostics/telemetry.ts → stubs/desktopTelemetry.ts: the stub does not export DesktopTelemetryEngine`。
  3. 之后 GitHub 定时投递仍稀疏，`00:28 UTC` 那次（run `51694037285`）按用户设定的规则返回 `previous-run-failed-and-repo-unchanged` 暂停 Canary，直到本仓库有新提交。
- 深入检查发现仅补一个 interface 不够：上游 `1b73a93` 把桌面云上报（`createCloudAppender`）下沉到**新模块 `apps/desktop/src/engine/telemetry.ts`**（含 `wireEngineTelemetry`、`countSessions`、`startPeriodicFlush`），被 `engine-host.ts` 直接运行时引用，供内联引擎、引擎崩溃重启监督器与 utility 进程遥测 RPC 使用。只 stub `main/diagnostics/telemetry.ts` 不仅不能覆盖引擎重启/utility 路径，还会让 `engine/telemetry.ts` 连同 `startPeriodicFlush` 字符串打进 `out/*.cjs`，触发 `package-check` 的 `noStringsIn` 断言。
- 修复（提交 `66fa5e5`，项目版本号 `0.2.1` → `0.2.2`）：
  - 新增 `stubs/engineTelemetry.ts`（`wireEngineTelemetry` 返回 `null`、`countSessions` 返回 `0` 不做 IO），并以 `optional: true` L1 规则替换 `apps/desktop/src/engine/telemetry.ts`（仅在新树存在时生效）。
  - `stubs/desktopTelemetry.ts` 补 `DesktopTelemetryEngine` 接口和 `DesktopTelemetryIdentity` 新增可选字段（`engineProcess?` / `engineEventLoopDelay?`）。
  - `upload.mjs` 新增 `findSupersededMainInstallerAssets`：因版本号提升导致主安装包文件名改变时，在新包上传核对成功（或已确认存在）后删除旧版本号主包资产，保证同一轨道 Release 始终只挂 1 个主包。

## CI 构建与线上 Release 核实

- CI run **`51704176140`**（`force=true` 双轨并行，`head=66fa5e5`）：`gate`、`track-stable`、`track-canary` **全部 `success`**。两轨道的 `work prepare`、`check-stubs`（Canary 16/16、Stable 15/15）、完整 `build dist`（含 `check-bundle` 全部生效规则触发、`package-check` 无 `startPeriodicFlush` 等商业指纹）均通过。同提交 `ci` push run `51704176493` `series` 也 `success`（`app` skipped）。
- 线上当前**恰好 2 份非草稿 Release**，各 **1 个**主安装包资产（旧 `23f733c` Canary Release 已被 prune 清理，Stable `win7-1.8.0` 上的旧 `0.2.1` 主包资产已被新逻辑删除；git tag 均保留）：
  1. **Stable**：tag `win7-1.8.0`，标题 `v0.2.2 (Kimi Code Desktop 1.8.0) [Stable]`，`prerelease=false`。资产 `kimi-code-win7-0.2.2+upstream-1.8.0-win-x64.exe`，`334873909` 字节，sha256 `d0bb89b8155954c270dc4e0f89ca133480cc7c783194ba5de89b8a9bddde7688`（本机下载实测 sha256 与大小均与 API `digest`/`size` 一致）。
  2. **Canary**：tag `win7-1.9.0-canary.20261224185049-1b73a93`，标题 `v0.2.2 (Kimi Code Desktop 1.9.0-canary.20261224185049-1b73a93) [Canary]`，`prerelease=true`。资产 `kimi-code-win7-0.2.2+upstream-1.9.0.canary.20261224185049.1b73a93-win-x64.exe`，`335137035` 字节，sha256 `ed8737f34312619c8cdd571eb89224dd2348ed3389ed500e07e320fc117b9899`（本机下载实测 sha256 与大小均与 API `digest`/`size` 一致）。
- 复核完上游列表（构建后上游未再发新预览），确认当前最新正式版仍为 `kimi-code-desktop@1.8.0`、最新预览仍为 `kimi-code-desktop@1.9.0-canary.20261224185049-1b73a93`，与线上一一对应。用真实线上数据调 `runGate`：`include=[]`，两轨道均 `track-release-already-up-to-date`（定时复查不会重复构建）。
- 本地门禁：`npm test` 58 pass / 2 skip（未编 `compat/out` 的预期 fixture 跳过）/ 0 fail（共 60 条），`make check` 7/7。

## 线上两份 `0.2.2` 安装包在 Win7 SP1 x64（`6.1.7601`）真机实测（全部通过）

测试机 `azusa@192.168.0.107`，全程官方版与社区版严格分开（不杀/不改 `Kimi Code.exe`、`C:\Program Files\Kimi Code`、`~/.kimi-code` 与 `System32`）。两份安装包上传到 Win7 后与 API 字节数一致。

### 1. 线上 Stable `0.2.2`（上游 `1.8.0`）

- 默认 `/S` 安装退出码 **`0`**，`DisplayVersion` 精确为 **`1.8.0`**，`KimiCodeCommunity.exe` 与 `app.asar` 就位。
- 桌面会话 `schtasks` 启动到达 `ui-ready`：
  - `2026-12-25T02:13:44.308Z INFO  [m1340] [launch] version=1.8.0 channel=stable ... os=win32 6.1.7601 (kernel 6.1.7601) ... electron=45.1.0 chrome=156.0.8078.49`
  - `2026-12-25T02:13:46.023Z INFO  [m1340] [startup] ui-ready at=+1793ms`

### 2. 线上 Canary `0.2.2`（上游 `1.9.0-canary.20261224185049-1b73a93`）

- **覆盖升级与捆绑组件**：先从前一线上 Canary `23f733c` `/S` 升级到线上 `0.2.2` Canary（再于 Stable 测试后切回 `0.2.2` Canary 一次 `rc=0`），`DisplayVersion` 精确为 **`1.9.0-canary.20261224185049-1b73a93`**；`pwsh` 仍为 `7.2.24`，Git `git version 2.56.1.windows.2` 且 `LastInstallAction=skipped-same`（相等跳过），系统 PowerShell 仍为 `2.0`。
- **GUI 启动**：拉起 8 个进程并到达 `ui-ready`：
  - `2026-12-25T02:07:44.416Z INFO  [m3088] [launch] version=1.9.0 channel=stable ... os=win32 6.1.7601 ... electron=45.1.0`
  - `2026-12-25T02:07:49.231Z INFO  [m3088] [startup] ui-ready at=+4851ms`
  - `2026-12-25T02:07:48.549Z INFO  [m3088] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"`（Bash 优先选用我们适配的系统 Git Bash）
- **真实模型对话 + Bash 工具写文件（两轮协议 + 磁盘副作用双证据，`result="PASS"`）**：
  - 测试时发现原测试模型机 `192.168.0.112:8080` 在 Win7 上**裸 TCP 连接被目标机主动拒绝**（.NET `TcpClient` 报「由于目标计算机积极拒绝，无法连接」，本机访问 `.112:8080` 却正常——属于 `.112` 服务端/防火墙对 Win7 IP 的限制，非本软件问题）。因此改用局域网另一台 Win7 可连通的本地模型 `http://192.168.0.110:8080/v1`（模型 `qwen3.8-flash-next-iq3_xxs`）。
  - 为不改动机器原有模型设置，测试包装脚本备份 `config.toml` 原字节、临时写入 `qwen-local`→测试 provider 指向 `.110` 并设 `default_model`，在 `finally` 中停止进程后写回原字节并核对 sha256：**`CONFIG_SHA_MATCH_AFTER_RESTORE=True`**（配置零残留改动，本测试也不含任何用户密钥外泄）。
  - 探针结果（`ELECTRON_RUN_AS_NODE` 通过内嵌 kap-server 驱动线上安装包本体）：第 1 轮 `turn1.outcome="completed"`，模型发起 Bash 工具调用命令精确为 `echo KIMI_WIN7_BASH_FILE_OK > bash-proof.txt && cat bash-proof.txt`；`toolCallOutcome="completed"`，`toolOutputRaw="KIMI_WIN7_BASH_FILE_OK\n"`（`toolOutputExact=true`）；Win7 磁盘事前不存在的 `D:\Code\kimi-code-win7\llm-work2\bash-proof.txt` 被真实创建且内容精确为 `"KIMI_WIN7_BASH_FILE_OK\n"`（`fileOnDiskExact=true`）；第 2 轮追问 `assistant2Text` 精确为 `"KIMI_WIN7_BASH_FILE_OK"`，`turn2.outcome="completed"`；探针进程退出码 **`0`**，`result="PASS"`（耗时 23 秒）。

### 3. 隔离与结束状态

- 测试结束时社区进程全部退出（剩余 `0`），临时计划任务均已删除；官方 `Kimi Code.exe` sha256 不变、官方进程数不变、`System32\ucrtbase.dll` sha256 不变、`config.toml` 原字节恢复后 sha256 不变。
- Win7 上最终保留**线上 Canary `0.2.2`（`1b73a93`）已安装、未驻留运行**；本机与 Win7 上本次验证下载的临时安装包副本和脚本均已清理。
