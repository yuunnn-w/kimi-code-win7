# kimi-code-win7

Kimi Code Desktop 的**补丁项目**：把上游 [MoonshotAI/kimi-code](https://github.com/MoonshotAI/kimi-code)
的桌面版变成 **社区版（去掉商业相关功能）**，并且能在 **Windows 7 SP1 x64** 上直接运行 ——
安装包里自带兼容层，不要求用户安装 VxKex、VC++ 运行库或任何东西，也不出现「装 X 才有完整功能」的提示。

上游代码不进入本仓库：这里保存的是「一个 pin + 一份补丁集 + 我们新增的文件 + 一组维护工具」。

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

许可证：**MITNC-1.0（MIT + NO CLAUDE）** —— 对所有人都是 MIT 式许可，**唯一例外是 Anthropic, PBC
及其关联实体、人员、爬虫与训练/评测管线**（见 [`LICENSE`](LICENSE)）。它是有意的 source-available
许可，不是 OSI 定义的开源许可，GitHub 会显示为 `Other`。

适用范围必须说清楚（补丁项目尤其重要）：本仓库只对自己的产物声明许可 ——
`patches/`、`overlay/`、`compat/`、`tools/`、`config/`、文档。上游
[MoonshotAI/kimi-code](https://github.com/MoonshotAI/kimi-code) 保持它自己的 MIT 许可，
其源码不在本仓库中提交；构建产物里两者并存，MITNC 的限制只作用于我们增补的那部分。

当前上游 pin：`kimi-code-desktop@1.8.0-canary.20261222081704-f36086c`。

安装形态与 PowerShell 7.2 选项（2026-12-23 起，已在 Win7 真机实测）：

- **默认管理员权限安装到正确路径**：安装器默认按机器安装（`nsis.perMachine=true`），启动由 Windows UAC 请求管理员权限，默认安装到 **`C:\Program Files\KimiCodeCommunity`**（与官方 `C:\Program Files\Kimi Code` 完全分开），安装向导中也可自行更改安装目录。
- **两个捆绑组件默认捆绑安装（首次默认勾选、升级记忆上次选择）**：PowerShell 7.2.24 LTS 与 Win7 适配版 Git for Windows 都内嵌在同一个主安装包里，离线默认一起装好。首次安装默认都勾选；再次安装/升级时默认沿用上次勾选状态。静默参数：`/KIMI_NO_PS72`、`/KIMI_NO_GIT` 强制跳过，`/KIMI_WITH_PS72`、`/KIMI_WITH_GIT` 强制启用（同时给出时 `NO` 优先）。


  - **PowerShell 7.2.24 LTS**：官方原版 MSI（sha256 与官方 `hashes.sha256` 一致）离线内嵌，装到 `C:\Program Files\PowerShell\7`，**完全不修改或替换系统自带的 PowerShell 2.0**。
  - **Git for Windows Win7 适配版**（独立模块 `modules/git-for-windows-win7/`，pin 上游最新 tag，当前 `v2.56.1.windows.2`）：自研适配后编译出 NSIS 安装包并内嵌进主安装包（GitHub Release 只挂主安装包），默认安装到 `C:\Program Files\Git` 并把 `C:\Program Files\Git\cmd` 去重加入系统 PATH。升级时优先从注册表（32/64 位视图均已同步）读取已装目录原地升级（含自定义目录），先结束该 Git 目录下正在运行的进程、再清理旧目录文件后全新释放（不留旧版残留文件）。上游 `locateWindowsGitBash` 优先查系统 Git Bash，通过上游探针后 Kimi 的 Bash 工具就会用它；若已装官方 Inno 版 Git 会先跑它自己的静默卸载器再装，不留下双卸载项。

  - **版本升级/跳过规则（默认相等跳过）**：两个组件默认都是——未安装则安装、已装版本更低则升级、**已装版本与内嵌版本相等则跳过不重装**、高于内嵌版本则保留不降级。

  - **Git 由 Git 安装包自己的逻辑处理版本**：Git 内嵌包被调用后，安装、升级、相等跳过、保留高版本、以及用户显式要求时的重装，全部由 Git 安装包自身（`modules/git-for-windows-win7/nsis/installer.nsi`）决定；主安装器不再重复做 Git 版本比较，内嵌释放出来的 Git 安装包本身跑的就是这套逻辑。目录解析使用 Git 安装器内的 `InstallDirRegKey`（32/64 位视图同步）与 `/D=`。

  - **可选强制重装/修复**：需要主动重装或修复同版本时，传 `/KIMI_REINSTALL_PS72`、`/KIMI_REINSTALL_GIT` 或 `/KIMI_REINSTALL_BUNDLES`（会同时选中对应组件；`/KIMI_NO_*` 仍优先）。PS 走 MSI `REINSTALL=ALL REINSTALLMODE=vamus` 修复重装，Git 走内部 `/KIMI_REINSTALL` 干净重装；高版本仍不会被降级。两边处理动作分别记录在 `HKLM\Software\GitForWindowsWin7` 的 `LastInstallAction` 和应用注册表键的 `KimiLastPs72Action`。

  - **离线 UCRT（系统有才不用）**：当系统缺少 `ucrtbase.dll` 时，安装器给 PowerShell MSI 传 `UNIVERSAL_C_RUNTIME_INSTALLED=1` 并把从微软 KB2999226 `.msu`（sha256 固定、`expand.exe` 解包）提取的 16 个 x64 UCRT DLL 释放到 `pwsh.exe` **所在目录旁加载**；系统已有 UCRT 时完全不启用该机制（不释放、不加覆盖属性），全程绝不写 `C:\Windows\System32`。
  - 因同时内嵌 PowerShell MSI（约 105.9 MB）与 Git 安装包（约 78 MB），主安装包约 335 MB（随捆绑版本与压缩率略有浮动），换来目标机完全离线零前置。

- **卸载社区版不卸载 PowerShell 或 Git**：卸载器只移除社区应用本身；PowerShell 7 与 Git 各有自己在 Windows「程序和功能」里的独立卸载项和卸载器，互不连带。
- **可覆盖升级（直接运行新安装包即可，无需先手动卸载）**：

  - **升级方式**：本版有意关闭了应用内自动更新（上游自动更新源指向官方商业渠道，自动更新会把社区版替换成官方版）。升级时请从 GitHub Releases 下载新版安装包直接运行（GUI 下一步或 `/S` 静默），安装器会先静默卸载旧社区版再装新版，并在程序目录放置垃圾残留文件的测试中证明是干净替换而非脏覆盖。NSIS 主程序不卡版本号比较，新版覆盖旧版、同版本重装均可。

  - **早期按用户安装的旧版自动迁移**：若旧版装在 `%LOCALAPPDATA%\Programs\KimiCodeCommunity`（per-user，`HKCU` 卸载项），新版按机器安装包会自动调用旧卸载器把它卸载干净，迁移到 `C:\Program Files\KimiCodeCommunity`（`HKLM` 卸载项），不会留下两个目录或两个卸载项（已在 Win7 真机跨版本实测）。

  - **运行中也能升级（修复 Win7 假成功缺陷）**：若升级时社区版正在运行，安装器通过 `customCheckAppRunning` 宏接管进程关闭，用原生 `tasklist`/`findstr`/`taskkill`（先不带 `/F` 尝试关闭再 `/F` 强制）只处理精确映像名 `KimiCodeCommunity.exe`——绝不碰官方 `Kimi Code.exe`。若极端情况下仍关不掉，安装器以非零退出码 `2` 明确失败，绝不出现 electron-builder 原生逻辑在 Win7 上「`taskkill` 漏 `/F` 后 `Quit` 返回 0、一个文件都没换」的假成功。GUI 模式会先弹框询问是否关闭应用，用户取消也会返回退出码 `2`。

  - **数据完整保留、配置不丢**：升级只换程序目录；`~/.kimi-code-community`（`config.toml`、会话、登录状态）与 `%APPDATA%\KimiCodeCommunity`（界面设置）完全保留。合盖电源设置恢复脚本在升级（`--updated`）时自动跳过，不会在升级中途改电源配置。卸载社区版永远不卸载 PowerShell 7 或 Git（各自有自己的卸载项）。

  - **版本号显示**：「程序和功能」里的 `DisplayVersion` 显示精确上游 tag 版本（如 `1.8.0-canary.20261222081704-f36086c`）；应用内部 `app.getVersion()` 为该 pin 的基础语义版本（如 `1.8.0`）。刻意不把 `-canary.` 写进应用版本号：否则会触发上游 `isCanaryVersion()` 分支（`app.setName('Kimi Code Canary')` 抢名、`windowsAppId()` 多出 `.canary` 后缀与快捷方式 AUMID 不一致、截图快捷键被关、PR Preview 去上游下载未经 Win7 适配的包）。

- **Win7 真机已验证（2026-12-23）**：在 `6.1.7601` 真机默认 `/S` 安装实测通过——旧 Inno Git `2.46.2` 自动升级为 `2.56.1.windows.2`（无双卸载项），Git Bash 可用并被 Kimi 优先选为 Bash 运行时（`Windows Bash selected ... C:\Program Files\Git\bin\bash.exe`），PowerShell 全新装到 `7.2.24` 且系统 2.0 不变；低版本升级、高版本跳过、卸载不卸 PS/Git 均实测通过；系统已有 UCRT 时未释放本地 UCRT（同宏释放分支 16/16 在 Win7 验证）。完整记录见 `reports/manual/win7-verdict.md` 当前结论。
- **如实边界与额外修复**：交互终端在装了 PowerShell 7.2 后默认可使用 `pwsh.exe`；但在只有 WMF 2.0 的 Win7 上，`pwsh` 内的 `Get-CimInstance` 实测仍不可用（且 PS7 移除了 `Get-WmiObject`），因此后台进程查询保留 `powershell.exe` 兼容回退（`10-win7/0002`）。此外补丁 `10-win7/0003` 修复了上游卸载时电源设置锁脚本在 PowerShell 2.0 下失败导致每次卸载卡 **185 秒**的问题（修复后实测约 2 秒完成）。完整实测记录见 `reports/manual/win7-installer-ps72-permachine-verification.md`。

## 快速开始

前置：Git、Node ≥ 22.13（工具零依赖）、构建应用需要 pnpm 10.33、编译兼容层需要 MinGW-w64 或 MSVC。

```sh
make sync PROXY=http://127.0.0.1:7890   # 抓取 upstream.json 钉住的上游
make work                               # 生成一次性工作树：pin + overlay + patches
make check                              # 补丁契约 / overlay 规则 / series 可用 / 清单未变
make kit                                # 编译内置 Win7 兼容层
make kit-smoke                          # 运行兼容层的运行时冒烟测试
make build-dist                         # 走 config/build.json 的 dist 配方
make gate                               # 用 YY.Depends.Analyzer 检查产物是否 Win7-clean
make win7-imports DIR=work/node_modules  # 扫描依赖里真实的 native 产物
make win7-relink DIR=work/node_modules/electron/dist  # 重写预编译 PE 里无法解析的导入
make build-dist                       # 完整链路：kit → 构建 → 打包 → 两道门禁
make release-notes VERSION=0.2.0        # 生成带上游版本号与 commit 的发布说明
make vendor && make win7-symbols    # 取回真实导出表/分析器，校验 Win7 API 表
```

想把补丁试到更新的上游：

```sh
make bump-next                          # 只验证，不动 pin
make bump-next APPLY=1                  # 通过后移动 pin 并回写 patches/
```

## 它是怎么组织的

| 位置 | 是什么 | 为什么 |
| --- | --- | --- |
| `upstream.json` | 上游 pin（repository / tag / commit） | 所有工具的唯一入口，可 re-pin 到任意 tag |
| `patches/` | **唯一**改动上游源码的地方（`series` + 带元数据的 `.patch`） | 小、可验证、可晋升到上游 |
| `overlay/` | 我们新增的文件，落到工作树的 `companion/` 命名空间 | 新增永远比修改稳；上游不会碰到这个目录 |
| `config/` | 声明式清单：特性矩阵的镜像、审计信号、Win7 API 表、构建配方 | 让「上游加了什么」变成可比较的数据 |
| `compat/` | 内置 Win7 兼容层（C）：缺失 API 的实现 + 由导入表生成的 api-set 前转件 | 不注册、不注入、不 hook |
| `modules/` | 独立适配模块（`git-for-windows-win7/`：pin 配置、`kit-extra.c`、独立 NSIS 脚本与模块 README） | 不改主包 `compat/` 全局表，独立适配并出独立安装包 |
| `tools/` | 维护者 CLI（纯 Node ESM，无第三方依赖） | 生成 `work/`、验证 series、Git/UCRT 适配与打包、清单与门禁 |
| `docs/` | 架构、补丁策略、同步 runbook、去商业化清单、Win7 方案、ADR | 决策留在仓库里，不只留在聊天记录里 |

去商业化按五层机制实现，优先级从上到下递减（详见 `docs/architecture.md`）：
特性矩阵 → 整模块替换（构建别名 + stub）→ 叠加文件 → 行级补丁 → 二进制/依赖层。

## 当前状态

**当前版本 [v0.2.0](https://github.com/yuunnn-w/kimi-code-win7/releases/tag/v0.2.0)**（取代预发布 v0.1.0，最新构建始终以 GitHub Releases 页面为准）：安装包内置自研兼容层（不要求用户安装 VxKex 或任何第三方组件，不注入、不 hook、不写系统目录）。
在真实 Windows 7 SP1 x64（`6.1.7601`）真机上，干净安装包在**裸 Win7（无 VxKex）且安装后零手工替换文件**的条件下已端到端跑通：

- **导入与打包门禁**：`package-check` 668 项全过（`win-unpacked` 与 `install-check` 装出的树各 668/668），`win7 imports` 0 未覆盖、0 UCRT，
  `win7 depends` 254 个二进制 0 failing，`win7 graph` 对主程序 `KimiCodeCommunity.exe` 与内置 `bash.exe` 均 **0 unresolved**，`win7 runcheck` 5/5，`check-bundle` 4/4。
- **内置 POSIX shell 与文件工具**：`probe.cmd shell` 实测 `SHELL_OK`（bash `5.3.20(2)`，msys 运行时保持上游 `3.6.11-00eb8435` 不降版本，`MSYS_NT-6.1-7601`）与
  `ALL_HELPER_TOOLS_OK`；bash 下写/读/删文件往返通过（`FILE_ROUNDTRIP_OK`）。上游 lock 的 msys 运行时 Win8 原语缺口由导入重写 + kit 吸收（ADR-0005），
  不需要换低版本 msys2。
- **终端与原生 addon**：`probe.cmd terminal` 实测 `TERM_OK`（node-pty 经 winpty 真起 shell，exit 0）与 `NATIVE_OK 3/8`（本平台全部原生 addon 在发布运行时中加载成功，exit 0）。
  `kit-smoke` 在 Win7 全项 PASS；`os.hostname()` 在 `ELECTRON_RUN_AS_NODE=1` 下返回真实主机名（exit 0）。
- **GUI 默认启动**：不带 `--user-data-dir` 覆盖、仅传 `--enable-logging` 在交互会话（Session 1）启动，45 秒后 7 个 `KimiCodeCommunity.exe` 进程（主进程、crashpad、GPU、
  网络服务、3 个 renderer）全部存活；`win7fixups.dll` 在 7/7 进程加载，`kexdll`/`verifier`/`kxcryp` 均为 0。主窗口标题 `Kimi Code`（`Chrome_WidgetWin_1`）
  `IsWindowVisible=1`、最大化可见。主日志在 `electron=45.1.0 chrome=156.0.8078.49` 下依次到达 `window-created`、内嵌 server `listening` 与 `connected`、
  renderer 的 `auth.check`/`server.health`/`server.models`/`server.server-meta`/`config.load`/`sessions.*` 全部 `ok`，最终到达 **`ui-ready at=+3077ms`**，无 `0xC0000005`。
- **官方共存与分离实测**：官方 `C:\Program Files\Kimi Code\`（它自己在该机上靠 VxKex 运行）全程保持 7 个进程，官方主日志测试前后字节数不变（0 行追加、无社区 PID 泄漏）；
  社区只写 `~/.kimi-code-community` 与 `%APPDATA%\KimiCodeCommunity`。仅有两个全局快捷键因被同时运行的官方实例占用而记录 `already taken` 警告。

原始证据见 `reports/manual/win7-verdict.md`、`reports/manual/win7-hostprobe-2026-12-22T11-33-06Z.md` 与
`reports/manual/win7-gui-clean-2026-12-22T11-36Z.md`。

CI：`ci.yml` 在 push 到 `main`、PR 或手动 `workflow_dispatch` 时触发（`series` 每次都跑；`app` 全量构建在全部门禁后在提交信息含 `[build-app]`、`upstream: pin`、手动 `workflow_dispatch` 或 `bump/*` PR 时运行；PR 只验证不发资产）。`upstream-sync.yml`（每 20 分钟在 UTC 第 7/27/47 分错峰定时检查、可手动 `workflow_dispatch` 带 `force=true`）**独立跟踪上游两条轨道**：最新**正式版**（`kimi-code-desktop@X.Y.Z`）与最新**预发布 canary**（`kimi-code-desktop@X.Y.Z-canary.*`）。因为上游预发布的基础版本号/时间戳常高于新出的正式版（新正式版发布时版本号常低于当前最新预发布），所以**只在各自轨道内部找最新 tag，绝不跨轨道按版本号比较**。**Release 只保留两份，分别是上游两条轨道最新版本对应的最新构建**：各自放在轨道 Release tag `win7-<上游版本>`（正式版标题带 `[Stable]` 且 `prerelease=false`，预发布带 `[Canary]` 且 `prerelease=true`）。每次构建只在该轨道 Release 缺失/不完整、或该轨道未被「上次构建失败且本仓库无新提交」暂停时才运行（两轨道矩阵并行、`fail-fast: false` 互不取消；runner 本地 `upstream sync --ref --write` 指定构建 tag，绝不回推改 `main` 的 pin）；构建与发布全部成功后执行 `release prune --mode tracks`（`tools/release/prune.mjs`），删除该轨道更旧的 Release 以及所有非轨道遗留 `v*` Release（轨道内按上游版本/时间戳排序而非完成时间排序，旧上游构建晚完成也不会顶掉最新上游版本；git tag 保留不动），并重新拉 API 校验。`ci.yml` 非 PR 发布与 `git-upstream-sync.yml` 发布也统一发布到当前 pin 所属轨道 tag 并按轨道清理，不会再出现非轨道 `v*` Release。本地可用 `DRY_RUN=1 make release-prune` 预览、`make release-prune` 执行（默认轨道模式）。为兼容正式版与预发布之间上游模块增减，新增 `optional: true` L1 可选别名（当前用于屏蔽新版配额重置卡相关模块，老 pin 无此文件则自动跳过）。

`upstream-sync.yml`（上游 Kimi 新 release）与 `git-upstream-sync.yml`（上游 Git for Windows 新 release）都只在新版本出现时运行，并且上一次失败而本仓库至今没有新提交时跳过（`tools/ci/upstream-gate.mjs`、`tools/ci/git-upstream-gate.mjs`）。Git 同步流程在 runner 上跑完 `build dist` 全部门禁后，才发布内嵌了 Git 的 Kimi 主安装包（Release 只挂这一个主安装包）并更新 release 正文、推进 `main` 的 pin 提交；`ci.yml` 的发布步骤在非 PR 事件下同样只发布主安装包并同步正文。

尚未做 / 边界（按影响排序，如实列出）：

1. **真实模型对话 turn（Win7 真机已实测通过）**：社区独立 `~/.kimi-code-community/config.toml` 配置 `http://192.168.0.112:8080/v1`（`qwen3.8-flash-next-iq3_s`）后，经内嵌 server 跑通两轮真实对话，Bash 工具写出 `bash-proof.txt` 并输出 `KIMI_WIN7_BASH_FILE_OK`（工具输出与磁盘文件内容双重一致），模型回复精确为该字符串（证据 `reports/manual/win7-llm-sideeffect-verification-2026-12-23.json`）。
2. **商业面已全部按决策落地（9 项 `implemented`、3 项有意保留 `unchanged`、0 项 `declared`）**：新增关闭 `feedback-survey`（`managed-feedback`/`managed-feedback-upload` 网络出口 leaf stub 不调用 `fetch` + `GlobalFeedbackDialog` 不渲染）、`remote-control`（隧道 manager 恒 `off` 不建连、云设备 client 不发请求、`settingsTabs` 去掉入口）、`business-membership`（弹窗组件不渲染 + 补丁 `00-edition/0005` 防止隐藏弹窗后上游 `handleBusinessMembershipRevoked` 静默 `api.logout` 注销账号）。有意保留的 3 项是 `account-oauth`（账号登录保留可用，`edition.json` `account.oauth=true`）、`managed-catalog`、`marketplace`。全部 12 条 alias 由 `check-bundle` 在真实构建中强制验证触发，`package-check` 在发布物 asar 与 renderer 里复核指纹。三项的构建/打包证据见 `reports/manual/local-bundle-build-verification-2026-12-23.json`（`check-bundle` 12/12 全触发，`package-check` 670×2 含新断言）。
3. **系统 Git Bash 优先现象（非缺陷）**：GUI 日志里 `Windows Bash selected bundled=false source=system` 是上游在系统 Git Bash 可用时的优先策略；包内自带 shell 已由 `probe.cmd shell` 独立证明可用。
4. **产物代码签名**：安装包、`KimiCodeCommunity.exe` 与兼容层 DLL 尚未签名。

社区版与官方 desktop **不共享任何状态**：产品名、可执行文件名、AppUserModelID、`%APPDATA%` 目录、
引擎主目录（`~/.kimi-code-community`）、URL scheme、卸载条目都独立。不做隐式迁移，需要自己的
provider 配置时复制一次即可：

```
copy %USERPROFILE%\.kimi-code\config.toml %USERPROFILE%\.kimi-code-community\config.toml
```

## 文档

- `docs/architecture.md` — 分层与目录契约、必须成立的不变量
- `patches/README.md` — 补丁契约（topic、trailer、大小限制、三态验证）
- `docs/decommercialization.md` — 去商业化的判定标准与逐面处置表
- `docs/win7-compat.md` — 兼容层设计、已验证/未验证、发布门禁
- `docs/upstream-sync-runbook.md` — 日常同步流程与「多少补丁算多」
- `docs/adr/` — 六个关键决策的记录（patch series、别名替换、自有兼容层、
  Electron 下限阶梯、内置 shell 下限、遵循上游贡献规则）

参与贡献与提交规范见 `CONTRIBUTING.md`。
