# Changelog

本项目的所有显著变更都记录在这里。格式参考 Keep a Changelog；每个发布都写清它针对的上游版本
（`upstream.json` 是唯一事实来源）。

## [Unreleased]

### 双轨上游发布、按轨道保留 Release 与跨版本可选 L1 别名

- **CI 上游同步改为双轨自动构建发布（不再走只开 bump PR 等人合并的旧流程）**：`upstream-sync.yml` 独立跟踪上游最新正式版（`kimi-code-desktop@X.Y.Z`）与最新预发布 canary（`kimi-code-desktop@*-canary.*`）。门控脚本 `tools/ci/upstream-tracks-gate.mjs` 只在各自轨道内选最新 tag（避免预发布版本号/时间戳高于正式版导致正式版被漏掉），按轨道独立判断「该轨道最新 Release 是否已在 GitHub 发布且带完整主安装包资产」（缺失自动补建自愈）与「该轨道上次真正执行的构建 job 是否失败且本仓库无新提交」（只暂停失败的轨道，不互相影响；手动 `workflow_dispatch` 支持 `force=true` 覆盖）。矩阵 `max-parallel: 2`、`fail-fast: false` 并行构建，各自在 runner 本地 `upstream sync --ref --write` 指定上游 tag（绝不把 pin 改动推回 `main`），跑完整 `build dist` 全门禁后发布。
- **Release 只保留最新两份轨道 Release**：本仓库 Release 统一使用轨道 tag `win7-<上游版本>`——一份 `Stable`（标题 `[Stable]`、`prerelease=false`）跟随上游最新正式版，一份 `Canary`（标题 `[Canary]`、`prerelease=true`）跟随上游最新预发布。新增 `tools/release/tracks.mjs` 与 `config/upstream-tracks.json`；`release prune` 新增 `--mode tracks`（`tools/release/prune.mjs`）只保留每轨道最新一份并清除旧同轨道与非轨道遗留 `v*` Release（保护 `currentTag`、git tag 保留不动、删后 API 复核），`ci.yml` 与 `git-upstream-sync.yml` 的发布也统一改为发布到当前 pin 所属轨道 tag 并按轨道清理。`upload.mjs` 新增 `--tag`/`--title`/`--prerelease`（轨道 tag 默认自动派生标题和 prerelease 标志）；`release prepare` 新增 `--tag` 并在正文写明所属轨道。
- **跨版本兼容：L1 `optional: true` 可选别名规则**：`overlay/companion/build/index.mjs` 导出 `activeReplacementRules`（插件、`check-stubs.mjs`、`check-bundle.mjs` 三处共用）——`optional: true` 的规则仅当目标 `upstreamPath` 在当前上游源码树里存在时生效并纳入 `check-bundle` 必触发清单；老 pin 没有该文件时自动跳过。本系列同时兼容 `f36086c`（12 条基础规则）、`1.8.0` 正式版与更新 canary（12 + 3 = 15 条全部触发）。
- **商业面补齐：配额重置卡（quota reset）**：上游在 `1.8.0` 及更新 canary 的 `planUsage.ts` 新增 5 个配额重置辅助导出（`extractQuotaResetPercent` 等），并在设置与移动设置里新增 `useQuotaResetCards` composable 和 `QuotaResetCardsSection.vue` / `QuotaResetHistoryPage.vue` 组件。`stubs/planUsage.ts` 补齐 5 个惰性安全导出（`check-stubs` 只要求不缺导出，老 pin 允许多余导出）；用 3 条 `optional: true` L1 规则把 composable 替换为零网络请求的空控制器、两个 `.vue` 替换为不渲染组件。`config/package-assertions.json` 新增渲染产物 `noStringsIn` 断言 `qr-sec-count`（配额重置卡组件独有 CSS 类名，全树仅出现在该 `.vue` 中），证明新轨道上该商业 UI 确实未进入打包产物。
- **测试与文档**：新增轨道分类/选最新/保留策略/门控独立暂停与自愈/optional 规则生效等纯函数单测与 CI 接线断言；`Makefile` 的 `release-prune` 支持 `MODE=tracks`（默认轨道模式）与 `DRY_RUN=1` 预览；同步更新 README、`docs/upstream-sync-runbook.md`、`docs/architecture.md` 并新增 ADR-0014。
- **Release 只挂主安装包（不再单独挂独立 Git 安装包）**：Git 适配版仍照常编译并内嵌进主安装包默认勾选安装，但 `upstream-sync.yml`、`ci.yml`、`git-upstream-sync.yml` 不再把 `dist/git/Git-*-Win7-x64.exe` 单独上传到 Release；`release upload` 会自动删除目标 Release 上遗留的独立 Git 附件（即使主包已是最新无需重传也会清理），`release prepare` 的产物列表与捆绑组件文案只描述主安装包，线上现有轨道 Release 的独立 Git 附件已同步清理。

### 跟进上游 1.9.0 预览版的大重组与定时追新加固

- **上游 `1.9.0` 预览版（`kimi-code-desktop@1.9.0-canary.20261224082645-23f733c`）包结构大重组适配**：上游将 7 个 `packages/app-*` 包（`app-client`/`app-components`/`app-composer`/`app-core`/`app-i18n`/`app-markdown`/`app-ui`）内联进 `apps/desktop/src/renderer/{client,core,...}`，并把反馈网络客户端从 `packages/account/src/managed-feedback*.ts` 移至 `packages/agent-core-v2/src/features/feedback/{feedbackClient,feedbackUploadClient}.ts`（默认反馈域名改为 `https://api.kimi.com/coding/v1/feedback`）。这导致旧系列在 `work prepare` 时 `00-edition/0001`（`apps/desktop/package.json` 上下文漂移）与 `00-edition/0005`（`packages/app-client` 路径消失）冲突而失败，随后该轨道按「上次失败且本仓库无新提交」规则暂停，造成线上 Canary 停在 `1.8.0` canary。
- **补丁跨布局兼容（一套 series 同时覆盖主 pin、`1.8.0` 正式版与 `1.9.0` 预览版）**：`00-edition/0001` 改用三个版本共有的干净上下文锚点，并在根 `package.json` 的 `devDependencies` 同时登记 `@kimi-win7/edition`（`packages/app-client/package.json` 已随旧包删除，不能再用补丁改；根级依赖保证旧布局 `app-client` 能解析 `@kimi-win7/edition`）。`00-edition/0005` 去掉对 `packages/app-client/package.json` 的修改、只改两个 `.ts` 文件并使用三版本完全一致的 3 行上下文，依靠 `git am --3way` 的 rename 检测在旧布局改 `packages/app-client/src/...`、在 `1.9.0` 自动改到 `apps/desktop/src/renderer/client/...` 且不复活旧目录；守住 `handleBusinessMembershipRevoked` 后新版其余 `isBusinessMembershipRevokedCode` 分支也只调用该空操作。实测三个版本顺序 `git am` 均 19/19 干净应用。
- **L1 别名跨布局双路径映射**：`upgrade.ts` 与 `planUsage.ts` 新增 1.9.0 新路径规则（复用原 stub，导出面一致），`feedbackClient.ts` 与 `feedbackUploadClient.ts` 复用 `managedFeedback` / `managedFeedbackUpload` stub（导出面 14/14 一致；反馈上传因 presign 失败返回而拿不到对象存储预签名 URL，物理阻断附件上传）。4 组新旧路径规则全部标 `optional: true`，每条上游树上每组恰好激活一个：共 8 条恒定规则 + 11 条 optional 规则（合计 19 条），主 pin `f36086c` 激活 12 条、`1.8.0` 与 `1.9.0` 各激活 15 条并全部由 `check-stubs` 验证导出一致。
- **定时器漏跑与日志掩盖加固**：实测 GitHub Actions 在 2026-12-24 `02:46`–`10:41 UTC` 间漏投约 7 小时 `schedule` 事件，`upstream-sync.yml` 定时改为每 20 分钟错峰 `7,27,47 * * * *`（gate 每次约 15 秒、已最新即跳过）；`upstream-sync.yml` 与 `ci.yml` 的构建日志归档 `if-no-files-found` 改为 `ignore`，避免 `work prepare` 等前置步骤失败时额外报「日志文件不存在」。新增新旧路径成对激活单测（`npm test` 58 条），`make check` 7/7 通过。

## [0.2.4] - 2027-01-01

### 追新上游 Stable `1.9.0` 与 Canary `1.10.0-canary`（`ff24440`）并消除两处补丁失效点

- **上游 `1.9.0` 正式版（`e5169a9`）失败原因与修复**：`00-edition/0005` 的根 `package.json` hunk 以上游 `@changesets/changelog-github` 版本行作上下文，上游在 1.9.0 把它从 `0.7.0` 升到 `2.0.1`，导致 `git am --3way` 冲突、`work prepare` 失败；随后按「失败且本仓库无新提交则暂停」规则 Stable 轨道被暂停。修复：把根 `package.json` 的 `@kimi-win7/edition` 依赖登记从 `0005` 移到 `00-edition/0001`，并插在 `devDependencies` 最上方（锚定 `"devDependencies": {` 与稳定的 `@arethetypeswrong/cli`），远离会随版本变化的行；`0005` 变成纯 TS 补丁（只改 `useMainTurnLifecycle.ts` 与 `auth.ts`）。同时确认 `0005` 的函数入口守卫天然覆盖 1.9.0/1.10.0 新增的 `settleMainTurnEnd` 与辅助会话 hook 调用点，TS 两个 hunk 在新版本上 `git am --3way` 可干净合并。
- **上游 `1.9.0-canary` 设置导航重设计导致的 stub 导出缺口**：`0f78be8` 起上游把 `settingsTabs.ts` 改成三组导航（`SETTINGS_NAV_GROUPS` / `visibleSettingsNavGroups` / `SettingsNavTab` / `SettingsNavLink` / `SettingsNavItem` / `SettingsNavGroupId` / `SettingsNavGroup`），旧 `stubs/settingsTabs.ts` 缺 7 个导出，Canary 轨道在 `check-stubs` 失败。新 stub 导出完整面并让 `SETTINGS_NAV_GROUPS` / `visibleSettingsNavGroups` 同样去掉 `remoteControl`；`visibleSettingsTabs` 通过参数个数兼容旧版 `pluginsUnsupported` 语义（1.8.x 两参数）与新版无 `plugins` 标签的单参数调用，且 `browserDisabled` 在新导航函数里生效。
- **补齐套餐/升级卡片商业面**：新增 `stubs/PlanUsageCard.ts`（非 optional，全版本同一路径，渲染空并保留 `reload()` / `isFreeAccountError` 惰性契约）与 `stubs/PlanUpgradeCard.ts`（两条 `optional` 路径覆盖 `packages/app-components/src/settings/` 旧位置与 `apps/desktop/src/renderer/features/settings/` 新位置），关闭 1.9.0 设置重设计后 `AccountPanel` 直接展示的「Free plan / Upgrade now」卡片及空「Plan usage」区块。别名规则数变为 **10 条非 optional + 14 条 optional = 24 条**；激活数：主 pin `f36086c` 15、`1.8.0` 18、`23f733c` 18、`1b73a93+` 19。
- **版本号**：`package.json` `0.2.3` → `0.2.4`，Stable 与 Canary 两条轨道统一重建发布 `0.2.4`。

## [0.2.3] - 2026-12-27

### 自动更新门禁从行补丁升级为整模块 L1 stub（消除补丁失效点）与追新 `5196b4b`

- **退役易碎的行级补丁 `00-edition/0004`，改为 L1 整模块替换 `apps/desktop/src/main/release/updater.ts` → `stubs/updater.ts`**：上游在 `1.9.0-canary.20261225211823-be117e0` 的 `apps/desktop/src/main/app/lifecycle.ts` 中 `import { initAutoUpdater } from '../release/updater';` 下一行新增了无关的 `stopExtraPrPreviewProcesses` 导入，冲掉了 `0004` 的 import hunk 上下文，导致 `work prepare` 失败并按规则暂停 Canary。新方案直接替换 `updater.ts` 整个模块（该文件在全部受支持版本存在且 20 个导出面完全一致）：`initAutoUpdater`/`startAutoUpdater` 返回 null/空操作，`requestUpdateCheck` 返回 `{ outcome: 'unsupported' }`，`fetchReleaseNotes` 返回 `{}`，下载/安装/自动下载全部惰性，`updateChannelFromVersion` 保留纯函数逻辑。这样上游无论怎么重构 `lifecycle.ts` 或调用方都不会让自动更新门禁失效，且 `electron-updater`（原本仅被 `updater.ts` 引用）彻底不进主进程 bundle。`20-build/0006`（`publish: null`）保持不变，`resources/app-update.yml` 依旧不会生成。`edition.json` 的 `channels.autoUpdate=false` / `autoUpdateEnabled()` 仍保留供 edition API 与单测使用。
- 别名规则数变为 **9 条非 optional + 12 条 optional = 21 条**；补丁序列 19 → **18 条**。主 pin `f36086c` 激活 13 条、`1.8.0` 激活 16 条、`23f733c` 激活 16 条、`1b73a93` 与 `5196b4b` 各激活 17 条。`docs/decommercialization.md`、`config/edition-surface.json`、`config/package-assertions.json` 与单测同步更新。
- **版本号**：`package.json` `0.2.2` → `0.2.3`，Stable 与 Canary 两条轨道统一重建发布 `0.2.3`。

## [0.2.2] - 2026-12-25

### 适配上游 `1.9.0` 预览版结构重组与引擎遥测外移（`1b73a93`）

- **支持上游 `1.9.0` 预览包内联重组与跨布局补丁/别名（覆盖 Stable `1.8.0` 与最新预览）**：上游将 7 个 `packages/app-*` 包内联进 `apps/desktop/src/renderer/{client,core,...}` 并将反馈客户端移至 `packages/agent-core-v2/src/features/feedback/`。`00-edition/0001`（含 `pnpm-workspace.yaml` 的 `companion/*` 注册与根 `package.json` 的 `@kimi-win7/edition`）与 `00-edition/0005`（仅改 `.ts`、依靠 `git am --3way` rename 检测落到新旧两套路径）使用跨版本共有上下文锚点；4 组新旧路径 L1 别名全部标 `optional: true` 按树激活。相关细节同时见下方 `[Unreleased]` 中 12-24 的条目。
- **封堵 `1b73a93` 的遥测引擎外移（新增 `engine/telemetry.ts`）**：上游在 `1b73a93` 把桌面云上报 `createCloudAppender` 逻辑从 `main/diagnostics/telemetry.ts` 下沉到新模块 `apps/desktop/src/engine/telemetry.ts`（`wireEngineTelemetry` / `countSessions` 被 `engine-host.ts` 直接引用，供内联引擎、引擎崩溃重启监督器与 utility 进程遥测 RPC 使用），并在原 `telemetry.ts` 新增 `DesktopTelemetryEngine` 类型导出和 `DesktopTelemetryIdentity` 可选字段。原方案只 stub `main/diagnostics/telemetry.ts` 时会在 `check-stubs` 报缺 `DesktopTelemetryEngine`，即便补齐也会把 `engine/telemetry.ts` 打进 `out/*.cjs` 触发 `startPeriodicFlush` 指纹断言并留下重启/utility 路径绕过的口子。修复：`stubs/desktopTelemetry.ts` 补齐 `DesktopTelemetryEngine` 接口与新可选字段；新增 `stubs/engineTelemetry.ts`（`wireEngineTelemetry` 返回 `null`、`countSessions` 本地返回 `0` 不做 IO、类型面一致）并以 `optional: true` 规则替换（该文件仅存在于 `1b73a93` 及更新树，`f36086c`/`1.8.0`/`23f733c` 自动跳过）。至此 `aliases.json` 共 8 条非 optional + 12 条 optional（合计 20 条），主 pin 激活 12 条、`1.8.0` 激活 15 条、`23f733c` 激活 15 条、`1b73a93` 激活 16 条。
- **`release upload` 支持包版本号升级时清理旧主包资产**：当 `package.json` 版本号提升导致主安装包文件名（`kimi-code-win7-<version>+upstream-...`）变化时，旧版本号主包不会被同名 `stale` 匹配覆盖删除，会在同一 Release 残留两个主包。新增 `findSupersededMainInstallerAssets`：在新主包上传并核对 `size/digest/state` 确认成功后（或主包已确认 `same` 无需重传时）删除其它版本号的主安装包资产，新包未确认前绝不动旧包，保证每个轨道 Release 始终只有 1 个主安装包。
- **版本号**：`package.json` 从 `0.2.1` 升至 `0.2.2`。

## [0.2.1] - 2026-12-23

上游 pin 仍为 `kimi-code-desktop@1.8.0-canary.20261222081704-f36086c`（Electron `45.1.0`、内置 bash `5.3.20` 不降版本）。

### 安装器职责与版本规则调整

- **完整单包捆绑保持不变**：PowerShell 7.2.24 LTS 与 Win7 适配 Git 安装包都继续内嵌进同一个主安装包、首次默认勾选（升级沿用上次勾选，可独立取消或用 `/KIMI_NO_*` / `/KIMI_WITH_*` 控制），离线零前置安装。
- **Git 版本决策收归 Git 安装器自身**：主安装器 `powershell72.nsh` 的 `KimiInstallGit` 不再自行跑 `git --version` 做版本比较、也不再自行决定跳过与否；只要 Git 选项勾选就把内嵌的 `Git-<ver>-Win7-x64.exe` 跑起来，由 **Git 安装包自己的 NSIS 逻辑**（`modules/git-for-windows-win7/nsis/installer.nsi`）统一决定安装、升级、跳过或重装。这样用户单独运行 Git 安装包和通过主包捆绑安装走的是同一份版本逻辑。同时移除了主包侧原先 `KimiInstallGit` 里的版本比较与 `InstallLocation`/`/D=` 重复实现（目录解析统一由 Git 安装器原生 `InstallDirRegKey` 双视图镜像 + `/D=` 处理）。
- **维持「相等跳过」为默认规则**：PowerShell 与 Git 默认均为——未安装则安装、已装版本低于内嵌版本则升级、**已装版本等于内嵌版本则默认跳过不重装**、已装版本高于内嵌版本则保留不降级。Git 相等跳过时连进程都不动、PATH 与文件全不碰（`LastInstallAction=skipped-same`）。
- **提供可选的强制重装/修复参数**：用户需要修复或重装同版本时，可显式传 `/KIMI_REINSTALL_PS72`、`/KIMI_REINSTALL_GIT` 或一键 `/KIMI_REINSTALL_BUNDLES`（这些参数也会把对应组件勾选置为启用，`/KIMI_NO_*` 优先级最高）。PowerShell 触发 MSI `REINSTALL=ALL REINSTALLMODE=vamus` 修复重装（覆盖同版本损坏/缺失文件）；Git 向内部传递 `/KIMI_REINSTALL` 让 Git 安装器自己执行干净重装（停本目录进程、清旧目录、释放新文件、去重写 PATH）。高于内嵌版本时即使传重装参数也不降级覆盖高版本（保留高版本）。
- **处理动作落注册表可审计**：Git 安装器把本次决策写入 `HKLM\Software\GitForWindowsWin7` 的 `LastInstallAction`（`installed` / `replaced-inno` / `upgraded` / `skipped-same` / `kept-newer` / `reinstalled`）；PowerShell 分支在应用 `${INSTALL_REGISTRY_KEY}` 下写 `KimiLastPs72Action`（含 `skipped-by-user`）与 `KimiLastPs72MsiExit`，主包委托 Git 时写 `KimiLastGitInstallerExit`。
- **版本号与文档**：项目版本 `package.json` 升至 `0.2.1`（`v0.2.1` 独立 Release，不覆盖已发布的 `v0.2.0`），README、`docs/win7-compat.md`、模块 README 与新增 ADR-0013 同步新规则。


## [0.2.0] - 2026-12-23

上游 pin 保持最新：`kimi-code-desktop@1.8.0-canary.20261222081704-f36086c`（Electron 45.1.0 / Chromium 156，不降版本）。
本节记录**已实现并在本机验证**的扩展；标注「待 Win7 真机复核」的项在用户给测试机开机后补真机证据再发布线上资产。

### 新增
- **主安装包可覆盖升级与升级体验完善**：新版安装包直接覆盖运行即可升级（无需先手动卸载）；早期按用户安装（per-user `HKCU`）的旧版会被自动卸载并迁移到按机器安装（`HKLM`）且不留双卸载项；用户配置、会话（`~/.kimi-code-community`）与界面设置（`%APPDATA%\KimiCodeCommunity`）完整保留，程序目录先清后装无残留。修复了升级时软件仍在运行会导致的假成功（详见下方「修复」）。安装器现在把两个捆绑组件的勾选结果持久化到注册表，升级默认沿用上次勾选，并新增 `/KIMI_WITH_PS72` / `/KIMI_WITH_GIT` 强制启用参数（`/KIMI_NO_*` 优先）。

- **版本号如实反映上游 pin**：补丁 `20-build/0011` 给 `extraMetadata.version` 写入上游 pin 的基础语义版本（如 `1.8.0`），并通过 `KIMI_UPSTREAM_DISPLAY_VERSION` 让 NSIS `customInstall` 把精确上游 tag 版本（如 `1.8.0-canary.20261222081704-f36086c`）写入卸载项 `DisplayVersion`。此前上游 `package.json` 静态 `1.7.2` 会导致每次发版「程序和功能」都显示 `1.7.2`。不把 `-canary.` 放进 `app.getVersion()` 是为避开上游 `isCanaryVersion()` 的改名、AUMID `.canary` 后缀不一致和 PR Preview 未适配包下载。
- **发版工具支持新版本号自动建 Release**：`tools/release/upload.mjs` 在目标 tag 的 GitHub Release 不存在（HTTP 404）时自动用 `POST /releases` 创建正式 Release（`prerelease: false`、`tag_name: v<package.json version>`），并复用纯函数 `releaseTitle(version, upstreamTagVersion)` 维持 `vX.Y.Z (Kimi Code Desktop <upstreamTagVersion>)` 标题（已存在但标题不一致时 `PATCH` 修正）。因此发布 `0.2.0` 或后续任意新版本号只需 bump `package.json` 并触发 `[build-app]`，`ci.yml` 与 `git-upstream-sync.yml` 无需改工作流即可把资产与正文发到对应新 tag。


- **离线 UCRT 本地旁加载（系统有才不用）**：`vendor/manifest.json` 新增微软官方 `Windows6.1-KB2999226-x64.msu`（sha256 `43234d29…` pin），`tools/vendor/ucrt.mjs` 仅用 `expand.exe` 提取 16 个 x64 UCRT DLL（`ucrtbase.dll` + 15 个 `api-ms-win-crt-*.dll`）到 `vendor/ucrt-x64/`。安装器只在系统 `ucrtbase.dll` 缺失时给 PowerShell MSI 传 `UNIVERSAL_C_RUNTIME_INSTALLED=1` 并把 UCRT DLL 释放到 `pwsh.exe` 所在目录旁加载；系统已有 UCRT 时完全不启用该机制，永不写 `System32`。
- **Git for Windows Win7 独立适配模块与捆绑安装包**：新增 `modules/git-for-windows-win7/`（pin `v2.56.1.windows.2` / `2.56.1.2`）与 `tools/git/{adapt,package,bump-pin}.mjs`。产出独立安装包 `dist/git/Git-<version>-Win7-x64.exe`，合并进主安装包作为**默认勾选**选项（安装到 `C:\Program Files\Git`、去重追加系统 PATH），并作为独立资产随 Release 发布。模块内完成 subsystem 6.1、导入重定向到自有 `win7fixups.dll`（含 `kit-extra.c` 的 6 个补充导出）、19 个 api-set 前转 DLL 和 UCRT 本地旁加载，门禁 0 unhandled / 6 条入口链 0 unresolved；`etc/gitconfig` 关闭 GUI helper-selector。
- **捆绑组件按版本升级**：PowerShell 7.2.24 与 Git 都读取已装版本与嵌入版本做数值比较——低则升级、高或等则保留不降级、未装则安装。卸载社区主程序**不卸载** PowerShell 或 Git。支持静默开关 `/KIMI_NO_PS72`、`/KIMI_NO_GIT`（强制跳过）与 `/KIMI_WITH_PS72`、`/KIMI_WITH_GIT`（强制启用，`NO` 优先），升级时默认沿用上次勾选。

- **Git 上游同步 CI（`.github/workflows/git-upstream-sync.yml`）**：上游 Git 出新 release 且上次运行成功或本仓库有新提交时，在 `windows-latest` 上跑完整 `build dist` 全部门禁，通过后发布 Kimi 安装包、独立 Git 安装包并更新 release 正文、推进 `main` pin 提交；上次失败且本仓库无新提交时跳过。`ci.yml` 发布步骤也加上非 PR 限制、上传独立 Git 安装包并同步 release 正文，单测对 Git tag 断言改为格式与一致性断言以支持自动 bump。
- **商业面 3 项新机制（L1 别名 + 1 个小补丁）**：
  - `feedback-survey`：L1 替换 `packages/account/src/managed-feedback.ts`（14/14 导出）与 `managed-feedback-upload.ts`（14/14 导出）——所有提交/更新/预签名/完成上传函数返回上游 `{ kind: 'error' }` 分支形状且**从不调用 `fetch()`**（同时覆盖 `kap-server` 与 `agent-core-v2` 两条路径）；L1 替换 `GlobalFeedbackDialog.vue` 不渲染弹窗。
  - `remote-control`：L1 替换叶子模块 `packages/remote-control/src/manager.ts`（manager 恒报 `{ enabled:false, state:'off' }`，从不创建 actor 或网络连接）与 `device-client.ts`（`listDevices` 本地返回空列表、变更操作抛错由路由捕获，零云 relay 请求），外加 L1 替换 `settingsTabs.ts` 隐藏远程控制设置页入口（保留 `SettingsTab` 类型联合兼容调用方）。
  - `business-membership`：L1 替换 `BusinessMembershipRevokedDialog.vue` 不渲染弹窗；补丁 `00-edition/0005` 在 `account.businessMembership=false` 时让 `handleBusinessMembershipRevoked` 不执行上游自带的 `api.logout`/`resetAuth`（防止只隐藏弹窗却把用户静默登出），`onMainNotice` 落入普通警告提示而非提前 return。
  - **账号登录有意保留**：`edition.json` `account.oauth` 改为 `true`，`edition-surface.json` 中 `account-oauth` 改为 `unchanged`（`decision: watch`）；`managed-catalog` 与 `marketplace` 同为保留。当前 12 个信号为 **9 `implemented` + 3 `unchanged` + 0 `declared`**，12 条 alias 均由 `check-stubs` 与 `check-bundle` 约束。
- **发布物级断言（`config/package-assertions.json`）**：新增 `mustContain`（asar 主包/内嵌 server 代码包含反馈与设备 stub 的禁用标记字符串）和 `noStringsIn`（renderer 资源中不再出现 `membership-revoked-dialog` 与 `global-feedback-dialog` 独有类名）。
- **本机打包验证结果**：最终 `build package` 全门禁一次 exit=0（`package-check` 670/670×2、`install-check` 通过、`depends` 254 二进制 0 failing、两条 `graph` 0 unresolved、`runcheck` 5/5、`check-bundle` **12/12 条 alias 全触发**），主安装包 332,273,967 字节（sha256 `bb542e55242786166a04e0d9d918b168b91c0f02aca1acb9752ef5f4a981f15c`，本机产物记录非线上断言）、独立 Git 安装包 78,348,167 字节（sha256 `ea87cb7e0e15f3ef609cbbcd69b91b6c9acdcdf17059009a74bb8a9ecb3de697`）；kit smoke 仿真与实装形态双 exit=0，`make check` 7/7，`npm test` **43/43**。构建机 `install-check` 隔离实测本机未创建 PowerShell 7 目录、本机 Git 与系统 PATH 零变化。完整记录见 `reports/manual/local-bundle-build-verification-2026-12-23.json`。
- **测试**：新增 Git tag 四元组比较与门禁两条规则、`bump-pin` 资产/sha256 解析、Git 安装包 PATH 纯函数、商业面状态与版本比较升级等单测；NSIS 版本比较（9 组）与真实 `nsExec` 探测均经 makensis `-WX` 编译运行实测通过。

### 修复（模块内）
- **修复升级时软件运行中导致 Win7 假成功（上游 NSIS 缺陷）**：electron-builder `allowOnlyOneInstallerInstance.nsh` 在 `perMachine=true` 且 `Get-CimInstance` 不可用（Win7 PS 2.0）的回退分支里，`taskkill` 命令漏传 `$0` 中的 `/F`，而实测 Win7 不带 `/F` 的 `taskkill` 杀不掉 `KimiCodeCommunity.exe`；重试失败后 `Quit` 默认退出码为 `0`，造成 `/S` 返回成功但旧进程仍在、文件完全未替换。现通过上游预留的 `customCheckAppRunning` 钩子（同时覆盖安装器与卸载器 `un.checkAppRunning`）改用原生 `tasklist`/`findstr`/`taskkill /F` 按精确映像名 `KimiCodeCommunity.exe` 关闭（绝不动 `Kimi Code.exe`），关不掉或用户取消时 `SetErrorLevel 2` 后以非零码退出。过程中还发现 **Win7 的 Windows PowerShell 2.0 在 `nsExec` 管道句柄下根本无法启动**（报「对路径的访问被拒绝」exit 1，PowerShell 7 无此问题），因此进程检测/关闭完全不依赖 `powershell.exe`。已在 Win7 用同名诱饵验证：目标进程被杀、官方 `Kimi Code.exe` 进程原样存活、退出码真实为 0。

- **修复 Git 独立安装包自定义目录与残留文件问题**：原 `InstallDirRegKey` 在 `.onInit` 的 `SetRegView 64` 之前被 32 位 NSIS 以 32 位注册表视图读取（读不到 64 位键），导致自定义目录安装后升级又装回 `C:\Program Files\Git`、卸载器 `$INSTDIR` 错位；且原先直接覆盖不清理已删旧文件、不停运行中的 Git 进程。现把 `InstallLocation` 同步写入/删除 32 位与 64 位两个 `HKLM` 视图让 NSIS 原生 `InstallDirRegKey` 在启动阶段即命中（`/D=` 原生优先级已由 NSIS 探针验证）；升级前用 `ExecWait` 调 PS 2.0 `Get-WmiObject` 仅停止 `ExecutablePath` 位于 `$INSTDIR` 下的进程（外部其它进程不受影响），并清理带护栏的旧 Git 目录后再 `File /r`；卸载同样先停该目录下进程再删目录与双视图键。主安装器 `KimiInstallGit` 同步改为从 `HKLM\Software\GitForWindowsWin7` 解析安装目录并传 `/D=$R5` 原地升级自定义目录。


- 修正 Git 独立安装包 `installer.nsi` 早期 PATH 段的注册表键丢反斜杠、`$INSTDIRcmd` 少路径分隔符、循环 `IntCmp` 漏检最后一项、以及 `WordFind` 覆写 `$R` 寄存器破坏累加器等问题：改为纯 `StrCpy`/`StrCmp` 的 `Function` 实现（已用 HKCU 隔离测试键跑 13 组真实编译运行断言全过），并对旧 Inno `Git_is1` 先静默卸载避免双卸载项；卸载 `RMDir` 加目录护栏；统一 `SetRegView 64`。

- **真机复核线上包抓到并修复 CI 工具链差异导致的 Git 前转 DLL 崩溃（重要）**：首次线上 `app` 构建的 `series`/`app` 与静态门禁虽全绿，但我们下载线上独立 Git 安装包到 Win7 非标准目录安装后实测发现 `git.exe` 以 `0xC0000005` 崩溃。根因：CI runner PATH 上的 `x86_64-w64-mingw32-gcc` 是 MSYS2 UCRT64 目标编译器，而工作机 w64devkit 是 msvcrt 目标；Git 模块前转 DLL 原先只加 `-shared -static`（未加 `-nostdlib`/`--entry=0`），把各编译器的 CRT 启动代码链进了前转 DLL——本地版导入 `msvcrt.dll`，CI 版导入 `api-ms-win-crt-heap/runtime/private...` 并与 kit/api-set 产生导入前转交叉，导致 Win7 加载执行 CRT 初始化即访问违例。修复：所有 19 个 Git 前转 DLL 改为 `-shared -static -nostdlib -Wl,--entry=0`（零入口代码、零 CRT 启动），并在编译后清零空导入目录的 `DataDirectory[1]`；kit 同步加时间戳与固定 ImageBase 参数。同时新增**二进制策略硬门禁**（`checkBinaryPolicy`，有单测）：前转 DLL 必须零导入、入口 0、导入目录 RVA=0、全部为前转导出；kit 只能导入具体系统 DLL（禁止 `api-ms-*` 与 CRT，杜绝前转环）——在 `adaptGit` 内强制执行，任何编译器拉进 CRT 都会让构建直接失败。另修正铺设子目录列表里的 `','` 为根目录 `'.'`（此前误生成了名为逗号的目录）。修复后本地 Git 包与全新编译在 Win7 自定义隔离目录实测 `git.exe`/`ucrt64`/`bash` 全部 exit 0 且卸载干净。

### 线上资产下载复核通过（2026-12-23，CI run `51216061790`）

- `series` 与 `app` 全绿发布后，下载线上主安装包（334834128 字节）与独立 Git 安装包（78314469 字节）核对 GitHub API `digest` 完全一致；在 Win7 `6.1.7601` 真机先卸 Git 强制走线上捆绑 Git 安装默认安装全过、线上独立 Git 自定义目录安装/运行/卸载全过、线上包以 `192.168.0.112` 模型完成真实 Bash 写文件两轮对话（第二轮回复精确为 `KIMI_WIN7_BASH_FILE_OK`）；官方日志与系统 `System32` 未改动，release 正文与线上事实一致。证据见 `reports/manual/win7-online-release-verification-2026-12-23.md` 及同目录 `win7-online-*` JSON。

### Win7 SP1 x64 真机实测结果（2026-12-23 在 `6.1.7601` 真机全部通过）

- **默认全新安装**：先卸载旧 PS 7 后默认 `/S` 安装，PowerShell `7.2.24` 全新就位且系统 `powershell.exe` 仍为 `2.0`；原本装的官方 Inno Git `2.46.2.windows.1` 被自动升级替换为 `git version 2.56.1.windows.2`（原 Inno `Git_is1` 卸载项已清除、无双卸载项），Git Bash 正常执行 `git` 命令；GUI 日志实测 `Windows Bash selected ... path="C:\Program Files\Git\bin\bash.exe"`——Kimi 的 Bash 工具在 Win7 上优先选用了捆绑的最新 Git Bash。
- **版本比较升级/跳过与卸载隔离**：假版本法实测 `2.50.1.1` 升级为 `2.56.1.windows.2`，`9.9.9.9` 保持不变（且 `pwsh.exe` mtime 不变未重装）。Git 自带卸载器清空自身目录、键和 PATH 段，独立 Git 安装包全新安装实测可用。卸载社区主程序后 PS 仍为 `7.2.24`、Git 仍为 `2.56.1.windows.2`；`System32\ucrtbase.dll` sha256 与官方日志字节数（`732,806`）前后不变。
- **UCRT**：系统已有 UCRT 真机默认安装下 PS 目录未释放任何捆绑 UCRT 文件（0/16 匹配）；同宏跳过与强制释放在 Win7 实测 16/16 文件 sha256 匹配（物理无 UCRT 整机未拆机测，如实记录）。
- **真实模型对话 + Bash 工具**：在社区独立 `~/.kimi-code-community/config.toml` 配置 `http://192.168.0.112:8080/v1`（`qwen3.8-flash-next-iq3_s`），GUI 到 `ui-ready at=+1998ms`，通过内嵌 kap-server 跑两轮对话：Bash 执行 `echo KIMI_WIN7_BASH_FILE_OK > bash-proof.txt && cat bash-proof.txt`，工具返回精确为 `"KIMI_WIN7_BASH_FILE_OK\n"`、磁盘文件真实创建且内容一致，模型第 1 轮准确确认成功、第 2 轮回复精确为 `KIMI_WIN7_BASH_FILE_OK`。证据 JSON 与 wire 片段在 `reports/manual/`（详见 `win7-verdict.md` 当前结论）。
## [0.1.0] - 2026-12-21

上游 / Upstream: `kimi-code-desktop@1.8.0-canary.20261221034113-9d2c7ea`
（commit `9d2c7eaff94cf2a22d519b87e862a2412cb59c0e`，即 Kimi Code Desktop **1.8.0-canary.20261221034113**）。
产物: `kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe`（NSIS，x64，
安装后不需要任何系统级前置条件）。

### 安装包形态与 PowerShell 7.2 LTS 选项更新（2026-12-23）

- **默认申请管理员权限按机器安装**（补丁 `20-build/0009`）：`nsis.perMachine=true`，安装器 manifest 请求 UAC 管理员权限（`RequestExecutionLevel admin`），默认安装到 `C:\Program Files\KimiCodeCommunity`（与官方 `C:\Program Files\Kimi Code` 不同目录），向导允许更改安装路径。（后续版本已支持直接覆盖升级并自动卸载迁移按用户安装的旧版，见 [Unreleased]。）
- **新增安装选项「同时安装 PowerShell 7.2.24 LTS」，默认勾选、可取消**：PowerShell 7.2 LTS 的最后版本为 `7.2.24`，其官方原版 `PowerShell-7.2.24-win-x64.msi`（`105,902,080` 字节，sha256 `9433f116d15d366d5900db68d76410683a3fce1492aeeb003f2ab9e6af89a7f9`，与官方 `hashes.sha256` 核对一致）经 `vendor/manifest.json` pin 并在构建配方中下载校验，离线内嵌进 NSIS 安装器（安装包因此增大约 104 MB 至 `253,368,228` 字节，约 241.6 MiB）。用户取消勾选则不安装；机器上已存在任意版本 `pwsh.exe` 时自动跳过、不降级覆盖。
- **不动系统自带 PowerShell 2.0**：不安装 WMF 4.0/5.1、不修改 `C:\Windows\System32`。原版 PowerShell 7 MSI 的 `LaunchCondition` 要求 `PWRSHPLUGIN_VERSION`（仅为 WinRM 远程处理插件前提，而 `EnablePSRemoting` 默认不开）；安装器通过给原版 MSI 传 `PWRSHPLUGIN_VERSION=4.0.0.0` 绕过该属性检查（不修改 MSI 文件本身），并以 `/qn /norestart USE_MU=0 ENABLE_MU=0` 静默安装到 `C:\Program Files\PowerShell\7`。真机验证：安装后 `pwsh.exe` 版本为 `7.2.24`，系统 `powershell.exe` 仍为 `2.0`。
- **卸载社区版绝不卸载 PowerShell**：PowerShell 7 由 Windows「程序和功能」里的独立 MSI 卸载项管理。真机实测卸载社区版后社区主程序约 2 秒内删除，PowerShell `7.2.24` 完整保留。
- **真机抓出并修复上游卸载卡 185 秒缺陷（补丁 `10-win7/0003`）**：上游卸载器 `ExecWait` 调 `--restore-lid-sleep-on-uninstall` 恢复电源设置，而 `windows-lid-state.ts` 的互斥锁脚本使用 PowerShell 5.0 的 `[Threading.Mutex]::new()` 与 .NET 4 才公开的 `Mutex.Dispose()`，在 Win7 PowerShell 2.0 上失败，每次卸载卡在锁等待直到 **185 秒**超时才报错继续。改为通用的 `New-Object System.Threading.Mutex` 和 `.Close()`（真机 PS 2.0 实测秒回 `ready`、exit 0），并把电源状态文件目录从写死的 `%LOCALAPPDATA%\Kimi Code` 改为 `app.getName()`（官方 `app.getName()` 为 `Kimi Code` 不变，社区自动隔离到 `KimiCodeCommunity`，互斥锁名也随之分开）。修复后实测卸载约 **2 秒**完成。
- **如实边界**：实测发现这台仅 WMF 2.0 的 Win7 上 `pwsh.exe`（7.2.24）虽可正常运行现代语法与 `ConvertTo-Json`，但 `Get-CimInstance` 仍抛 `CimException`（`FAILED`），且 `Get-WmiObject` 在 PowerShell 7 中已移除。因此交互式 GUI 终端默认使用 `pwsh.exe`（上游 `resolveDefaultShell` 首选 `C:\Program Files\PowerShell\7\pwsh.exe`），而主进程后台终端进程状态查询（`10-win7/0002`）继续保留系统 `powershell.exe` 的 `Get-WmiObject` 兼容回退——保留该回退是必要且有实测依据的，不是多余代码。
- **构建与测试隔离**：新增自定义参数 `/KIMI_NO_PS72`（不在 GUI 显示，供 `package install-check` 使用），使构建机/CI 在跑静默安装测试时不往本机 `Program Files` 写入一份真实的 PowerShell 7（实测构建机 `C:\Program Files\PowerShell\7` 保持未创建）；安装/卸载测试在非管理员进程下自动通过 `Start-Process -Verb RunAs` 提权。
- **工具补强**：`tools/vendor/fetch.mjs` 下载器改为支持显式代理（`https_proxy` 等环境变量存在时 `curl --proxy`）+ Node `fetch` 重试，流式写入 `.part` 后原子改名，避免代理环境下直连 CDN 被重置或半截缓存文件。
- **验证结果**：干净 `build dist` 一次 exit=0（`package-check` 668/668×2、`win7 depends` 254 二进制 0 failing、两条 `win7 graph` 0 unresolved、`runcheck` 5/5、`check-bundle` 5/5），`make check` 7/7，`node --test` 30/30。本地包（sha256 `8c3d07d68b15ed220c0c9a8dd17bc49ac994aea033002967e82145b2f5ba8102`）在 Win7 真机完成「无 PowerShell 7 全新环境默认安装 → shell/kit/terminal → GUI `ui-ready` → 卸载（保留 PS7）→ 已有 PS7 默认重装」全链路实测，详见 `reports/manual/win7-installer-ps72-permachine-verification.md`。
- **收尾补强与线上包复核**：新增 3 组契约单测把安装器默认勾选/不卸载 PowerShell/PS 2.0 互斥锁语法/vendor sha256 pin/`install-check` 参数顺序钉住（`node --test` 33/33）；`package install-check` 增加可选 `--with-ps72` 参数供维护者显式测试含 PowerShell 的真实默认安装；补测包内 bash 在上游 `checkSystemBash` 探针脚本下 exit 0 通过；CI run `51109220877` `series`+`app` 全绿并发布线上安装包，线上包本身下载核对 `digest` 后真机复核全过且 release 正文与之一致。

### 上游跟进与兼容补强（2026-12-22 晚：pin 移至最新 release `kimi-code-desktop@1.8.0-canary.20261222081704-f36086c`）

- **跟随上游最新版本**：定时 `upstream-sync` 检测到上游新桌面 tag `kimi-code-desktop@1.8.0-canary.20261222081704-f36086c`（commit `f36086cd81b196f75c5afcbee90434342a6716a4`，桌面 package version `1.7.2`，Electron 保持 `45.1.0`）。`make bump REF=… APPLY=1` 通过，13 条原补丁顺序 `git am --3way` 全部干净落地并重 roll（`patch-drift` 0 冲突）。
- **修 `tools/upstream/bump.mjs` 门禁误判**：原实现用 `patch verify` 的「每条补丁单独打在 base 上」分类的 `conflicts` 阻断 pin 移动，使叠加修改同一构建配置文件的 `20-build` 补丁系列被误判冲突（上游同步工作流 run `51049779204` 因此报错）。现改为在临时 worktree 中按 `work prepare` 的真实顺序跑 `git am --3way`（`checkSeriesInOrder`），顺序全过才允许移动 pin 并重 roll，与 `upstream-sync.yml` 的 `series applies cleanly` 判定保持兼容。
- **新出现的云端运营公告弹窗按 L1 别名关闭（第 5 条 alias）**：上游新增 `apps/desktop/src/renderer/composables/useDesktopAnnouncement.ts`（云端拉取公告配置与媒体、外链按钮、埋点，经 `useStartupPopup` 在启动时弹窗）。新增 `overlay/companion/build/stubs/useDesktopAnnouncement.ts`（导出面经 `check-stubs` 校验，返回 `current=null`、`evaluate()=false`），`edition.json` 加 `marketing.announcements=false`，`edition-surface.json` 新增信号 `desktop-announcement`（implemented/alias，共 12 个信号），`edition check-bundle` 强制断言该替换规则在真实构建中触发（`edition-applied.json` 已记录 App.vue 请求被替换为 stub）。
- **Windows 7 PowerShell 2.0 进程枚举回退（第 14 条补丁 `10-win7/0002`）**：上游 `readTerminalProcesses("win32")` 使用 PowerShell 3.0 才有的 `Get-CimInstance` 和 `ConvertTo-Json`。本补丁保留 Win8+ 原命令不变，失败回退到 `Get-WmiObject` + `JavaScriptSerializer` + `[Console]::Out.Write`（避开 PS 2.0 `Write-Output` 折行插 `\r\n` 的坑，已在 Win7 真机验证 91 进程 JSON 完整合法）。
- 本地门禁（pin `f36086c`、14 条补丁、12 个商业面信号、5 条 alias）：`make check` 7/7，`make stub-check` 5 rules，`node --test` 30/30。本地完整 `build dist` 一次 exit=0（`package-check` 668/668×2、`depends` 254 二进制 0 failing、两条 `graph` 0 unresolved、`runcheck` 5/5、`check-bundle` 5/5）；安装包 sha256 `b5194c06df1d5c7420b4f6654ec38565fdb178cd9521993b162fd96427cfba23` 在裸 Win7 零手工替换实测 shell/kit/terminal 全过、GUI 默认启动到 `ui-ready` 且主窗口 `Kimi Code` 可见最大化（见 `reports/manual/win7-f36086c-verification.md`）。

### 修正（2026-12-22 19:4x，同一 0.1.0：Windows 7 真机端到端跑通）

- **结论**：上游不降版本（`electron=45.1.0`、`chrome=156.0.8078.49`、msys2-runtime `3.6.11`、bash `5.3.20(2)`）的干净安装包在裸 Windows 7 SP1 x64（`6.1.7601`，无 VxKex、无注入、安装后零手工替换文件）上完成：静默安装 → 内置 shell/辅助工具/文件往返 → node-pty(winpty) 终端与原生 addon → 默认参数 GUI 启动到 **`ui-ready at=+3077ms`**、主窗口 `Kimi Code` `IsWindowVisible=1` 最大化可见、内嵌 server 监听并连接成功，与同时运行的官方 desktop 完全分离。本次工作站实测安装包 `148,620,784` 字节，sha256 `1fb055be3da914fd1b1817f5d5987de52c89794d8dce63b4e5ce4b6efc059240`（已装主程序 sha256 `304e2869cee65ef3fefe36becefd534f6416f29f4ff84d5bae6edabc3c76c52a` 与 `win-unpacked` 一致；线上资产由 CI `app` job 发布或更新，以其 `digest` 为准）。
- **构建期与打包门禁**：`package-check` 扩到 668 项全过（含 `win7-bootstrap.cjs` 在 asar 第一个被 `require`、edition/win7 裸全局内联断言、User-Agent 补丁点、`GetHostNameW` 查找路由、主 exe 从 kit 导入 `NtQueryInformationProcess` 且 kit 非前转实现）；`win7 imports` 0 未覆盖/0 UCRT；`win7 depends` 254 个二进制 0 failing；两条 `win7 graph` 链 0 unresolved；`win7 runcheck` 5/5；`check-bundle` 4/4。`make check` 7/7、`node --test` 29/29。
- **edition / Win7 开关从未生效的根因（ADR-0009）**：`companion/edition` 与 `companion/win7` 写的是 `globalThis.__KIMI_EDITION__` 属性访问，而 tsdown/rolldown/vite 的 `define` 只替换**裸标识符**，导致 `identity()` 回落到上游 `kimi-code-desktop`/`Kimi Code`/`.kimi-code`、`feature()` 全空、`autoUpdateEnabled()` 误开、`injectedPlan()` 为 null 走 `passthrough`。修为读裸标识符（`typeof` 守卫）、`detectHost` 的 `maxWindowsVersion` 改闭区间包含语义，并由 `editionPlugin({ bootstrap })` 生成 `out/win7-bootstrap.cjs` 经 tsdown `banner` 在主 bundle 第一行 `require`（在模块加载期应用 productName/AppUserModelID/userData 路径/命令行开关，不依赖 import 提升后的执行顺序）。
- **`GetHostNameW` 动态查找与工具表一致性**：Chromium/Node `uv_os_gethostname` 通过 `GetProcAddress` 在 `ws2_32.dll` 查 `GetHostNameW`（Win8+ 导出，Win7 `ws2_32` 没有）。新增 `tools/win7/lookup.mjs` 只改匹配查找站点的 `lea disp32` 指向节尾新增的 UTF-16 `win7fixups.dll` 串（原 `ws2_32.dll` 串不动，幂等、`--verify`），kit 实现 `gethostname` + `MultiByteToWideChar`。`tools/win7/imports.mjs` 同步认识 `semanticRedirects` 中落在 kit 的名字，修复整条描述符搬到 kit 后检查器误报未声明导入。
- **五个「Win7 有同名导出但语义/参数不被支持」的缺口（ADR-0010，不伪装 OS 版本号、不写 `functions` 假缺失行）**：
  - `GetProcessMitigationPolicy`：Win7 回退清零缓冲并返回 TRUE（避免 Chromium mitigation `CHECK`）；`SetProcessMitigationPolicy`：Win7 回退返回 TRUE（与 VxKex x64 Win7 行为一致），均先 `KIM_REAL` 委托真导出。
  - `DuplicateHandle`（Win7 已有导出，走 `cImplemented` 覆盖 kit 前转）：拦截「本进程只读段句柄请求写访问」返回 `FALSE` + `ERROR_ACCESS_DENIED`（跨系统对照证实 Win7 原生会漏出可写句柄，而 Chromium 依赖 Win8+ 拒绝语义）。
  - `user_agent_utils.cc` pre-WIN10 `NOTREACHED`：新增 `tools/win7/useragent.mjs` 原位 25 字节补丁，Win7 等 pre-WIN10 如实报 UA platform `0.0.0`（不全局伪装 Win10）。
  - `UpdateProcThreadAttribute`：借鉴 VxKex `Ext_UpdateProcThreadAttribute` 语义——先调真函数，`ERROR_NOT_SUPPORTED(50)` 时 `MITIGATION_POLICY` 按 `DEP|ATL|SEHOP` 掩码 + `sizeof(DWORD)` 重试一次，仍不支持则跳过并置 `ERROR_SUCCESS` 返回 `TRUE`（其它错误如实失败），解决沙盒 `StartSandboxedProcess` `SBOX_ERROR_PROC_THREAD_ATTRIBUTES(17)`。
  - `NtQueryInformationProcess(ProcessHandleTable=58)`：Win7 返回 `STATUS_INVALID_INFO_CLASS` 导致沙盒 `HandleCloserAgent` 以 `SBOX_FATAL_CLOSEHANDLES(7010)` 杀 renderer。新增 `config/win7-missing.json` 顶层 `semanticRedirects` + `shimPlan()` 并入，由 `shimimports` 把主 exe 的 `ntdll.dll` 描述符（8 个按名导入、0 序数）整条改指 `win7fixups.dll`（其余 7 项由 `.def` 前转回 `ntdll`，`package-check` 的 `mustImportFromKit` 把关）。kit C 实现该类用 Win7 原生 `NtQuerySystemInformation(16)` 枚举本进程句柄输出 `uint32_t` 数组，其它类与 Win8+ 直调真 `ntdll`。这替代了早期失败并已删除的 `importname.mjs`（只改名字不改模块归属导致 Win7 `0xC0000139`），也比 VxKex 加载 `verifier.dll` 跳过清理更干净——清理逻辑真实执行。真机 `kit-smoke` 与 GUI 3 个 renderer 全部通过验证。
- **验证证据文件**：`reports/manual/win7-hostprobe-2026-12-22T11-33-06Z.md`（A 组 5 步全过）、`reports/manual/win7-gui-clean-2026-12-22T11-36Z.md`（GUI 进程/窗口/日志全文/官方分离核对）、`reports/manual/win7-verdict.md`（顶部当前结论）。


### 修正（2026-12-22 09:5x，同一 0.1.0 的第三次重新构建）

- CI 第三条全绿（run `50914129765`）：第一次由配方自己跑完 `package install-check`，series 步骤顺序修正后仍绿。
  跨机器清单对照的结论：修掉「替身扫描」之后**两边都不再有那 4 个凭宿主生成的文件**；剩下的差异全部对应构建环境本身
  （runner 有 C++ 工具链 ⇒ node-pty 源码编译，连 MSVC 中间产物一起进包；本机走 prebuild）。
  也就是说「按事实生成」这条现在成立：包里没有东西来自非事实输入；跨机器差异不是流水线随机性。

- **包里不再有「由宿主决定」的文件**。打包前的 `kit build` 在没有可扫描的构建树时会退化成**扫描本机的 node.exe**（替身），
  并把替身的导入喂给生成器与检查器。后果实测出来是两条：本地包多出 `api-ms-win-core-synch-l1-2-0.dll` 与
  `bcryptprimitives.dll`（应用根 + shell 的 bin 目录各一份）**而包里没有任何镜像引用它们**；同一条退化还会因宿主 Node 的
  `EventSetInformation` 把配方判红。修法：`scanDirs` 把**事实**（会被打包的镜像）与**建议**（宿主替身）分开，只有事实决定生成、
  只有事实能让构建红（`tools/kit/build.mjs`）。
- 验证：一次完整 `build dist` exit=0，全部门禁在同一次运行里保持绿（`package check` 含对**装出来的树**、真分析器的
  `win7 depends`、两条 `win7 graph` 链 **0 unresolved**、`win7-runcheck: 5/5`、`check-bundle: 4/4`）；
  包清单从 **7256 → 7252** 个文件，少掉的正是那 4 个凭替身出现的文件（`package manifest compare` 可直接证明）。
  这同时消除了「两台机器构建不同」的一条真实成因：包内容现在只由被打包镜像的导入表决定。
- 过程中我自己引入并被验证构建抓到的回归（`--scan` 分支返回旧形状 ⇒ afterPack 崩溃）也保留在历史里（`74d0f3d`）。


### 修正（2026-12-22 04:1x，同一 0.1.0 的第二次构建）

- **发出去的安装包可能没有界面**：上游的打包脚本叫 `dist:prebuilt-renderer`——它只把已经存在的 renderer
  装进 `resources/desktop-dist/`。我们的 `dist`/`package` 配方没有构建 renderer，于是在一棵刚 re-roll 的树上：
  打包成功、PE 门禁全绿、`win7 runcheck` 里主进程 alive 并写日志，而 `resources/app.asar` 里没有任何 HTML
  （实测：4463 个条目、0 个 html）。进程能启动 ≠ 应用有窗口。修复：配方在打包前加 `npm run build:renderer`；
  并新增读发布物本身的门禁 `make package-check`（`config/package-assertions.json` + `tools/package/check.mjs`，
  含自带的 asar 读取器 `tools/lib/asar.mjs`：索引 + 块偏移，逐条对 SHA256 抽查），断言 UI 文档与主进程入口在、
  两处 `win7fixups.dll` 在、`app-update.yml` 不在，并在打包好的字节里搜索被替换模块的指纹。
  当时挂到 v0.1.0 的是这次工作站构建：`148,628,423` 字节，
  `sha256 cee31089015c832814b6e6400466ca4c6a9b87fc92159a632646f817edfa07e8`（`release upload` 核对远端
  size/state/digest；同名不同字节时先上传 `*.swapping` 再改名，替换过程中下载链接不断）。
  **当前**资产不必靠这句话确认：`node tools/cli.mjs release upload` 会在一致时打印
  `already on v0.1.0 (<size>, state=uploaded)`，或直接 `gh api repos/<repo>/releases/tags/v0.1.0`
  读 asset 的 `size`/`digest`。CI 的 app job 现在会发布它自己那次通过全部门禁的构建，
  所以上面的哈希是**那一次**的记录。
- **CI 的 app job 为什么红**：`vendor fetch` 把解压交给宿主的 `Expand-Archive`，它在 runner 上抛内部错误却退出 0，
  于是这一步报告 `ok` 而什么都没解出来；下一道 `win7 depends` 只能报「找不到 YY.Depends.Analyzer」（它拒绝用自己的
  扫描顶替，这是对的）。现在 `.zip` 由本仓库自己的读取器解压（只解清单钉住的路径，支持目录前缀），任何钉住的路径
  取不出来就直接失败并列出归档里相近的条目；`vendor/manifest.json` 改钉 `objs/x64/`、`Config/x64/`
  （`tools/win7/symbols.mjs` 读的是整个目录），`make doctor` 改为问真正使用这些文件的工具「在哪找」。
- **配方能独立成立**：`work prepare` 重排整棵树会清掉 node_modules，`build app` 曾因此在上游脚本里报
  `ERR_MODULE_NOT_FOUND: 'tar'`。`tools/build/run.mjs` 支持 `{"uses": "<recipe>"}` 内联，
  `app`/`dist`/`package` 第一步即 `install`（pnpm 在未变时是秒级 no-op）；这条不变式有测试钉住。
- **CI 全绿**（run `50893325430`，headSha `d094117`）：`series` 与 `app` 都 success。这不是看步骤颜色——
  把那一步的 transcript 下载下来核对过：`build:renderer` → 打包 → `package check`（"the shipped artifact is what we
  say it is"）→ `win7 imports` → **`win7 depends`：260 binary(ies), 0 failing（用真分析器）** → **两条 `win7 graph`
  链 0 unresolved** → **`win7-runcheck: 4/4`** → **`check-bundle: 4 rule(s), 0 did not fire`**。
  前两次「CI 绿」的判断是错的，原因在我方：`exit "${PIPESTATUS[0]}"` 在 runner 默认的 PowerShell 里展开成空串，
  把配方在中途 exit 1 吞掉了；而配方会在那里退出，是因为 `vendor fetch` 排在打包之后、分析器不在磁盘上。
  修：`vendor fetch` 前置、该步骤明确 `shell: bash`、删掉与配方重复的独立 `win7 depends`。
- **安装态也被当成被测对象**：`package install-check` 静默运行发出去的安装包，对**装出来的目录树**跑同一套断言，
  然后对它跑 `win7 runcheck`（bash 中性目录、主进程 alive + `[launch]` 日志、winpty、包内 node-pty 真的 spawn 出 pty），
  最后卸载。构建主机实测全绿。产物查找统一到 `tools/lib/artifact.mjs`，于是「发布的」与「装了验证的」不可能是两个文件。
- 挂在 v0.1.0 上的资产现在是 **CI 那次构建的产物**（151,187,685 字节，
  `sha256 3a4400e00eaf16a52ab16aeaf36962e9ebfc469acc3db4f248c60c07d9ea24cc`）；它在自己那次构建上通过了上面所有门禁。
  要验证「发出去的这一份」在真机上的表现，应先把这个资产取回本机再安装，而不是拿工作站的替代品测。


- **遥测面按实测落点接线**（`config/edition-surface.json` 的 `telemetry`：declared → implemented）：
  除 desktop 主进程的 `diagnostics/telemetry.ts`，内嵌 server 还有第二条 cloud appender
  （`packages/kap-server/src/services/telemetry.ts`，`appName=kimi-code-cli`、`uiMode=web`）——只替换前者等于没关掉。
  两条 alias 都由 `edition check-bundle` 证明触发，并由 `package check` 在打包字节里证明指纹不存在。
  顺带核实：`telemetry.crash` 不需要机制，上游 crash reporter 本来就是 `uploadToServer:false`。

### 新增

- 真机暴露的两个「非 API」问题已解决：PE 头部的子系统下限（Electron 45 记录 10.0，Win7 直接拒绝加载，
  `tools/win7/subsystem.mjs` 降到 6.1）与主程序对 13 个 Win7 不存在的 kernel32 函数的静态导入
  （`tools/win7/shimimports.mjs` 把请求它们的 import descriptor **改归属**到 `win7fixups.dll` ——
   描述符的 Name 改指一个字符串，数组、地址、槽位置一字不动：代码通过 IAT 里的固定地址调用，
   搬动或拆分这些数组会改变调用点够到的函数（在内置 shell 运行时上实测：逐字节一致的导入目录换个地址，
   镜像就拒绝加载）。缺失的原语由 `compat/src/win7fixups.c` 实现，同一条描述符里的其余名字由 `make kit`
   **按包内实际导入生成转发导出**，每个转发目标都对照真实 6.1 导出表校验；按序号导入的描述符不能改归属，
   走 `win7 relink` 的原位改名（`ws2_32!GetAddrInfoExCancel`）。
- 许可证：**MITNC-1.0（MIT + NO CLAUDE）** —— MIT 式条款对所有人开放，Anthropic, PBC 及其关联方、
  人员、爬虫与训练/评测管线不获得任何权利；上游代码仍按其自身 MIT 许可，范围写清在
  `LICENSE`、`README`、`SECURITY.md`。
- 补丁工程骨架：`upstream.json` pin、`patches/series`（6 条补丁：`00-edition` ×3、`10-win7` ×1、`20-build` ×2）、`overlay/companion/**`、零依赖的 `tools/` CLI、`Makefile` 稳定动词。
- 去商业化机制：特性矩阵（`companion/edition/edition.json` → `__KIMI_EDITION__`）+
  构建期整模块替换（`companion/build/aliases.json` + `stubs/{upgrade,planUsage}.ts`），
  并对每条规则做导出面校验（`make stub-check`）与**生效证明**：插件在打包时写出
  `dist/edition-applied.json`，`make check-bundle` 要求每条 alias 都在其中出现。
- Windows 7 内置兼容层：`compat/src/win7fixups.c`（地址等待、精确时间、`PathCch*`、`CreateFile2`、
  DPI 近似、`ProcessPrng`，ConPTY 明确返回不支持）；由真实导入表扫描生成的 api-set 前转件，
  以及**整 DLL 缺失**时的前转（`bcryptprimitives.dll`）；导入表原地重写（`make win7-relink`，
  在 `afterPack` 内执行）处理「直接从 kernel32/user32 请求 Win7 没有的函数」这类前转件覆盖不了的情况。
- 社区版**不从商业发布渠道自动更新**（`00-edition/0004`）：实测到包里的 `resources/app-update.yml` 指向
  `https://code.kimi.com/kimi-code/desktop/`（channel latest），而主进程无条件启动 updater ⇒ 一次自动更新会把社区版换成
  官方版程序。判断走本版清单（`channels.autoUpdate=false`），没有注入清单的纯上游构建行为不变。
- 与官方 desktop 完全分开的产品身份（`00-edition/0003`，决策见 `docs/adr/0007-community-product-identity.md`）：
  产品名与可执行文件 `KimiCodeCommunity`、AppUserModelID `dev.kimi-code-win7.community`、
  `%APPDATA%\KimiCodeCommunity`、引擎主目录 `~/.kimi-code-community`（走上游自带的 `KIMI_CODE_HOME` 接缝）、
  `kimi-code-community://` 协议、独立卸载 GUID。不做隐式迁移：需要 provider 配置时用户自己复制一次。
- 真机测试工具化：`make win7-hostprobe` 通过 SSH 驱动 `tests/smoke/win7/probe.cmd`
  （snapshot → 静默安装 → 用 Task Scheduler 在交互会话启动 → 官方/社区状态对比 → 收集日志），
  结果写入 `reports/manual/`。
- 维护性工具：`upstream sync/bump` 与三态漂移分级（exact / 3way / conflict）、`audit`
  （11 个商业面 + 7 个 Win7 风险面信号，带提交进仓库的 baseline 与「已实现必须有证据」自检）、
  `overlay check`、`edition check-stubs`、`win7 imports/depends/symbols/relink`、
  `kit build/install/smoke`、`vendor fetch`（sha256 固定）、`lockfile save/use`、
  `release prepare`（发布说明从 pin、series、报告与兼容层清单生成）、`doctor`。
- CI：`ci.yml`（本仓库每次 push/PR：series 构建、契约检查、工具测试、兼容层与门禁）；
  `upstream-sync.yml`（只在上游有更新版本时跑；上一次失败且本仓库无新提交则跳过，判断在
  `tools/ci/upstream-gate.mjs`）。

### 验证

- 全流程在构建主机通过：`sync → work → series(git am --3way) → check → kit → kit-smoke → build dist`。
- CI（`ci.yml`）在 `main` 上绿。
- 漂移分级：`1.8.0-canary`、`1.7.1` 下补丁全部 `exact`；对更早几个月的 `1.4.0` 也 **0 冲突**
  （当时 4 条补丁需 3-way 自动合）。
- 打包产物门禁（2026-12-22 干净重建，完整输出在 `reports/manual/win7-verdict.md`）：
  `win7 imports` 扫解包目录（本地 249 个 PE / 2868 条**系统模块**导入；GitHub runner 上同一构建是 251 / 3404，
  多出来的是全新安装带进来的额外 prebuild 文件 —— 计数随机器变，权威值是 `reports/win7-imports.json`，别把它抄进文档）→
  未覆盖 0、UCRT 导入者 0；来自 kit 的导入
  不算「随包模块所以构造上满足」，每一条都必须能被策略行或本次生成的 forward 列表解释，否则
  `kit-name-unexplained` 直接失败。`win7 graph`（主门禁）对 **主程序** 与 **内置 shell** 两条链、
  带 `--known-open false`（不使用任何豁免）→ 0 unresolved，且它会沿前转件走到系统导出为止。
  `win7 depends`（`YY.Depends.Analyzer /Target:6.1.7600`）258 个二进制 → 0 failing。
- `win7 runcheck` 2/2：内置 bash 从中性目录启动并执行命令；主程序启动后保持运行并写出自己的 `[launch]` 日志。
  `kit smoke` 两种模式（强制仿真 / 默认）都通过。
- 对上游 workspace 的真实安装通过：`companion/*` 被识别为工作区包，`apps/desktop` 解析 `@kimi-win7/*`。
- 对照真实 Windows 导出表校验 API 清单（`make win7-symbols`），纠正了 4 处错误认知：
  `PdhAddEnglishCounterW`、`DwmGetWindowAttribute` 其实 Win7 就有；`QueryInterruptTimePrecise`、
  `CompareObjectHandles` 是 Win10 才有；`ProcessPrng` 是 Win8。
- 门禁抓到并修掉的真实缺陷：另一种 MinGW 下兼容层自身引入了 `api-ms-win-crt-*`（改为 `-nostdlib`）；
  冒烟测试在 Win8+ 主机上测到的是系统实现而非我们的代码（改为直接取 `win7fixups.dll` 符号 +
  前转表静态校验）；一条 alias 规则因引用未改完在 renderer 构建中报错（此前没有任何检查能发现它）。

### 已知缺失

- **真机 Windows 7 的运行时结论仍未复测。** 之前真机测到的部分通过（安装包静默装好、兼容层在真机被验证、
  shell 辅助工具可用）与失败（bash 0xC0000139、主程序 0xC0000005）都发生在旧策略的包上；后来发现这两条
  很可能是我们自己的改动造成的（搬动 ImportAddressTable、以及 kit 实现遮蔽系统 API），两条都已修复并在
  构建主机上验证。因此本发布不声称「Win7 上可用」，只声称上面列出的门禁与构建主机上的运行结果。
  复测工具：`make win7-hostprobe`（含 shell 步骤、WER LocalDumps 与故障模块），判定与后备路径见
  `docs/adr/0004-electron-floor-ladder.md`，清单在 `tests/smoke/win7/checklist.md`。
- 商业面只处理了两处（升级/定价入口、套餐与配额）。账户登录、遥测、反馈上传、企业成员、
  自动更新检查在矩阵与清单里已声明但未接线（`docs/decommercialization.md` 的状态列）。
- 一条补丁（`00-edition/0003`）与 `20-build/0001` 共用插入点，因此漂移分级里它显示为 `3way`
  （可自动合，不是冲突）。已写进 `patches/README.md`。
- 内置 POSIX shell 的 msys2 版本组合未在 Win7 上选定（`msys-2.0.dll` 的 Win8+ 导入已被重写，
  整套运行库的行为仍需真机确认，见 `docs/adr/0005-*`）。
- 社区版目前与官方 desktop 共用产品标识：`productName`、AppUserModelID、`userData` 目录都来自上游
  （`apps/desktop/src/shared/identity.ts`、electron-builder 的 `appId`/`productName`）。
  也就是同一台机器上两者会共享设置与会话目录。分离标识是一条 `00-edition` 的标识补丁 + `edition.json`
  里已有的 `identity` 字段接线，v0.1.0 刻意没有做：它会改变用户数据位置，属于需要单独验证的行为变化。
- 产物未做代码签名（构建主机无证书）。未签名的自有 DLL 是杀软误报的常见来源，正式发布前应签名。
- 构建主机上的 `node-pty` 重编译在 VS 18 预览版下失败（MSB8040，需要 Spectre 缓解库），
  上游 postinstall 会退回它自带的 prebuild；终端在 Win7 上的行为待验证。
