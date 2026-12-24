# 线上双轨 Release（Stable 1.8.0 + Canary 1.9.0-canary.23f733c）与 Win7 真机复核（2026-12-24）

## 背景与原因定位

上游桌面预览版发布 `kimi-code-desktop@1.9.0-canary.20261224032335-024c2ec`（`2026-12-24T04:03:15Z`）与 `kimi-code-desktop@1.9.0-canary.20261224082645-23f733c`（`2026-12-24T08:54:27Z`），而本仓库 Canary Release 停在 `1.8.0-canary.20261223053650-fba9543`。定位到三层原因：

1. **GitHub Actions 定时器漏投**：`02:46 UTC` 到 `10:41 UTC` 间本仓库无任何 `upstream-sync` `schedule` 运行（`git-upstream-sync` 同期亦从 03:42 跳到 10:56）。
2. **上游 `1.9.0` 包结构大重组导致补丁失败**：上游删除 7 个 `packages/app-*` 包并内联到 `apps/desktop/src/renderer/{client,core,...}`，反馈客户端从 `packages/account/src/managed-feedback*.ts` 挪到 `packages/agent-core-v2/src/features/feedback/{feedbackClient,feedbackUploadClient}.ts`。旧补丁 `00-edition/0001`（`apps/desktop/package.json` 上下文）与 `00-edition/0005`（`packages/app-client/package.json` 被删、`auth.ts` import 变化）无法应用。
3. **失败暂停按设计生效**：`10:41 UTC` 的定时运行（run `51567878047`）gate 正确选中 `23f733c` 并只跑 `track-canary`，但 `track-canary` 在 `work prepare` 失败；此后因「该轨道上次构建失败且本仓库无新提交」规则，后续定时运行暂停 Canary 构建（Stable 已是最新不受影响）。

修复过程中又发现首版重生成 `0001` 漏带了 `pnpm-workspace.yaml` 的 `- companion/*` 注册行（run `51604402423` 两轨道 `pnpm install` 报 `ERR_PNPM_WORKSPACE_PKG_NOT_FOUND`），已补回并加单测钉死 `0001`/`0005` 文件覆盖范围。

## 修复与 CI 构建结果

- 提交 `747dc9c`（跨布局补丁 + 4 组 optional 路径对别名 + cron 改 `7,27,47 * * * *` + 日志归档 `if-no-files-found: ignore`）与 `960d254`（补回 `0001` 的 `pnpm-workspace.yaml` 注册并加单测）。
- 推送 `960d254` 后手动触发默认门控（`force=false`）run **`51605832471`**（结论 `success`）：
  - `gate` 成功：Stable 已最新跳过、只调度 `track-canary`；上次失败因新提交自动解除暂停（实测验证了正常自动闭环，不靠 `force`）。
  - `track-canary` 在上游 `kimi-code-desktop@1.9.0-canary.20261224082645-23f733c`（commit `23f733c5a1...`）上完成 `work prepare`（19/19）、`check-stubs`（15/15）、完整 `build dist`（含 `check-bundle` 15 条规则全部触发、`package-check`、Win7 导入/依赖图/运行检查）并发布。
  - `release prune --mode tracks` 自动清掉旧 Canary Release `win7-1.8.0-canary.20261223053650-fba9543`（git tag 保留未删）。
- 本机 `npm test` 57 pass / 2 skip（未编 `compat/out` 的预期 fixture 跳过）/ 0 fail，`make check` 7/7；用本机 `pnpm 10.33.0` 对 `1.8.0` 与 `1.9.0` 临时树跑 `pnpm install --lockfile-only --ignore-scripts` 均 `exit=0`。

## 当前线上两份 Release（核实 `count = 2`，各只有 1 个主安装包资产）

1. **Stable**：tag `win7-1.8.0`，标题 `v0.2.1 (Kimi Code Desktop 1.8.0) [Stable]`，`prerelease=false`；资产 `kimi-code-win7-0.2.1+upstream-1.8.0-win-x64.exe`，`334867537` 字节，sha256 `2f894e280d88a42fd51b3f76b9f285c56f93a3df4399de421d5b97d45373f715`（与上一轮已在 Win7 实测 `allOk=true` 的 Stable 包同一字节串）。
2. **Canary**：tag `win7-1.9.0-canary.20261224082645-23f733c`，标题 `v0.2.1 (Kimi Code Desktop 1.9.0-canary.20261224082645-23f733c) [Canary]`，`prerelease=true`；资产 `kimi-code-win7-0.2.1+upstream-1.9.0.canary.20261224082645.23f733c-win-x64.exe`，`335082437` 字节，sha256 `706fd82acbc36bf682b176cd756d895e0abe160a8322c175c700225fab2ead02`（下载实测 sha256 与 API `digest` 一致，`size` 一致）。
3. 发布完成后用真实线上数据调 `runGate`：`include=[]`，Stable `kimi-code-desktop@1.8.0` 与 Canary `kimi-code-desktop@1.9.0-canary.20261224082645-23f733c` 均 `run=false`、`reason=track-release-already-up-to-date`（后续定时/手动默认门控不会重复构建）。发布前已重新核对上游最新 release：最新正式版仍为 `kimi-code-desktop@1.8.0`，最新预发布仍为 `kimi-code-desktop@1.9.0-canary.20261224082645-23f733c`。

## 线上 Canary `1.9.0` 安装包在 Win7 SP1 x64（`6.1.7601`）真机实测

机器 `azusa@192.168.0.107`，测试前装的是旧线上 Canary `1.8.0-canary.20261223053650-fba9543`。

- **在线包下载与上传一致性**：线上主包下载到本机 sha256 与 API `digest` 一致；`scp` 上传到 Win7 后字节数 `335082437` 一致。
- **覆盖升级**：直接执行线上 `canary-1.9.0.exe /S` → 安装器退出码 **`0`**，`INSTALL_SECONDS=17` 秒；卸载注册项 `DisplayVersion` 从 `1.8.0-canary.20261223053650-fba9543` 更新为精确的 **`1.9.0-canary.20261224082645-23f733c`**，`C:\Program Files\KimiCodeCommunity\KimiCodeCommunity.exe` 与 `resources\app.asar` 均存在。
- **捆绑组件与系统 PowerShell 隔离**：`pwsh.exe` 版本仍为 `7.2.24`；`git.exe --version` 为 `git version 2.56.1.windows.2`；Git `LastInstallAction` 为 `skipped-same`（相等跳过）；系统 `powershell.exe` 仍为 `2.0`。
- **真实 GUI 启动到 `ui-ready`（Session 1 计划任务）**：`schtasks` 启动后拉起 **`8`** 个社区进程，`UI_READY=True`（本次进程 `m4232` 日志行：`2026-12-24T15:04:28.831Z INFO  [m4232] [startup] ui-ready at=+1643ms`）；启动横幅 `2026-12-24T15:04:27.247Z INFO  [m4232] [launch] version=1.9.0 channel=stable ... os=win32 6.1.7601 (kernel 6.1.7601) ... electron=45.1.0 chrome=156.0.8078.49`；Bash 选择 `2026-12-24T15:04:28.283Z INFO  [m4232] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"`（优先选用我们适配的系统 Git Bash）。
- **退出与隔离完整性**：关闭后社区进程剩余 `0`，测试任务已删除；官方 `Kimi Code.exe` sha256 前后不变、官方进程数不变（`0`），`System32\ucrtbase.dll` sha256 不变，`~/.kimi-code-community/config.toml` sha256 不变。结束时 Win7 上保留已安装未运行的线上最新 Canary `1.9.0` 版本。
- **如实边界**：本次真机复核时局域网测试模型服务 `192.168.0.112:8080` 未在运行（本机 TCP 连接返回 `10061` 拒绝），因此本轮未跑 LLM 对话 + Bash 工具调用；功能运行证据覆盖安装/升级、GUI 到 `ui-ready`、Bash 运行时选择与隔离边界（LLM + Bash 对话能力已在同一构建配方的 Stable `1.8.0` 与先前 canary 上验证通过，且 CI 的 `build dist` 全部门禁在本次 `1.9.0` 包上通过）。
