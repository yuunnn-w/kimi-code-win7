# Windows 7 结论（当前状态在最前；下面是按时间的测量记录）

## 当前结论（2026-12-23 更新：本 Goal 四项扩展已完成 Win7 SP1 x64 真机实测）

当前上游 pin：`kimi-code-desktop@1.8.0-canary.20261222081704-f36086c`（commit `f36086cd81b196f75c5afcbee90434342a6716a4`）。**Electron `45.1.0` / Chromium `156.0.8078.49`、msys2-runtime `3.6.11`、bash `5.3.20(2)` 均未降版本**。兼容层内置于安装包，不要求安装 VxKex 或任何第三方运行环境；运行时不注入、不 hook、不改 `C:\Windows\System32`。

**如何核对线上当前资产**：本 Release 对应 tag 下资产的实时名称、大小与 sha256 以 `gh api repos/yuunnn-w/kimi-code-win7/releases/tags/<tag>`（或 GitHub Release 网页）返回的 `assets[].name / size / digest` 为准（`release upload` 也会在上传后核对 GitHub 返回的 size/digest/state）。下文出现的本机或某次上传的字节数、sha256 是对应那次测量记录的存档，不是对未来 CI 重传资产的静态断言。

### 双轨线上 Release 实测（2026-12-25：`0.2.2` Stable 1.8.0 + Canary 1.9.0-canary.20261224185049-1b73a93）

- 线上当前恰好保留两份 Release（均为本仓库版本 `0.2.2` 构建，各只挂 1 个主安装包资产，无独立 Git 附件）：
  - **Stable**：`win7-1.8.0`（`v0.2.2 (Kimi Code Desktop 1.8.0) [Stable]`，`prerelease=false`），主包 `334873909` 字节、sha256 `d0bb89b8155954c270dc4e0f89ca133480cc7c783194ba5de89b8a9bddde7688`，跟随上游最新正式版 `kimi-code-desktop@1.8.0`；旧 `0.2.1` 主包资产已自动清理。
  - **Canary**：`win7-1.9.0-canary.20261224185049-1b73a93`（`v0.2.2 (Kimi Code Desktop 1.9.0-canary.20261224185049-1b73a93) [Canary]`，`prerelease=true`），主包 `335137035` 字节、sha256 `ed8737f34312619c8cdd571eb89224dd2348ed3389ed500e07e320fc117b9899`，跟随上游最新 canary `kimi-code-desktop@1.9.0-canary.20261224185049-1b73a93`。
  - 两份主包均已下载实测 sha256 与 API `digest` 一致。门控稳态 `runGate` 返回 `include=[]`、两轨道 `track-release-already-up-to-date`（定时复查不会重复构建）。
- **线上两份 `0.2.2` 包在 Win7 SP1 x64（`6.1.7601`）真机实测全部通过**（CI run `51704176140` 两轨 `build dist` 全门禁 success）：
  - **线上 Stable `0.2.2`**：默认 `/S` 安装 `rc=0`、`DisplayVersion=1.8.0`，桌面会话启动到 `[startup] ui-ready at=+1793ms`（`launch version=1.8.0`，Electron `45.1.0`）。
  - **线上 Canary `0.2.2`**：覆盖安装 `rc=0`、`DisplayVersion=1.9.0-canary.20261224185049-1b73a93`；PS `7.2.24` 与系统 PS `2.0` 不变、Git `2.56.1.2` `skipped-same`；启动到 `[startup] ui-ready at=+4851ms`，Bash 选择 `C:\Program Files\Git\bin\bash.exe`。**真实模型对话 + Bash 工具写文件两轮测试 `result="PASS"`**（通过内嵌 kap-server 驱动线上安装包本体，工具输出精确 `KIMI_WIN7_BASH_FILE_OK\n`、磁盘 `bash-proof.txt` 内容精确一致、第二轮回复精确为标记；使用局域网可从 Win7 连通的 `.110` 本地模型 `192.168.0.110:8080` `qwen3.8-flash-next-iq3_xxs`，`config.toml` 测完原字节恢复 sha256 一致。原 `.112:8080` 当时对 Win7 的裸 TCP 连接主动拒绝，属服务端/防火墙限制非软件问题）。
  - 结束时社区进程清零、临时任务清理，官方 `Kimi Code.exe` sha256、`System32` UCRT sha256、`config.toml` sha256 均不变；Win7 保留线上 Canary `0.2.2`（`1b73a93`）已安装未运行。证据见 `reports/manual/win7-online-0.2.2-dual-track-verification-2026-12-25.md` 与同名 `.json`。
- 上一轮（Stable 1.8.0 + 旧 Canary fba9543）线上两份安装包在 Win7 真机实测 `allOk=true`：Stable 包默认安装 `DisplayVersion=1.8.0`、真实模型 + Bash 工具对话通过；带运行中 Stable 进程升级 Canary 包退出码 0、旧进程清零、`DisplayVersion` 精确切换、PS/Git `skipped-same`、配置保留，模型 + Bash 对话同样通过。证据见 `reports/manual/win7-dual-track-online-verification-2026-12-23.md`。
- 在 Win7 SP1 x64（`6.1.7601`）真机上对线上两份安装包本身实测（`allOk=true`）：Stable 包默认安装 `DisplayVersion=1.8.0`、真实模型 + Bash 工具对话通过；带运行中 Stable 进程升级线上 Canary 包，退出码 0、旧进程清零、`app.asar` 替换、`DisplayVersion=1.8.0-canary.20261223053650-fba9543`、PS/Git 默认 `skipped-same`、配置保留，Canary 包模型 + Bash 对话同样通过；官方与 `System32` 未改动。证据见 `reports/manual/win7-dual-track-online-verification-2026-12-23.md` 与 `win7-dual-track-online-verification-2026-12-23.json`。

### 0.2.1 Git 决策委托与相等跳过规则（Win7 SP1 x64 `6.1.7601` 真机实测全部通过）

详细证据见 `reports/manual/win7-021-delegation-verification.md` 与 `win7-021-delegation-verification.json`（同源本地包 `package-check` 670×2、`install-check`、`runcheck` 5/5、`check-bundle` 12/12，`npm test` 51/51，`make check` 7/7）：

- **完整单包默认捆绑不变**：PS 7.2.24 与 Win7 适配 Git 继续内嵌同一安装包、默认勾选安装；卸载主程序不连带卸载它们。
- **Git 版本逻辑由 Git 安装包自己处理**：主包只调起内嵌 Git 安装包，不再自行比较 `git --version`；独立 Git 安装包与主包捆绑共用 `installer.nsi` 同一份决策代码，每次把 `LastInstallAction` 写入 `HKLM\Software\GitForWindowsWin7`（`installed`/`upgraded`/`skipped-same`/`kept-newer`/`reinstalled`/`replaced-inno`）。
- **默认维持相等跳过**：未装安装、低版本升级、**相等默认跳过**（实测 `skipped-same` 且文件 mtime 不变、运行中进程不动）、高版本 `kept-newer` 不降级。相等跳过还要求卸载注册项与 `Uninstall.exe` 完整指向目标目录，否则自动 `reinstalled` 修复注册避免孤儿安装。
- **可选强制重装/修复**：`/KIMI_REINSTALL_PS72`（MSI `REINSTALL=ALL REINSTALLMODE=vamus`）、`/KIMI_REINSTALL_GIT`、`/KIMI_REINSTALL_BUNDLES` 实测互不干扰——单给 PS 开关时 PS `reinstalled` 而 Git 仍 `skipped-same`，`BUNDLES` 时两者都 `reinstalled` 且版本正确可用；高版本即使传重装也不降级。
- **线上 `v0.2.1` 资产下载复核（线上包本身在 Win7 实测 `allOk=true`）**：线上 `v0.2.1` 两个资产已下载并核对与 GitHub API `digest` 一致（本次复核记录的主包 sha256 `23d3387ec1ee2358ee19260937d286a39ce6e2afefb6da0dce728c19920ea297`、独立 Git sha256 `72b3f84c822025fc4f1a56041fbf43fb4cdc457aca424f5433b48620444585a8`；实时请以本 Release 的 `digest` 字段为准）。线上独立 Git 隔离目录全新装 `installed`、相等默认 `skipped-same` 全过；先装线上 v0.2.0 并运行到 `7` 进程后直接 `/S` 升级线上 v0.2.1：退出码 0、旧进程清零、文件替换，PS 与 Git 都是 `skipped-same` 且 mtime 未变、配置保留；线上 v0.2.1 跑 `/KIMI_REINSTALL_BUNDLES` 两个组件均 `reinstalled` 且版本正常可用；线上 v0.2.1 以 `version=1.8.0` 启动到 `ui-ready`，模型 `192.168.0.112` 两轮对话 + Bash 写文件全过；官方与系统目录未动。证据见 `reports/manual/win7-online-v021-verification-2026-12-23.md` 与 `win7-online-v021-verification-2026-12-23.json`。
### 〇、0.2.0 覆盖升级与版本显示修复（同源码本地包在 Win7 SP1 x64 `6.1.7601` 真机实测全部通过）

完整记录见 `reports/manual/win7-upgrade-verification-2026-12-23.md` 与 `win7-upgrade-verification-2026-12-23.json`（本包 `build dist` 全门禁 exit=0，`package-check` 670×2、`check-bundle` 12/12，`npm test` 50/50，`make check` 7/7）：

- **运行中覆盖升级（修复上游 Win7 假成功缺陷）**：从已安装线上 `v0.1.0`（`DisplayVersion=1.7.2`）带着 **7 个运行中的 `KimiCodeCommunity.exe` 进程**直接运行新安装包 `/S`：退出码 `0`、旧 PID 全部退出、程序目录残留标记文件清除、`app.asar` sha256 精确换成新构建值（不再是上游 electron-builder 在 Win7 下 `taskkill` 漏 `/F` 后 `Quit` 返回 0 的假成功）。新增 `customCheckAppRunning` 原生 `tasklist`/`taskkill` 关闭逻辑（避开 Win7 PS 2.0 在 `nsExec` 管道下无法启动的限制），宏探针验证运行中的官方同名诱饵 `Kimi Code.exe` 进程原样存活；关不掉或取消时以非零退出码 `2` 失败。
- **版本号如实反映上游 pin**：升级后「程序和功能」`DisplayVersion` 为精确上游 tag `1.8.0-canary.20261222081704-f36086c`（`DisplayName` 为 `KimiCodeCommunity 1.8.0`），exe `FileVersion` 为 `1.8.0`；升级后启动日志横幅实测 `[launch] version=1.8.0 ... log=~\.kimi-code-community\logs\kimi-code-desktop.log`（`app.getVersion()` 为基础版本 `1.8.0`），同时保持社区身份、AUMID 与截图快捷键正常，且不会触发上游 canary PR Preview 下载未适配二进制。
- **数据保留与选择记忆**：`config.toml` sha256 不变、用户标记文件保留；安装器持久化 `KimiPs72Selected`/`KimiGitSelected`，升级默认沿用上次勾选，`/KIMI_WITH_PS72`、`/KIMI_WITH_GIT` 与 `/KIMI_NO_*`（`NO` 优先）均实测生效。
- **Git 原地干净升级（含自定义目录）**：主安装器从注册表读取已装 Git 目录并传 `/D=` 原地升级；Git 安装包在 32/64 位视图同步 `InstallLocation`（修复 `InstallDirRegKey` 在 32 位视图早读导致的目录错位），升级前用 `ExecWait` PS 2.0 只停止本 Git 目录内运行进程并清旧目录残留后再释放新文件。实测带空格自定义目录里的 `2.50.1.1` 原地升级为 `2.56.1.windows.2` 且系统 `C:\Program Files\Git` 未动，卸载清理干净且外部无关 PowerShell 进程存活。
- **线上 `v0.2.0` CI 资产下载复核（CI run `51256713750`，`series`+`app` 全绿，`commit bb6aa09`）**：线上 `v0.2.0` 为正式 Release（`prerelease=false`），两个线上资产下载实测 sha256 与 GitHub API `digest` 完全一致（主包 `0a15f2b3…` / 334853208 字节、独立 Git `2eb395da…` / 78334649 字节；此处记录的是本次已复核资产的具体哈希，实时资产请以本页资产 `digest` 字段为准）。在 Win7 上实测**线上 `v0.1.0`（7 进程运行中）→ 线上 `v0.2.0` 直接 `/S` 覆盖升级**：退出码 0、旧 PID 全清、新 `app.asar` 替换、`DisplayVersion` 精确为 `1.8.0-canary.20261222081704-f36086c`、配置与标记保留；升级后 `version=1.8.0` 启动到 `ui-ready`，模型 `192.168.0.112` 两轮对话 + Bash 写文件全过（第二轮回复含精确标记）；线上独立 Git 包隔离目录装/跑/卸与恢复系统 Git 全过；官方目录、官方日志字节数与 `System32` UCRT 哈希不变。证据见 `reports/manual/win7-online-v020-verification-2026-12-23.md` 与 `win7-online-v020-verification-2026-12-23.json`。

### 一、本 Goal 新增能力在 Windows 7 SP1 x64（`6.1.7601`）真机的实测结果（全部通过）

测试机 `azusa-pc`（`6.1.7601`），全程**裸 Win7 条件（不依赖 VxKex 注入我们的社区包）**、默认安装参数（主安装器不带任何 `/KIMI_NO_*` 开关，`/S` 静默）：

- **PowerShell 7.2.24 全新默认安装与系统 2.0 隔离**：测试前先把机器上已有的 PowerShell 7 用其官方 MSI 卸载干净（实测退出码 `PS_MSI_UNINSTALL_RC=0`，`pwsh.exe` 消失），再跑主安装包默认 `/S` 安装——离线内嵌的官方原版 `PowerShell-7.2.24-win-x64.msi` 全新安装成功，`C:\Program Files\PowerShell\7\pwsh.exe` 实测版本输出 **`7.2.24`**（exit 0），而系统自带 `powershell.exe` 仍为 **`2.0`**（`sysPsVersionOut.stdout = "2.0"`）。
- **捆绑最新 Git for Windows Win7 适配版（`v2.56.1.windows.2`）全新安装与旧 Inno Git 升级**：测试机原本预装**官方 Inno 版旧 Git `2.46.2.windows.1`**（`Git_is1` 卸载项 `unins000.exe`）。主安装包默认安装自动判定已装版本低于 `2.56.1.2` 触发升级：先调用原 Inno 卸载器 `/VERYSILENT` 静默卸载，再安装我们的 Win7 适配版 Git 到 `C:\Program Files\Git`。实测：
  - `"C:\Program Files\Git\cmd\git.exe" --version` 输出 **`git version 2.56.1.windows.2`**，exit `0`；
  - `C:\Program Files\Git\bin\bash.exe -c "git --version && echo GIT_BASH_ROUNDTRIP_OK"` 正常执行，输出 `git version 2.56.1.windows.2` 与 `GIT_BASH_ROUNDTRIP_OK`；
  - `C:\Program Files\Git\cmd` 已写入系统 `Path`（`REG_EXPAND_SZ` 原变量保留）；
  - 旧 Inno `Git_is1` 卸载注册表键已不存在（`reg query` 返回码 1），只有新卸载项 `HKLM\...\Uninstall\Git_for_Windows_Win7`（`DisplayVersion=2.56.1.2`），**无双卸载项残留**；
  - **Kimi Code 的 Bash 工具在 Win7 上优先选用了它**：GUI 主日志实测记录 `Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"`，说明这份 Win7 适配 Git Bash 通过了上游 `checkSystemBash` 健康探针，并被选为 Agent 的 Bash 运行时。
- **捆绑组件按版本比较升级、不降级（真机假版本法实测）**：用预编译打印指定版本字符串的小 `git.exe` 覆盖 `C:\Program Files\Git\cmd\git.exe` 后跑主安装包默认 `/S`：
  - 放入打印 `git version 2.50.1.1` 的假程序 → 安装后真实 `git.exe --version` 变为 **`git version 2.56.1.windows.2`**（低版本触发升级，exit 0）；
  - 放入打印 `git version 9.9.9.9` 的假程序 → 安装后仍输出 **`git version 9.9.9.9`**（高版本跳过、不降级覆盖），同时 `C:\Program Files\PowerShell\7\pwsh.exe` 的 `LastWriteTime` 前后完全一致（已装同版 PowerShell 跳过重装）。
- **Git 卸载器独立边界与独立安装包实测**：直接运行 Git 自带 `Uninstall.exe /S` 后，`C:\Program Files\Git` 目录、`Git_for_Windows_Win7` 卸载键、`HKLM\Software\GitForWindowsWin7` 键和系统 PATH 中的 `Git\cmd` 段全部清除，而系统 PATH 其它条目完整保留；随后用独立 Git 安装包 `Git-2.56.1.2-Win7-x64.exe /S` 全新安装，恢复 `git version 2.56.1.windows.2` 与 Git Bash 可用（`GIT_STANDALONE_OK`）。
- **离线 UCRT 两种路径逻辑实测（不改 `System32`）**：
  - **系统已有 UCRT 分支（整机真机默认安装）**：本机系统 `System32\ucrtbase.dll` 存在（sha256 `ce262171…`）。默认安装后检查 `C:\Program Files\PowerShell\7`：属于我们捆绑 KB2999226 的 16 个 UCRT DLL 匹配数为 **0**，`ucrtbase.dll` 哈希为系统/MSI 自带的 `c04daeba…` 而非捆绑的 `4918f2e6…`——证明「系统已有 UCRT 时完全不启用本地 UCRT 机制」；`System32\ucrtbase.dll` 安装前后 sha256 **完全一致**。
  - **跳过与释放两分支在 Win7 本机同宏实测**：用 `powershell72.nsh` 中原样 `Function KimiDeployUcrtLocal` 编译测试器在 Win7 运行——跳过路径未创建目标目录（`skipPass=true`）；强制释放路径把 **16/16** 个 UCRT DLL 释放到隔离目标目录且 sha256 与 `vendor/ucrt-x64/manifest.json` 逐一匹配（`forcedPass=true`）。如实边界：本测试机物理上已有系统 UCRT，「物理无系统 UCRT 的裸 Win7 整机装 PS」未在拆机物理条件下测，但其安装器跳过判断与同宏释放结果均已在 Win7 运行验证。
- **真实 LLM 对话 + Bash 工具调用在 Win7 跑通（使用 `http://192.168.0.112:8080/v1`）**：
  - 在社区版**独立**配置 `C:\Users\azusa\.kimi-code-community\config.toml` 写入 `[providers.local-qwen]` `type = "openai"`、`base_url = "http://192.168.0.112:8080/v1"`、`default_model = "qwen-local"`（模型 `qwen3.8-flash-next-iq3_s`，`max_context_size = 1048576`、`capabilities = ["tool_use"]`）；**未触碰官方 `~/.kimi-code/config.toml`**。
  - 在桌面会话（Session 1）以普通权限计划任务启动 `KimiCodeCommunity.exe`，主日志到达 **`ui-ready at=+1998ms`**，内嵌 kap-server 正常监听（`http://127.0.0.1:49764`）。
  - 通过内嵌 kap-server REST 创建会话（`permission_mode: "yolo"`，wire 记录 `permission.set_mode mode="yolo"`）发送两轮真实对话：第 1 轮模型（`provider: "openai"`, `model: "qwen3.8-flash-next-iq3_s"`）发起 Bash 工具调用 `echo KIMI_WIN7_BASH_FILE_OK > bash-proof.txt && cat bash-proof.txt`。
  - **工具协议与物理磁盘双重证据**：`tool_call` 条目 `outcome = "completed"`、`toolOutputRaw` 精确为 **`"KIMI_WIN7_BASH_FILE_OK\n"`**（`toolOutputExact = true`）；Win7 磁盘上事前不存在的 `D:\Code\kimi-code-win7\llm-work2\bash-proof.txt` 被真实创建且内容精确为 `"KIMI_WIN7_BASH_FILE_OK\n"`（`fileOnDiskExact = true`）。模型第 1 轮回复准确确认「The Bash tool worked」并复述输出；第 2 轮追问回复精确为 **`KIMI_WIN7_BASH_FILE_OK`**（`assistant2Text` 完全一致），两轮 `last_turn_outcome` 均为 `completed`、无 pending 交互。
  - 诚实备注（一次测试中的小模型口嗨现象，非平台故障）：此前另一次只跑 `echo` 的探针中，该 3-bit 量化小模型在拿到 `wire.jsonl` 明确记录的 `tool.result { output: "KIMI_WIN7_LLM_TOOL_OK\n", isError: false }` 后，第二步 `think` 里自行脑补了「被权限规则 blocked」的 Claude Code 风格提示词并写进文字回复。我们通过会话 `wire.jsonl` 核实了协议层 `isError:false` 与真实 stdout，并改用「磁盘真实文件副作用 + 两轮精确协议输出」重测拿到上述全绿结果（协议证据存 `reports/manual/win7-llm-session-wire-evidence-2026-12-23.jsonl` 与 `win7-llm-sideeffect-verification-2026-12-23.json`）。
- **卸载边界、系统完整性与官方共存（真机实测）**：卸载社区版后社区主程序 `KimiCodeCommunity.exe` 移除（约秒级），PowerShell 仍为 **`7.2.24`**（`PS_KEPT`）、Git 仍为 **`git version 2.56.1.windows.2`**（`GIT_KEPT`）——卸载不连带卸载两个捆绑组件；`System32\ucrtbase.dll` sha256 全程不变；官方主日志 `%USERPROFILE%\.kimi-code\logs\kimi-code-desktop.log` 测试前后字节数始终为 **`732,806`**（0 追加、0 改动）。
- **本机打包与静态门禁（与真机测试同源代码构建）**：`build package` 全门禁 exit=0（`package-check` 670/670×2、`check-bundle` **12/12** 别名全触发、`win7 imports` 0 unhandled、`win7 depends` 254 二进制 0 failing、两条 `win7 graph` 0 unresolved、`runcheck` 5/5、`install-check` 通过且构建机零污染）；`make check` 7/7、`npm test` 43/43、`kit-smoke` 双模式 PASS。证据 JSON 位于 `reports/manual/win7-default-install-final-2026-12-23.json`、`win7-final-suite-summary-2026-12-23.json`、`win7-llm-sideeffect-verification-2026-12-23.json`、`local-bundle-build-verification-2026-12-23.json`。

- **线上 CI 构建资产下载复核（2026-12-23，CI run `51216061790`）**：上面第一至第六节在本地构建包上实测之后，又完成两轮 CI 发布与下载复核。最新线上资产（主包 334834128 字节 sha256 `b46b88c9a655eb31a237266e7d7ca0a4379f4339908111c14285569d6a4bc6da`、独立 Git 包 78314469 字节 sha256 `11e7ca15a6d5c085216db99b9208a84a71c1e010f23bf7a8f6deef9054240a2b`）下载核对 `digest` 一致后，在 Win7 上「先卸载 Git 强制走线上主包内嵌 CI 版 Git 安装」默认安装全过、线上独立 Git 包装到自定义目录运行/卸载全过、线上包跑 `192.168.0.112` 模型两轮对话与 Bash 写文件全过（模型回复精确为标记串），官方日志与 `System32` UCRT 哈希不变。期间首次 CI 包曾因 runner UCRT64 编译器把 CRT 启动链进前转 DLL 而在非标准目录崩溃（`0xC0000005`），已通过纯 `-nostdlib` 前转与 `checkBinaryPolicy` 二进制门禁修复并被本次线上实测证明根除。详见 `reports/manual/win7-online-release-verification-2026-12-23.md`。

### 二、保留的通用能力（有意保留，非未完成）

- **账号 OAuth 登录**：`edition.json` `account.oauth = true`，未替换账号登录模块与 OAuth 流程，用户既可用自己的 BYOK `config.toml` provider，也可选择 Kimi 账号登录；商业套餐/配额/升级推销（`plan-usage-quota`、`upgrade-prompts`）已关闭。
- **`managed-catalog`（模型目录）与 `marketplace`（插件/技能市场）**：作为通用功能保留（`unchanged`/`watch`）。
- **商业面其余 9 项已关闭/屏蔽并带构建证据**：`feedback-survey`（网络出口 leaf stub 不调用 `fetch` + 弹窗不渲染）、`remote-control`（隧道恒 `off`、云设备 client 零请求、设置页入口隐藏）、`business-membership`（弹窗不渲染 + 补丁 `00-edition/0005` 阻止静默强制注销）、`telemetry`、`desktop-announcement`、`plan-usage-quota`、`upgrade-prompts`、`auto-update-channel`、`commercial-branding`（身份隔离）。

### 三、仍然保留的边界（有意不做或如实声明）

- **代码签名不做**（按项目决策）：安装包、主程序、兼容层 DLL 均未签名。旧 per-user 安装（`%LOCALAPPDATA%\Programs\KimiCodeCommunity`）升级到此形态前建议先卸载旧的按用户版本。
- **PowerShell 7 内 `Get-CimInstance` 限制**：在只有 WMF 2.0 的 Win7 上 `pwsh` 内 CIM 命令仍不可用（上游/WMF 限制），主进程后台进程枚举已通过 `10-win7/0002` 的 PowerShell 2.0 `Get-WmiObject` 回退正常工作（真机实测 91 进程合法 JSON）。
- **物理无 UCRT 整机**：测试机系统自带 UCRT，缺失分支以同宏跳过/强制释放在 Win7 实测覆盖（见上）。

## 历史记录（2026-12-22 04:1x，已被上方 19:4x 真机端到端结论取代）

## 历史记录（pin `1.8.0-canary.20261221034113-9d2c7ea` 的干净包与线上资产复核，2026-12-22 19:4x–20:07）：干净安装包在裸 Windows 7 SP1 x64 上端到端跑通（无 VxKex、零手工替换）

测试机 `azusa@192.168.0.107`（Windows 7 SP1 x64，`6.1.7601`）上，官方 `C:\Program Files\Kimi Code\` 与社区版完全分开、同时共存。社区版全程**未使用 VxKex**（所有 `probe.cmd` 步骤前置 `PRECONDITIONS_OK`；GUI 7 个进程模块表实测 `kexdll=0`、`verifier=0`、`kxcryp=0`），安装后**没有替换过任何文件**（已装 `KimiCodeCommunity.exe` sha256 `304e2869cee65ef3fefe36becefd534f6416f29f4ff84d5bae6edabc3c76c52a` == 构建目录 `win-unpacked` 里的同名字节）。

本次验证的安装包：`kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe`
- size：`148,620,784` 字节；sha256：`1fb055be3da914fd1b1817f5d5987de52c89794d8dce63b4e5ce4b6efc059240`。
- 注意：这是**本工作站**干净 `build package` 并通过全部构建门禁与下述真机测试的安装包。CI `app` job 全绿后会发布它自己构建的同配方安装包到 `v0.1.0`（同一配方在不同机器上因 PE 时间戳/node-pty 中间文件等会有字节差异）；当前线上资产请以 `gh api repos/yuunnn-w/kimi-code-win7/releases/tags/v0.1.0` 的 `size`/`digest` 为准，线上 CI 构建的实际资产的下载校验与真机复核结果见下方「线上 `v0.1.0` 实际资产复核」小节。

逐条对照本项目完成判据：

1. **导入链可满足（已成立）**：`win7 graph` 沿完整导入链（含 delay-load 与 forwarder）验证 `KimiCodeCommunity.exe` 与内置 `resources/windows-bash/usr/bin/bash.exe` 两条链均 **0 unresolved**；`win7 imports` 0 未覆盖、0 UCRT 导入者；YY.Depends.Analyzer `win7 depends` **254 个二进制 0 failing**；`package-check` **668 项断言全过**（`win-unpacked` 与 `install-check` 静默安装后的树都 668/668）；`win7 runcheck` **5/5**（含真起 pty `PTY_OK` 与 `NATIVE_OK 3/8`）；`check-bundle` **4/4**。
2. **真机 shell、终端与文件/shell 工具（已成立）**（原始报告 `win7-hostprobe-2026-12-22T11-33-06Z.md`、`win7-gui-clean-2026-12-22T11-36Z.md`）：
   - 静默安装 `installer_exit=0`，`win7fixups.dll` 随包安装。
   - `probe.cmd shell`：bash `5.3.20(2)-release`、`SHELL_OK`、`MSYS_NT-6.1-7601 3.6.11-00eb8435.x86_64`（msys2-runtime 3.6.11 未降版本）、`ALL_HELPER_TOOLS_OK`（bash 内部启动 ls/grep/sed/tar 等辅助工具全过），exit 0。
   - 文件工具往返：bash `--noprofile --norc` 下写文件、读回校验、删除临时文件成功（`FILE_ROUNDTRIP_OK`，exit 0）。
   - `probe.cmd terminal`：包内 node-pty 在包内运行时里通过 winpty（0.4.4-dev）真起 `cmd` 并读到输出（`TERM_OK`，exit 0）；本平台全部原生 addon 在发布运行时中加载成功（`NATIVE_OK 3/8`，exit 0）。
   - `kit-smoke` 在 Win7 全项 PASS：地址等待超时/唤醒、单调时钟、ProcessPrng、栈边界、HSTRING/RoInitialize、GetHostNameW、GetProcessMitigationPolicy、DuplicateHandle 只读句柄守卫、UpdateProcThreadAttribute、NtQueryInformationProcess 类 58 本进程句柄枚举。
3. **真机应用进程启动、窗口与日志（已成立，不再是 0xC0000005）**：默认参数（仅 `--enable-logging`，无 `--user-data-dir` 覆盖）在 Session 1 启动 45 秒后：
   - **7 个社区进程在 Session 1 全部存活**（主进程、crashpad-handler、gpu-process、network utility、3 个 renderer），主进程 `Responding=True`；`win7fixups.dll` 在 **7/7** 进程加载。
   - **主窗口真实可见**：Session 1 内 `EnumWindows` 实测 `hwnd=262650`、类 `Chrome_WidgetWin_1`、标题 **`Kimi Code`**、`IsWindowVisible=1`、非最小化、最大化矩形 `-11,0-1931,1035`。
   - **完整启动日志**：`os=win32 6.1.7601 (kernel 6.1.7601) electron=45.1.0 chrome=156.0.8078.49` → `[win7-compat] degraded for Windows 6.1 ... needsCompatKit:true`（Win7 降级开关生效）→ `window-created` → `embedded server listening on http://127.0.0.1:50731` 与 `connected to` → `app://renderer/index.html` 加载完成 → `ui-mounted` → renderer 启动检查 `auth.check ok`、`server.health ok`、`server.models ok`、`server.server-meta ok`、`config.load ok`、`sessions.first-page ok`、`sessions.workspaces.list ok`、`sessions.workspaces.home ok`、`sessions.initial ok` → **`ui-ready at=+3077ms`**。无 `renderer gone`、无 `FATAL`、无 `0xC0000005`。GPU 使用 `gpu_compositing:disabled_software` 降级路径正常运行。
   - `os.hostname()` 在包内运行时（`ELECTRON_RUN_AS_NODE=1`）返回 `azusa-PC`（exit 0）。
4. **社区版与官方完全分离（真机已证实）**：社区写 `~/.kimi-code-community`（日志、crashpad）与 `%APPDATA%\KimiCodeCommunity`（userData），AppUserModelID `dev.kimi-code-win7.community`，卸载项 `KimiCodeCommunity`；官方 `~/.kimi-code` 未被社区写入。测试窗内官方主日志 `731,971 → 731,971` 字节（`appendedLines=0`，无社区 PID 混入），官方 `Kimi Code.exe` 进程始终 **7** 个。唯一交叉现象是官方占用了两个全局快捷键（`Shift+CommandOrControl+Space`、`Shift+CommandOrControl+S`），社区仅记 `already taken` 警告继续运行。
5. **门禁与测试（已成立）**：`make check` 7/7 PASS，`node --test "tests/**/*.test.mjs"` 30/30 PASS，`kit build` 与 `kit smoke`（默认委托 + `KIMI_KIT_EMULATE_ONLY=1`）PASS，series 顺序 `git am --3way` 13/13 干净落地。CI 与线上 release 资产的最新核对状态以 GitHub Actions 记录与线上 asset `digest` 复核为准。

**仍然成立的边界（如实声明，不算已完成）**：
- 未给社区版配置模型 provider / BYOK 凭据（也未借用官方凭据），因此**未实测真实 LLM 对话 turn**；已验证的是到 `ui-ready` 的完整应用启动链、内嵌 server 健康/模型列表/配置/会话接口与 shell/终端/文件往返。
- GUI 日志里 `Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"` 是上游 `resolveWindowsBashEnv` 在系统 Git Bash 通过检查时的优先策略；内置自带 shell 已由 `probe.cmd shell` 单独证明在 Win7 可用。
- 去商业化：`plan-usage-quota`、`upgrade-prompts`、`commercial-branding`、`auto-update-channel`、`telemetry` 为 `implemented`（有构建/打包断言证据）；`account-oauth`、`business-membership`、`feedback-survey`、`remote-control` 仍为 `declared`（已建模、已列入清单，**尚未接线**）。
- 安装包与应用未做代码签名（SmartScreen 提示属于未签名应用的常见现象；兼容层自身不使用注入/hook，不依赖 VxKex）。


### 线上 `v0.1.0` 实际资产复核（CI 构建发布，已通过）

- CI 状态：run **`51049611284`**（commit `8238a57`）`series` 与 `app` 两个 job 均为 **`success`**；`app` 通过 `release upload` 把 CI 构建的安装包发布到 `v0.1.0`（asset `updated_at` `2026-12-22T12:03:48Z`）。
- 线上资产身份：从 GitHub 下载 `v0.1.0` 当前实际资产，实测 **`151215002` 字节**、sha256 **`20477cf00acb00451f5f681749fcbeeb1a50db84601459277c5472a058f73a99`**，与 GitHub API 报告的 `size` 和 `digest`（`sha256:20477cf00acb00451f5f681749fcbeeb1a50db84601459277c5472a058f73a99`）**逐项一致**。
- **把这份下载回来的线上安装包本身**传到 Win7 裸机（无 VxKex，零手工替换已装文件，安装后 exe sha256 `b388507b307b10028adce30201ad5c1df003f388f1144b570cb6266c57ff3c94`）重新安装并复核：
  - A 组 `snapshot,install,shell,kit,terminal` 全过（`reports/manual/win7-hostprobe-2026-12-22T12-05-11Z.md`）：`installer_exit=0`，bash `5.3.20(2)` `SHELL_OK` 与 `ALL_HELPER_TOOLS_OK`，`kit-smoke` 全项 PASS，`TERM_OK` 与 `NATIVE_OK 6/12` 全部 exit 0（CI 构建含 6 个源码编译的 win32-x64 原生 addon，全部加载成功）；
  - 默认参数 GUI 启动 45 秒后：7 个 `KimiCodeCommunity.exe` 进程在 Session 1 存活，`win7fixups.dll` 在 **7/7** 加载，`kexdll`/`verifier.dll`/`kxcryp` 均为 **0**；主窗口 `hwnd=917602 pid=3868 vis=1 iconic=0 rect=-11,0-1931,1035` 标题 **`Kimi Code`** `vis=1` 最大化可见；主日志经内嵌 server `listening`/`connected` 到达 **`ui-ready`**，无任何崩溃标记；官方 `Kimi Code.exe` 仍为 **7** 个进程，官方主日志 0 行追加、无社区 PID 泄漏。
- 完整证据：`reports/manual/win7-online-asset-verification.md`（含线上主日志全文）与上述 hostprobe 报告。至此，挂在 `v0.1.0` 上的实际安装包与本节声明的已验证事实完全对应。



**「在 Windows 7 上可用」仍未有结论**（真机自 02:5x 起关机）。这一节变化的是**发布物本身的可信度**：

1. 之前挂在 v0.1.0 上的安装包，是在一棵刚 re-roll 的树上用不含 renderer 的配方打出来的：
   `resources/app.asar` 里 4463 个条目、**没有任何 HTML** —— 应用能启动、写日志，但不会有窗口。
   这不是 Win7 的问题，也不是上游的问题，是我方配方的问题（上游脚本名 `dist:prebuilt-renderer` 已暗示它只搬已经在的东西）。
   已修（配方加 `npm run build:renderer`），并新增只读发布物的门禁 `make package-check`
   （`config/package-assertions.json`、`tools/lib/asar.mjs`）：655 条断言全绿，包括 UI 文档在、
   主进程入口在、两处 `win7fixups.dll` 在、`app-update.yml` 不在、被替换模块的指纹不在打包字节里。
2. 挂到 v0.1.0 的资产被替换为这次完整构建的产物：`148,628,423` 字节，
   `sha256 cee31089015c832814b6e6400466ca4c6a9b87fc92159a632646f817edfa07e8`。这句话只是**那一次**的记录：
   当前资产用 `node tools/cli.mjs release upload`（一致时打印 `already on v0.1.0 (<size>, state=uploaded)`）
   或 `gh api repos/<repo>/releases/tags/v0.1.0` 的 `size`/`digest` 核对；CI 的 app job 会发布它自己那次
   全绿的构建。同一棵构建上：
   `win7 imports` 未覆盖 0、`win7 depends` 0 failing、`win7 graph` 对 `KimiCodeCommunity.exe` 与
   `resources/windows-bash/usr/bin/bash.exe` 两条链 0 unresolved、`win7 runcheck`（现在多一条真实 pty 探针：
   用包内 exe 以 `ELECTRON_RUN_AS_NODE=1` 加载包内 node-pty 并 spawn 出 `PTY_OK` —— 在发布物里测终端能力本身）、
   `edition check-bundle` 4 条规则 0 条未触发。（权威计数在 `reports/win7-*.json`，不抄机器相关的数字。）
3. 发布物本身在构建主机上被装过、跑过（仍**不是 Win7 结论**）：取回挂在 v0.1.0 的那份（下载文件的 sha256 ==
   GitHub 报告的 asset digest `3a4400e0…`），`package install-check --installer <那份>`：静默安装 →
   对**装出来的树**跑 `package check` 655 条（全绿）→ `win7 runcheck` 5/5（`RUNCHECK_OK`、主进程 alive 并写
   `[launch]` 日志、`winpty-agent`、`PTY_OK`、`NATIVE_OK 3/8`＝本平台全部 `.node` addon 在发布运行时里加载成功）→ 卸载 exit 0。之后 `release upload` 报告
   「local == published」（size/state/digest 一致）：本机留存的与挂出来的就是同一份字节。
   **待查的复现性差异（不是产品缺陷，但不能不写）**：同一配方在两台机器上的产物不同 ——
   CI 那份 `resources/app.asar.unpacked` 是 266 个文件 / 24,379,206 字节，本地那份 190 个 / 8,734,721；
   本地树根还带 `api-ms-win-core-synch-l1-2-0.dll`、`bcryptprimitives.dll`（CI 那份没有），
   `win7fixups.dll` 差 44 字节、主 exe 差 512 字节。两棵树都通过 `imports/depends/graph/runcheck/package check`。
   一个可能的解释是本地树残留了早期步骤生成的多余前转件（当前流水线按实际导入生成），**没证据前不下结论**：
   下一步在同一棵 `work/` 上连跑两次 `build dist` 比对两次的树；若一致，差异就来自机器的依赖图而不是我们的步骤顺序。
   「安装包 → 装出来能运行的应用」这条链在 Windows 11 上成立；Windows 7 上是否成立仍只能等真机，
   但真机要跑的内容现在更完整了（`probe.cmd` 多了 `terminal` 步骤，且 hostprobe 会挑最新/已核对的那份安装包）。
4. CI 侧的真相（我之前写过「CI 已把整套门禁跑绿」，那句当时**不成立**，在此撤回；现在成立，并且是把 transcript 下载下来核对过的）：
   run **`50893325430`（headSha d094117）全绿**：`series` success，`app` success。它的 `build the installer` 内部顺序是
   `build:renderer` → `dist:prebuilt-renderer` → **`package check`：the shipped artifact is what we say it is** →
   `win7 imports` → **`win7 depends`：260 binary(ies), 0 failing（这次用的是真分析器——`vendor fetch` 已前置）** →
   **两条 `win7 graph` 链：0 unresolved** → **`win7-runcheck: 4/4 image(s) load and run`** →
   **`check-bundle: 4 rule(s), 0 did not fire`**。之前那次「绿」是假的：配方在内部 `win7 depends` 处 exit 1，
   而 `exit "${PIPESTATUS[0]}"` 在 PowerShell 下展开成空串把失败吞掉了；修法是 `vendor fetch` 前置 + `shell: bash` +
   删掉与配方重复的独立 `win7 depends`。发布步骤此前两次失败也都是我方的写法问题（bash 的 `VERSION=$(…)`；产物只从 `dist/` 找）。
   **09:0x 时挂在 v0.1.0 的是 CI 那次构建的产物**（151,187,685 字节，已被 10:2x 的修正构建取代，见 1be 节）：`sha256:3a4400e00eaf16a52ab16aeaf36962e9ebfc469acc3db4f248c60c07d9ea24cc`，
   `state=uploaded`（它在自己那次构建上通过了上面所有门禁，包括 content 与 runcheck）。
   它与工作站那份大小不同（+2.5 MB），原因未查——要测**发出去的这一份**时应先把它取回本机（`gh run download 50893325430 -n win7-installer`
   或 release 资产），而不是用本地那份代替；这条已写进下一步。
5. 去商业化：`telemetry` 面按实测落点接线（desktop 主进程 + kap-server 两条 cloud appender 都被替换，
   且已由 `package-check` 在发布字节里证明），`config/edition-surface.json` 里 implemented 的有
   `plan-usage-quota`、`upgrade-prompts`、`commercial-branding`、`auto-update-channel`、`telemetry`；
   `account-oauth`、`business-membership`、`feedback-survey`、`remote-control` **仍是 declared**（未接线）。

## 上一版结论（2026-12-22 02:1x，被上面取代；表格里的「旧包」指 02:1x 之前的构建）


**还没有「在 Windows 7 上可用」的结论。** 有结论的是这些：

| 命题 | 状态 |
| --- | --- |
| 安装包能装进 Win7（NSIS 静默安装） | **真机已验证**（旧包，`installer_exit=0`） |
| 兼容层在 Win7 上工作（api-set 按路径解析、地址等待与单调时钟语义） | **真机已验证**（旧包，`kit-smoke`/`win7-exitcode` PASS） |
| 内置 shell 的辅助工具在 Win7 上可用（ls/grep/sed/tar/which/cygpath/cat） | **真机已验证**（旧包） |
| 内置 shell 的 `bash.exe` 在 Win7 上可用 | **未复测**：当时是 0xC0000139（缺三个原语）。现在这两条描述符改归属到 kit 并由生成的前转件补足；构建主机上 bash 真的运行（`win7 runcheck` PASS） |
| 应用在 Win7 上能启动 | **未复测**：当时是 0xC0000005。见下方撤回说明；构建主机上现在能启动并保持运行 |
| 导入链在 Win7 上可满足 | **静态已证**：`win7 graph`（主门禁，含前转件跟踪）对主程序与 shell 两条链、不带任何豁免 → 0 unresolved；`win7 depends` 258 个 0 failing |

**撤回的判断**：本文 2026-12-21 那次写的「因此当前结论：Electron 45（Chromium 14x）在 Windows 7 上不能运行」
不成立，不能作为依据。那时用的包带两处我们自己的缺陷：(1) 导入改写会搬动 ImportAddressTable（改变调用点够到的函数），
(2) kit 的实现会在新系统上顶替系统实现。两处都已修，并在构建主机上给出对照实验：只前转不实现的模块 → 主程序正常启动；
当前完整流水线 → `win7 runcheck` 2/2。所以 ADR-0004 的第 1 档**没有被证伪**，也没被证实 —— 需要真机复测现在的包。

阻塞项：真机（192.168.0.107）当时关机。开机后 `make win7-hostprobe` 会跑 shell/start/launch/events/collect
（含 WER LocalDumps、故障模块与 dump 列表），结果写进本文件的新小节。

---


由 `make win7-hostprobe`（`tests/smoke/win7/probe.cmd`）采集，原始输出在 `reports/manual/win7-hostprobe-*.md`。

## 通过的

| 检查 | 结果 |
| --- | --- |
| NSIS 安装包在 Win7 上静默安装 | `installer_exit=0`，文件落在 `%LOCALAPPDATA%\Programs\KimiCodeCommunity\` |
| 兼容层随包安装 | `win7fixups.dll`、`api-ms-win-core-synch-l1-2-0.dll`、`bcryptprimitives.dll` 与 exe 同目录 |
| **前转件机制在 Win7 上成立** | `win7-exitcode`/`kit-smoke` 在真机 `PASS`：按路径加载 `api-ms-win-core-synch-l1-2-0.dll` → 转发进 `win7fixups.dll`；`WaitOnAddress` 超时/唤醒语义、单调时钟正确 |
| 镜像能被加载 | 早期为 `ERROR_BAD_EXE_FORMAT (193)`：PE 头部记录子系统下限 10.0。`tools/win7/subsystem.mjs` 把包内 16 个镜像的下限降到 6.1 后，193 消失 |
| 导入可满足 | 之后是 `STATUS_ENTRYPOINT_NOT_FOUND (0xC0000139)`。以真实 Win7 导出表比对，主程序静态导入 13 个 Win7 没有的 kernel32 函数；`tools/win7/shimimports.mjs` 把这些导入移到 `win7fixups.dll` 并实现之，139 消失 |
| 静态门禁 | `win7 imports`（251 个镜像）：需要兼容层补 0；`win7 depends`（253 个二进制）：0 failing |

## 失败

- 主进程启动后 **崩溃：`0xC0000005`（访问违例）**，发生在我们的 JS 与 Electron/Chromium 日志初始化之前：
  `%USERPROFILE%\.kimi-code-community` 与 `%APPDATA%\KimiCodeCommunity`（含 `--enable-logging` 的 `chrome_debug.log`）都没有创建，
  也没有 Windows 7 事件日志条目可取（WER 未落地）。
- 因此当前结论：**Electron 45（Chromium 14x）在 Windows 7 上不能运行**。加载、链接、身份、兼容层都通了，
  崩溃在 Chromium 原生启动路径内部。

## 按 ADR-0004 阶梯的下一步

第 1 档（Electron 45 + 内置兼容层）到此为止：它解决的是**加载与导入**问题，无法解决 Chromium 自身不再支持
Win7 的运行时事实。下一步按阶梯进入第 3 档：以 `electron@22`（Chromium 108，最后官方支持 Win7 的版本）作为
独立 target 构建。本项目的结构支持这件事：

- 所有补丁都落在构建配置与身份接缝上，没有一条依赖 Electron 版本号；
- `config/build.json` 增加一条配方 + 一条 `10-win7` 补丁即可切换运行时；
- 兼容层、前转件、导入重写、能力门控（ConPTY/GPU/DWM）在两种运行时下都需要，且不冲突。

第 2 档（只重编译个别关键 DLL）暂缓：崩溃点在主程序自身的启动路径，不属于个别辅助 DLL。


## 更新 2026-12-22 01:05（同一台 Win7；关机前的测量 + 构建主机上的复现）

加载与链接层已经收口：安装包能装；兼容层在真机被验证（api-set 前转件按路径解析、等待与单调时钟语义正确）；
应用镜像的 13 个 kernel32 导入已迁到 `win7fixups.dll`；`win7 graph` 对 `KimiCodeCommunity.exe` 这条链 0 unresolved；
`win7 imports` 无未覆盖项。

仍未解决的两件事，性质都是**运行时行为**，不再是「找不到符号」：

1. 内置 shell：`msys-2.0.dll` 需要 `ntdll!RtlWaitOnAddress`、`ntdll!RtlWakeAddressSingle`、
   `kernel32!PrefetchVirtualMemory`（`GetSystemTimePreciseAsFileTime` 已由原位改名解决）。
   实现我们有，缺的是**放置**：该镜像的 `.idata` 只有约 1.5 KB 空位，改写需要约 6.5 KB；
   追加新节会让 Cygwin 派生 DLL 在加载阶段就被拒绝（已在构建主机复现：bash 返回 127），
   延长最后一个节能加载、但改写后的导入目录我们的读取器读不回来 ⇒ 未验证，因此两条路径都被降级为
   `--allow-unsafe-placement` 显式开关后的行为，不进入默认构建。
   三条缺口登记在 `config/win7-known-open.json`，门禁打印 `KNOWN OPEN` 而不是掩盖它们。
   不降版本的出路：从上游源码构建 `msys2-runtime`（源码包已下载并校验：`msys2-runtime-3.6.11-4.src.tar.zst`
   的 sha256 与上游 lock 中的 `sourceSha256` 一致；包内是 cygwin 源码 + msys2 的补丁序列），
   给这几处 Win8+ 原语加 Windows 7 回退。
2. 应用：加载后 0xC0000005，且没有任何日志（我们的 JS 未执行到）。需要 crash dump 才能定位；
   在此之前 release 能声明的只是**未复测** —— 既不能说可用，也不能说不可用。（这一节后来被 §1f-§1n 取代：那两条缺口都找到了我们自己的原因并已修复；见下面的复现小节。）

对工具的一条正确理解（避免误读证据）：`YY.Depends.Analyzer /IgnoreReady` 会跳过「YY-Thunks 已有桩」的 API，
而那正是我们自己提供的那些，所以它报 0 failing 不代表没有问题；去掉该参数时它与 `win7 graph` 一致
（列出同样 4 项，并标注 `YY-Thunks Ready: Yes` — 只表示有桩，不表示 Win7 支持）。
**主门禁是 `win7 graph`**，`make gate` 只是第二意见。

## 更新 2026-12-22 02:0x（干净重建的完整包；构建主机上的结果，真机未复测）

一次不带实验改动的完整 `build package`（用 §1j 的 `KIMI_WIN7_ELECTRON_DIST` 逃生口，因为这台机器到
GitHub release-asset 主机不通）跑完并 **exit=0**。产物：
`work/apps/desktop/dist-app/kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe`
（148,632,991 字节，2026-12-22 01:59）。**注意：这一节及之后的 03:3x 小节记录的是已被替换的构建；那份包里没有 renderer（见顶部 04:1x 结论）。** 同一棵解包树上：

| 门禁 | 结果 |
| --- | --- |
| `win7 imports`（包内全部 PE） | 未覆盖 0；无 UCRT 导入者（计数按机器不同：本地 249/2868，CI 251/3404；权威值在 `reports/win7-imports.json`） |
| `win7 depends`（YY.Depends 第二意见） | 258 个二进制，0 failing |
| `win7 graph --known-open false` · `KimiCodeCommunity.exe` | **0 unresolved** |
| `win7 graph --known-open false` · `resources/windows-bash/usr/bin/bash.exe` | **0 unresolved** |
| `win7 runcheck`（真的启动被改写的镜像，中性目录） | **2/2**：bash 输出并执行命令；主程序存活并写出自己的 `[launch]` 日志 |
| `kit smoke`（两种模式：强制仿真 / 默认） | 都 exit=0 |

`config/win7-known-open.json` 因此清空（删除三条需要证据，不是希望：证据就是上面两行 0 unresolved 与 2/2）。

这一轮修掉的实际缺陷（都写了测试/门禁）：
1. 导入改写策略会搬动 ImportAddressTable ⇒ 调用点够到别的函数。改成整条描述符改归属 + 生成转发导出。
2. 名字字符串落在 `.rdata` 的「洞」里 ⇒ 主程序停在断点。改成只占用它**从未被映射**的节尾。
3. kit 只铺在应用根目录 ⇒ 换当前目录后 shell 找不到 `win7fixups.dll`。改成同时铺进 shell 的 bin 目录。
4. kit 的实现会在新系统上遮蔽系统 API ⇒ 主程序启动即断点。改成「系统有就用系统的」，并让冒烟测试两种模式都跑。

仍未验证（不能声称）：真机 Windows 7 上 `probe.cmd shell` 与应用启动/日志。上面全部是构建主机（Windows 11）
的结论；真机那台机器当时关机。判定工具已就绪：`make win7-hostprobe`（含 shell 步骤、WER LocalDumps、
故障模块与 dump 列表）。

## 复现 2026-12-22 02:3x（含 `00-edition/0004` 自动更新守卫的完整包）

同一台构建主机，另一次完整 `build package`（exit=0，280s）。解包树上再跑一遍，结果与上一节一致：

| 门禁 | 结果 |
| --- | --- |
| `win7 graph` · `KimiCodeCommunity.exe` | 0 unresolved（2 个镜像可达） |
| `win7 graph` · `resources/windows-bash/usr/bin/bash.exe` | 0 unresolved（3 个镜像可达） |
| `win7 runcheck` | 2/2：主程序 12 秒保持运行并写出自己的 `[launch]` 日志；bash 从中性目录执行命令 |
| `edition check-bundle` | 2/2 条 alias 规则在真实构建里生效 |

这一版还去掉了「从官方渠道自动更新 ⇒ 会把社区版换成官方版」的行为（`00-edition/0004`）。
仍未观察：真机 Windows 7 上 bash 与应用的实际运行，以及自动更新在真机上确实不再发生。

## 复现 2026-12-22 02:5x（含 `20-build/0006`：包里不再有商业更新渠道）

同一条流水线再一次 exit=0：两条 `win7 graph` 链 0 unresolved、`win7 runcheck` 2/2（主程序 alive + `[launch]` 日志；
bash 从中性目录执行命令）。新增的直接证据：`work/apps/desktop/dist-app/win-unpacked/resources/app-update.yml`
**不存在**（前一次尝试把它留在包里，因为对象字面量里后面的 `publish:` 键覆盖了前面的 spread —— 构建全绿但产物不对，
只有检查产物才会发现；补丁说明记了这个坑）。全仓 grep 确认除 electron-updater 自己外没有代码读这个文件。
真机仍未复测（目标机关机）。
## 发布物完整性（2026-12-22 03:3x）

- v0.1.0 的资产与本地构建**逐字节一致**：GitHub 报告的 asset digest 与本地文件的 sha256 相同,
  （`sha256:2b9e5ff10fba0778e6f855e2868d7d58ec35353ec4fe9e2873a003b08a8fab49`，148,632,806 字节，state=uploaded）。,
  该检查现在由 `release upload` 自己执行（size + state + digest），重跑同一条命令即为一次完整性核验。,
- 对该资产对应的解包树再次复核：两条 `win7 graph` 链 0 unresolved（`--known-open false`）、`win7 runcheck` 2/2。


## 复现性实测（2026-12-22 06:4x，同一台机器、同一棵 `work/`，连跑两次完整 `build dist`）

方法：`node tools/cli.mjs package manifest write --out .cache/manifests/{a,b}.json`（对
`work/apps/desktop/dist-app/win-unpacked` 逐文件记 path/size/sha256），再
`package manifest compare --a … --b …`。两次构建都是 exit=0 且各自跑完整套门禁。

结果：**两份清单各有 7256 个文件，只有 4 项不同**：

| 项 | 事实 |
| --- | --- |
| `resources/desktop-dist/assets/main-DVdnROBD.js` → `main-FDzokoj8.js` | 只在 A / 只在 B，大小完全相同（2,173,336 B）：内容哈希进了文件名 |
| `resources/desktop-dist/index.html` | 大小相同、字节不同（它引用上面那个 chunk 名） |
| `resources/screenshot-window-list/screenshot-window-list.exe` | 大小相同、字节不同（MSVC 会把 TimeDateStamp / PDB GUID 写进 PE） |

**能下的结论**：文件**集合**与所有我们生成的东西（PE 改写、`win7fixups.dll`、api-set 前转件、内置 shell 的文件树）
在两次之间逐字节一致 ⇒ 本项目的步骤不引入不确定性；差异只来自编译器/打包器内嵌的时间戳，属正常且不影响门禁。

**还不能下的结论**：之前观察到 CI 那份比本地多 76 个 `app.asar.unpacked` 文件（+15.6 MB）。这**不能**用「配方不确定」解释
（刚证明它是确定的），只能是两台机器安装的依赖不同。为了把它变成可核对的事，CI 现在把
`reports/package-manifest.json` 作为 artifact 发布（`.github/workflows/ci.yml` 的 `fingerprint the packaged tree` 步骤）：
下一次 CI 绿之后，把它的清单与本地这份对照，就有文件级答案，而不是猜测。


## CI 与本机两个包的差异，落到文件名（2026-12-22 08:0x）

CI run **`50901217155` 全绿**（第二次全绿，且这条在配方内跑了 `package install-check`，并发布
`reports/package-manifest.json`）。用它发布的清单与本机清单对照（`package manifest compare`）：
**本机 7256 个文件，CI 7332 个：只有 7 项在本地、83 项只在 CI、19 项内容不同。**

只在 CI（即那 +76 文件 / +15.6 MB 的来源，全部指向同一件事——**CI 上有 C++ 工具链，node-pty 是源码编译的**）：

```
node-pty/build/Release/conpty.node  conpty_console_list.node  pty.node …
node-pty/build/Release/*.iobj *.ipdb *.exp *.lib   ← MSVC 中间产物也被打进包（.iobj 1.98 MB、.ipdb 0.84 MB）
node-pty/bin/win32-x64-150/node-pty.node            ← 按 Node ABI 版本号再存一份
```
而本机的 node-pty 走的是上游发好的 **prebuild**（`prebuilds/win32-x64/`），所以没有 `build/Release/` 这一整套。

只在本地：`api-ms-win-core-synch-l1-2-0.dll`、`bcryptprimitives.dll`（根目录与 `resources/windows-bash/usr/bin/` 各一份）、
`resources/default_app.asar`、`version`。前两者是我们生成的整-DLL 前转件；**它们为什么只在本地出现，这次没查到原因**
——这个问题现在有了实质答案的一半：**当前树里没有任何镜像引用这两个模块名**。证据是两条正式的：
`win7 imports` 现在会输出「哪个文件要求哪个 Win7 缺少的模块」（`absentImporters`，我给它加了归因），跑完整棵树
**没有任何一条归因指向它们**；`reports/win7-shimimports.json`（被改归属的描述符清单）里也**没有**它们。
所以它们不是当前流水线的产物，而是本地 `win-unpacked` 里残留的旧文件 —— 这也说明一件事：
`win-unpacked` 会被反复读写，**门禁结论只应对一次全新构建的树成立**（CI 那份就是：它没有这两个文件，且全套门禁绿）。
另一半（`default_app.asar` / `version` 为什么只在本地）仍未查；不影响发布物，但下次做完整对照时应从一次干净构建开始，
避免把残留当成差异。

内容不同的 19 项主要是 renderer chunk 的哈希名与其引用（同尺寸）、以及几个 native 二进制的 PE 时间戳。

**能下的结论**：本项目的生成物（改写过导入表的 PE、`win7fixups.dll`、内置 shell）在同机上逐字节确定；
两个机器的**文件集合**差异来自「构建机是否编译原生插件」这个外部因素，不是流水线的随机性。
**因此真机要测的对象必须是 CI 发布的那一份**（用户装到的就是它：它带的是源码编译的 node-pty）。
**还不能下的结论**：本地为何多两个 api-set 前转件、CI 少 `default_app.asar`/`version` 的原因；以及这些差异是否会影响 Win7 行为
（两棵树各自都通过了 `imports/depends/graph/runcheck`，所以没有已知故障）。下一步若要查，从 `win7 imports` 的报告入手。


## 撤回一条因果判断（2026-12-22 09:0x）：`extraFiles` 不是那两个前转件出现的原因

上一轮我写：本地多出 `api-ms-win-core-synch-l1-2-0.dll` / `bcryptprimitives.dll` 是因为 20-build/0001 的
打包前整份拷贝（`extraFiles`）。**做了对照实验后这个因果不成立**：

- 去掉那行拷贝（新补丁 `20-build/0007`）之后再跑一次完整 `build dist`：三份清单（改动前两次 a/b、改动后 c）
  **文件数完全相同（7256）**，四个前转件路径也**一模一样**（应用根 + `resources/windows-bash/usr/bin/`）。
- 所有门禁保持绿：`package check`（两次，含对装出来的树）、`win7 imports/depends`、**两条 `win7 graph` 链 0 unresolved**、
  `win7-runcheck: 5/5`、`check-bundle: 4 rule(s), 0 did not fire`。

所以：这些文件是 **afterPack 那条按事实铺放的规则**放的（不是我先前指的那条）；`extraFiles` 只是**重复**机制，
删掉它是去掉一个维护陷阱（两个机制写同一个目录），效果上是中性的——这一点现在有三次构建的清单为证。

**仍然开着的真问题**：为什么 CI 那份包里没有这两个文件。答案只能在 afterPack 决定铺放什么的那段逻辑里
（它按 `--scan appOutDir` 生成 kit）；两台机器的 appOutDir 内容确实不同（node-pty 一边是源码编译、一边是 prebuild），
这可能是入口，但**没有证据前不下结论**。下一步若要查：给 afterPack 的铺放集合加一条日志（它已经有
`win7 kit re-staged from the packaged import tables: N file(s)`，把 N 与文件名写进 reports/），下一次 CI 与本地各跑一次就能直接比对。


## 找到了：本地多出的前转件来自 `kit build` 的「替身扫描」（2026-12-22 09:3x）

跑 `build package` 时它**失败**了，日志把机制直接说出来：

```
--- [.] node tools/cli.mjs kit build
no dist/win-unpacked yet; pre-scanning the host Node runtime (C:\Program Files\nodejs) as a stand-in
scanned C:\Program Files\nodejs (1 PE file(s))
UNCOVERED: EventSetInformation — add a row to config/win7-missing.json and implement it
generated api-ms-win-core-synch-l1-2-0.def → api-ms-win-core-synch-l1-2-0.dll (3 forwarders)
building win7fixups.dll with x86_64-w64-mingw32-gcc
```

两件事同时得到解释：

1. **本地包里的 `api-ms-win-core-synch-l1-2-0.dll` 是扫描「本机 node.exe」造出来的**——打包前的 `kit build` 没有 `win-unpacked` 可扫，
   就退化成扫一个**不随包发布的替身**。CI 那台机器上那个扫描没有产出这两份前转件，所以它的包里没有。
   也就是说：这不是「哪台机器的依赖不同」，而是**我们把一个非事实输入的东西放进了包里**。
2. 同一条路径还会**误伤构建**：`EventSetInformation` 是本机 node.exe 的导入，不是包里任何镜像的导入，
   却把配方第一步判为失败（`UNCOVERED …` ⇒ exit 1）。CI 上没触发，只是因为那台机器上那个文件不存在/不同。

**应当做的修法**（下一步，不在本轮改）：打包前的 `kit build` 不再用替身决定生成物——把它降级为
「只检查、不产出」（或彻底由 afterPack 那一次扫描产出，反正 20-build/0004 已经按包内事实重建），
并把「扫描对象不是发布物」这一状态写进日志与退出码语义。这样：
包里只有按事实生成的前转件；两台机器的包内容应当一致；配方不会因宿主 node 的版本而红。

判据影响：这不是产品缺陷（多出的文件无人引用，门禁全绿；缺它的 CI 包也全绿），
但它是**可复现性与「按事实生成」原则的违背**，属于本项目要吸收的缺口。

## CI 与本机包内容的最终对照（run `50914129765` 全绿，第三次）
修掉「替身扫描」之后再比：**那 4 个凭宿主生成的文件在两边都不再出现**（本地清单从 7256 → 7252，CI 侧本来也没有）。剩下的差异全部可归因于构建环境本身：
- 只在 CI（83 个）：`node-pty/build/Release/*`（含 MSVC 中间产物 `.iobj`/`.ipdb`）与 `node-pty/bin/win32-x64-150/` —— runner 上有 C++ 工具链，node-pty 是**源码编译**的；本机走上游 prebuild。
- 只在本地（3 个）：`resources/default_app.asar`、`version`（Electron 自带文件，两边打包器行为不同）、以及一个 renderer chunk 的哈希名。
⇒ 「按事实生成」这条现在成立：包里没有任何由非事实输入产生的东西；跨机器差异是**工具链有无**，不是流水线的随机性，也不是我们造出来的文件。判据 (1) 与整套门禁在这条 CI run 上再次全部成立（含配方内的 `package install-check`）。


## 真机 Win7 SP1 x64（6.1.7601）实测 — 2026-12-22 08:49–08:56

对象：挂在 v0.1.0 的**发布资产**（下载后校验 sha256 `839d409686b104d1b3635abc391f9cb8ce4c7df1a65cb6ae172700d440d3ab2e`，与 GitHub 报告的 asset digest 相同），
由 `make win7-hostprobe` 安装并探测；原始记录在 `reports/manual/win7-hostprobe-2026-12-22T00-49-10Z.md`。

### 成立

- **安装**：`installer_exit=0`，装到 `%LOCALAPPDATA%\Programs\KimiCodeCommunity\`，exe 与 `win7fixups.dll` 都在位。
- **兼容层本身在 Win7 上正确**：`PASS kit-smoke: win7fixups 语义正确（地址等待超时+唤醒、单调时钟）`，`kit_smoke_exit=0`。
- **内置 POSIX shell 在 Win7 上可用**（判据 (2) 的 shell 部分）：`GNU bash, version 5.3.20(2)-release (x86_64-pc-cygwin)`；
  `bash -lc` 输出 `SHELL_OK` / `Windows_NT 6.1 x86_64` / `PWD_OK`；`ls grep sed tar which cygpath cat` 全部 ok。
  ⇒ 之前在真机上观测到的 `0xC0000139`（缺三个原语）不再出现：这条链由「描述符改归属 + 生成的前转导出」承担，而不是降级 runtime。
- **上游那个包列表缺口是被我们真正修好的（A/B 对照在真机做）**：
  - 有我们补进去的 `msys-z.dll`：`dumper.exe` 加载并打印 `Usage: dumper [OPTION] FILENAME WIN32PID`（exit=1 = 无参数的用法输出）。
  - 把它临时改名移走：`dumper.exe` 退出码 `-1073741515` = **0xC0000135 STATUS_DLL_NOT_FOUND**。
  - 恢复后两份模块（`msys-z.dll`、`msys-zstd-1.dll`）都在。
  ⇒ 结论要精确：这个 bug **不是** win7fixups 兼容层解决的，而是由另一条机制解决 —— 把上游 `windows-bash-packages.lock.json` 缺的 MSYS2 模块补进内置 shell（`20-build/0004` + `windows-bash deps`，sha256 钉住）。两者是不同的缺口类型：一个是「少文件」，一个是「少 Win32 原语」。

### 不成立 / 未解决（新发现，按事实列）

- **终端探针在真机失败**：`terminal probe exit=-2147483645`、`native addon probe exit=-2147483645`，即 **0x80000003 STATUS_BREAKPOINT**。
  同一个动作在 Windows 11 上通过（`TERM_OK`/`NATIVE_OK 3/8`），而 `winpty-agent --version` 在真机正常输出 `winpty version 0.4.4-dev`。
  所以已知事实是：**用包内 exe 以 `ELECTRON_RUN_AS_NODE=1` 在 Win7 下跑不通**，而终端的 winpty 辅助程序本身能起来。
  这两者之间是哪一环（GUI 子系统镜像在无控制台会话里被调试断点拦下？还是 .node 加载路径？）尚未定位，不做猜测性结论。
  下一步取证：把同一命令换成 `winpty`/带控制台的方式再跑一次，并把 WER 与退出码记进报告；必要时用 `win7 inspect` 对比两个退出码出现的位置。
- **判据 (3) 仍未成立**：`[start]` 与 `[launch]` 两节没有任何进程证据（`INFO: No tasks are running…`，没有 renderer/gpu 子进程，也没有 `[launch]` 日志行）。
  同时 `[events]`/`[collect]` 这次没有跑到（一次交互被中断）。⇒ 现在只能说「安装+shell+兼容层在真机成立」，
  **应用能否在真机启动写日志仍未测到**，README/verdict 里那一行保持未复测。

### 本轮顺手修掉的探针缺陷

`probe.cmd` 里 `>/dev/null` 在 cmd 下不是空设备，导致真机报告里出现 7 行 `The system cannot find the path specified.`
（工具检查本身仍正确打印 `ok`）。已改为 `>nul 2>&1`。


## 判据 (3) 的真机证据：崩溃点**已定位**（不是「未测量的 0xC0000005」）

在同一次真机运行里补跑了 `start`/`launch`/`events`/`collect`（`hostprobe run --step …`），并读了 Windows 错误报告：

| 事实 | 值 |
| --- | --- |
| 事件类型 | `APPCRASH`，`KimiCodeCommunity.exe` 1.7.1.0（timestamp `0x6adbbec3`） |
| **故障模块** | `KimiCodeCommunity.exe` **自身**（不是任何 DLL） |
| **异常代码** | `Sig[6]=80000003` = **STATUS_BREAKPOINT**（不是 0xC0000005） |
| **异常偏移** | `Sig[7]=000000000002e795` |
| 该偏移处的字节 | `0f 85 54 ff ff ff` `cc` `0f 0b …` → 条件跳转之后一条 **`int3`**，紧跟 `ud2` |
| 有没有写出任何东西 | **没有**：`%APPDATA%\KimiCodeCommunity` 与 `~/.kimi-code-community` 都不存在（无 chrome_debug.log、无 `[launch]` 日志） |
| 复现性 | WER 里同一签名 `9e401cd2…ec2a742` 的报告大量出现 ⇒ 每次都在同一处停住，稳定可复现 |

**能下的结论**：这是**二进制自己故意设的陷阱**（`int3`/`ud2` 是断言/`IMMEDIATE_CRASH` 的编译产物，不是内存访问违例），发生在**任何 JS 与 Chromium 日志初始化之前**。
因此可以排除一类猜测：不是我们改写了导入表或子系统下限造成的（那条链有独立证据：`win7 graph` 两条链 0 unresolved、`win7 depends` 0 failing、同一个包里的 `bash.exe`/`winpty-agent.exe` 在真机能跑、`kit-smoke` 在真机 PASS）。

**还不能下的结论（写清楚）**：这条断言具体在检查什么。要把归因坐实到「Electron/Chromium 45 对 Windows 7 的支持本身」而不是我们的补丁，需要下面任一条证据：

1. 原始 Electron 45 的 `electron.exe`（未改名、未改写 PE）在同一台机器上是否在同一个 RVA 停住；
2. `win7 inspect` 对该 exe 在 0x2e795 附近的反汇编上下文（它前面那次条件跳转的来源）。

本次尝试把 `.cache/electron-dist` 拷到真机失败（宿主 ssh 服务没有 sftp/scp 子系统，`scp -r` 连接被关闭），需要换 `probe.cmd` 用的那条传输通道再试。

对目标的影响：判据 (3) 从「未测量的 0xC0000005」前进到「已定位为 0x80000003 的启动期断言陷阱，且在 JS 之前」，但**尚未**「能启动并写日志」。修复路线要在归因确定之后选择（兼容层补原语 / 内部降级 / 上游源码补丁 / 必要时从上游源码构建），不能凭猜测动版本。

### 归因实验（原始 Electron 45 在同一台真机上）— 目前**不确定**，如实记录

把 `.cache/electron-dist` 里的原始 `electron.exe` 与配套文件传到真机（`scp -O` 单文件可以，目录不行——那台 sshd 没有 sftp 子系统），然后跑：

- `ELECTRON_RUN_AS_NODE=1 … -p process.versions.electron`：没有任何输出，进程随后不在任务列表里；没有为 `electron.exe` 生成 WER 报告（与应用 `KimiCodeCommunity.exe` 的 `0x80000003` 不同）。-

- 换成不带 `start` 的直接调用时 ssh 挂到超时（GUI 子系统那一路会打开窗口等待）。

结论边界：这条实验**没有**证明原始 Electron 与我们的应用同因或不同因。要做实，需要一个带每条命令超时、把输出与退出码写进文件的探针脚本（当前写法不足以取证）。因此「启动期 int3」这件事已定位到地址与性质；它检查的是什么仍未证明，且不猜。

### 断点处的代码：与上游原始二进制**逐字节相同**，且形状是「动态取到的指针为空」**（本地取证，不需真机）

把真机 WER 给的偏移映射进两个文件比较：

```
stock .cache/electron-dist/electron.exe        file off 187797: 48 89 05 34 6c 85 0e | 48 85 c0 | 0f 85 54 ff ff ff | cc | 0f 0b
ours  .../win-unpacked/KimiCodeCommunity.exe  file off 187797: 完全相同
```

解码：`mov [rip+..], rax` → `test rax,rax` → `jne`（非空就继续）→ **`int3`**。也就是：某处把**一个运行期取得的指针**（调用结果在 rax）写进全局，若为 0 就故意断住。

由此得到三条可检查的结论：
1. 这个 int3 **不是我们的 PE 改写产生的**（同一文件偏移、同一字节；改写只动导入表/节尾字符串，不动这段代码）。
2. 它是**动态解析失败**（`LoadLibrary`/`GetProcAddress` 一类返回 0），不是静态导入缺失——这解释了为什么 `win7 graph`/`win7 depends` 全绿而仍然断在这里：静态链是可满足的，缺的是运行期查找。
3. Windows 7 的 AppCompat 垫片（`__COMPAT_LAYER=Win8RTM`、`WINSRV08R2`）**不改变**这个断（真机三次都是 `0x80000003`），所以不是简单的版本号谎能绕过。

下一步（明确、可执行）：反汇编该点之前 ~64 字节，找出是哪个调用把指针放进 rax（通常会紧跟一个 `call [rip+..]` 取 `GetProcAddress` 与一个名字字符串的地址），拿到名字之后由兼容层实现它 —— 这正是本项目处理「少 Win32 原语」的既有路径，只是这次的缺口是**运行期查找**而不是导入表。
对照实验的缺陷也记下：把原始 `electron.exe` 拷到真机跑 node 模式时**挂住无输出**，但那次拷贝缺了 `locales/` 目录，所以这条对照**不能**用来归因（混淆未排除）；文件本体是完整的（249,798,656 字节与本地一致）。

### 两个被实验否证的假设（这同样是有价值的结果）

1. **「用 AppCompat 垫片把版本谎报成 Win8/2008R2 就能绕过」**：否证。真机上 `__COMPAT_LAYER=Win8RTM`、`WINSRV08R2` 三次运行都仍是 `0x80000003`。
2. **「断点是运行期查找 `bcryptprimitives!ProcessPrng` 失败」**：否证（至少不充分）。我用 MinGW 造了一个 `bcryptprimitives.dll`，导出 `ProcessPrng` 前转到 `win7fixups.ProcessPrng`（PE 里确认：`{"name":"ProcessPrng","forward":{"dll":"win7fixups","symbol":"ProcessPrng"}}`），放到真机的应用目录后重跑：`with_shim_exit=-2147483645`（同一断），随后把该 DLL 删掉、机器不留状态。

所以现在的状态是：**位置确定**（`int3`，与上游原始 `electron.exe` 在同一文件偏移逐字节相同），**性质确定**（对一个运行期取得的指针做非空断），**具体是哪一次查找尚未确定** —— 我用 `lea` 扫描找到的 `"ProcessPrng"` 字符串只是邻近线索，不是证据。要坐实需要正经的反汇编（该块的函数入口 → 找到写入 rax 的调用）。
顺带一个明确的方法教训：静态门禁（`graph`/`depends`）能证明「导入表可满足」，但**不能**证明「运行期 `LoadLibrary`/`GetProcAddress` 的查找会成功」——这两类断口的证据不能互相替代，之前的报告里我隐含地把前者当成了后者的保证。

### 断点处的代码已反汇编（objdump，本地取证）：它是一条明确的运行期查找

```asm
14002e763: lea 0xd9d5df6(%rip),%rcx   ; UTF-16 字符串 = "bcryptprimitives.dll"
14002e76a: call *0x14e63e7b0          ; LoadLibrary(Ex) 之类
14002e770: test %rax,%rax / je 14002e7f4   ; 模块打不开 → 另一条分支
14002e775: lea 0xd9d5e14(%rip),%rdx ; ANSI 字符串 = "ProcessPrng"
14002e77f: call *0x14e63e4a8          ; GetProcAddress
14002e785: mov %rax,[rip+…]           ; 存进全局
14002e78c: test %rax,%rax
14002e78f: jne 14002e6e9
14002e795: int3                       ; ← 真机 WER 报的就是这里
```

也就是说：模块**打开成功**（否则走另一分支），但**函数没取到** ⇒ 断在 int3。
这与我的兼容层事实吻合：`compat/out/win7fixups.dll` 确实导出真正的 `ProcessPrng`（768 个导出里 `{"name":"ProcessPrng","forward":null}`）。

**但真机实验与这个解释冲突，必须记下**：把 `bcryptprimitives.dll`（导出 `ProcessPrng` 前转到 `win7fixups.ProcessPrng`，PE 已确认）放进真机的应用目录后，同一命令仍然 `0x80000003`。
所以「应用目录放一个同名 DLL」不足以让这次查找成功。可检验的解释（尚未验证，按优先级）：
1. 调用用的是 `LoadLibraryEx(..., LOAD_LIBRARY_SEARCH_SYSTEM32)` 一类显式搜索标志 ⇒ 不会搜应用目录；验证办法：把该 DLL 放进 `C:\Windows\System32` 再跑（需要管理员）。
2. 存在**第二个**同样形状的位置（我这次只反汇编了 WER 报的那一处）。
3. 前转的绑定要求 `win7fixups.dll` 已被加载且按名字解析成功；可在真机上把 `ProcessPrng` 改为**直接实现**（不用前转）再试。
结论边界：断点语义已经清楚（运行期 `GetProcAddress` 失败），修复路径也具体了；但**根因还没确定**，(3) 仍未成立。

**假设 (1) 的状态更正（不要误记为已否证）**：把 shim 放进 `C:\Windows\System32` 的测试**没有做成** —— 该账户对 System32 无写权限（`0 file(s) copied`、`Access is denied`），随后的探针仍断是因为什么都没装进去。要验证需要提权（可用我们已经用到的 `schtasks /rl HIGHEST` 路径）。这是下一步，不是结论。


### 三种吸收方式都在真机上试过：都没让断点消失

| 尝试 | 做法 | 真机结果 |
| --- | --- | --- |
| A | 应用目录放 `bcryptprimitives.dll`，导出 `ProcessPrng` 前转到 `win7fixups.ProcessPrng`（前转形状已在 PE 里确认） | 仍 `0x80000003` |
| B | 同上，但改成**自己实现** `ProcessPrng`（MinGW 直接编译，导出表 `forward:null`） | 仍 `0x80000003` |
| C | 改二进制里的**模块名字符串**：`bcryptprimitives.dll`(UTF-16) → `win7fixups.dll`（第一次误写成 ANSI 乱码，已按 UTF-16 重做；原文件备份为 `kcc.bak.exe`） | 仍 `0x80000003`，且 WER 桶签名不变（同一异常码、同一偏移） |

同时确认了两条**排除性事实**：

- Win7 SP1 的 `C:\Windows\System32\bcryptprimitives.dll` **存在**（298,288 字节），只导出 6 个 `Get*Interface`，**没有 `ProcessPrng`**；KnownDLLs 里没有 bcrypt*。
- 我们的 `win7fixups.dll` 确实导出真实的 `ProcessPrng`；`SetDefaultDllDirectories` 在兼容层里是 no-op（不改变搜索顺序）。

断点的代码位置与形状是清楚的（一次模块句柄取得成功 → `GetProcAddress("ProcessPrng")` 返回 0 → `int3`），但**为什么应用目录里的替身没有被采用，尚未确定**：那两处间接调用在文件里指向运行期填充的函数指针（不是 IAT thunk），静态追不下去。

继续推进需要的外部条件（都不在我这侧）：

1. 测试机的**管理员权限**：一是启用 WER `LocalDumps` 取崩溃 dump（`collect` 步骤已实现，但写 HKLM 返回 `Access is denied`），从 dump 里读出那次调用的真实参数；二是把替身放进 `System32` 做对照，同样需要提权。
2. 有 dump 才能选修复路径：上游源码补丁（在 Win7 上退回 `BCryptGenRandom`/`RtlGenRandom`）、我们的 PE 层改写调用点、或从上游源码构建 Electron。

在此之前判据 (3) 保持**未成立**；文档只写做过的实验和它们的否定结果。

### 更正：断点不在「JS 之前」——同一台机器上 `-p 1` 正常退出（exit=0），只有部分表达式路径会断

我前面写「断在任何日志/JS 初始化之前」是**过度推断**：把已还原的正式产物直接跑 `-p 1`（node 模式）返回 0；而 `-e "console.log(...)"`、加载 `.node` 插件、起 pty 的脚本都是 `0x80000003`。
所以事实是：**运行期查找的失败是按调用路径触发的**，不是进程一起来就断。哪些路径触发、哪些不触发，还需要 dump 才能定（缺管理员权限启用 WER LocalDumps）。
另外记录：真机 `D:\Code\kimi-code-win7\` 下我的实验脚本（`attr*.cmd` 等）**尚未清干净**，下次 `probe.cmd cleanup` 要顺手删掉；已还原的部分：`KimiCodeCommunity.exe` 已从 `kcc.bak.exe` 恢复（copy 成功）、应用目录里的替身 DLL 已删除。

### 同机 A/B（两个包，同一台 Win7）：结果不同，说明差异不在 OS 一侧
- 工作站构建（含 `resources/default_app.asar`）：`-e "console.log(...)"` → `0x80000003`。
- CI 发布构建（不含 `default_app.asar`；node-pty 为源码编译）：同一命令 → **exit 3**（也不是 0；同样没有输出）。`-p 1` 则 exit=0。
- 也就是说两种产物在同一条语句上以**不同方式**失败：这排除了「Win7 上所有路径都必然断」的说法，也把范围收紧到**产物差异**（node-pty 是源码编译还是 prebuild、`default_app.asar` 有无、运行期查找的触发路径）。
- 清理：对照安装 `KimiCodeWS` 已卸载并删除，实验脚本与 `ws-installer.exe` 已从真机删除（保留 `installer.exe` 与 `probe.cmd`，那是正常测试资产）。

### 方法更正（重要）：`-e` / `-p` 探针测的是产品不会走的调用方式，它的退出码不能当作终端能力的证据

真机对**发布中的 CI 产物**做了决定性一步：`-e "require(\"fs\").writeFileSync(…)"` → `exit 3` **且文件没有被写出来**；而 `-p 1` 返回 0。也就是说在这个产物里 `-e`/`-p` 根本没有执行脚本（不管具体机制是什么），因此：

- `terminal probe exit=…`、`native addon probe exit=…` 这两条探针的返回值**不能**用来判断「终端能力在 Win7 上是否可用」——它们测的是 node 模式的命令行求值路径，产品的终端路径是主进程里由内嵌 server 加载 node-pty。
- 之前基于这些退出码推出的「0x80000003 是终端问题」属于方法错误（与我早先 OpenConsole 那次同类），已在此更正；`winpty-agent --version` 正常仍是有效事实，但它只证明那个辅助程序能加载。
- 正确的证据路径：在交互会话里**正常启动应用**，看它自己的日志（`[launch]`/terminal 能力），或通过内嵌 server 的接口驱动一次 shell/终端操作。这需要 GUI 会话（`[start]`/`[launch]` 之前没有拿到进程与日志证据），也正是判据 (2) 终端部分与 (3) 需要补的取证。
两条探针先保留（它们对**工作站产物**曾经给出 TERM_OK/NATIVE_OK，说明是产物相关的行为），但在文档里不再被当作 Win7 终端能力的结论。

### 环境状态（真机取证的前置条件）
- `query session`：`console azusa 1 Active` ⇒ 有一个活动的控制台会话（GUI 应用需要它）。
- 但 `tasklist /v /fi "IMAGENAME eq explorer.exe"` 没有返回任何进程，随后一条进程列表命令超时（150s）：桌面 shell 是否在运行**未确认**。
- 结论：判据 (3) 需要的是「在那台机器上有一个正常登录的桌面会话」+（为了 dump）管理员权限。这两条都是环境条件，不是我能从代码侧替代的。

### 更正：「需要管理员权限」这个说法不成立（用户指出后我重查了）

- `whoami /groups` 在同一 ssh 会话里显示：`BUILTIN\Administrators … Enabled by default, Enabled group, Group owner`，以及 `Mandatory Label\High Mandatory Level (S-1-16-12288)` ⇒ **这是一个已启用管理员组、高完整性的令牌**，不是受限令牌。
- 之前两次「Access is denied」（copy/del `C:\Windows\System32\bcryptprimitives.dll`）更合理的解释是**文件正被使用**：我为对照启动过 `--version` 的那次调用挂住并留下了进程。现在已 `taskkill` 掉残留进程，并确认系统文件完好（298,288 字节，无 `.orig` 遗留，实验文件已删）。
- 因此「判据 (3) 需要管理员」这一条**撤回**。真正妨碍取证的是别的：对**正在发布的产物**，`ELECTRON_RUN_AS_NODE=1` 下 `-e`/`-p`/脚本文件都不执行任何东西（exit 3、没有任何副作用；只有 `-p 1` 返回 0），所以基于 node 模式的终端/插件探针在 Win7 上**根本不构成证据**——已把这两条探针在 `config/win7-run-probes.json` 与 `docs/win7-compat.md` 里明确标注为「只在构建主机成立」。
- 剩下的真实前置条件也更正为：需要**桌面会话里的正常启动路径**（应用本身），以及若要做系统级替身对照，需要处理「目标 DLL 已被加载」的问题（不是权限问题）。

### 权限问题的结论（用户质疑后查实）：管理员可用，取证已解锁
- `reg add HKLM\...\Windows Error Reporting\LocalDumps\KimiCodeCommunity.exe`（DumpFolder / DumpType=1 / DumpCount=3）三次都返回 `The operation completed successfully.` ⇒ **不需要额外权限**，我之前那句「需要管理员」是错的，已在仓库里撤回（commit 8b26d38）。
- 打开 LocalDumps 后重跑那两条 node 模式探针：`terminal probe exit=3`、`native addon probe exit=3`，**没有生成 dump**（因为 exit 3 不是崩溃）。同一条探针在更早的机器状态下返回过 `0x80000003`：两种都不是终端能力的证据，而且结果随机器状态变化 ⇒ 更说明它们不能被当作结论。
- 现在有效的取证路径已经打通：应用一旦在桌面会话里崩溃，dump 会落在真机 `D:\Code\kimi-code-win7\dumps`，由 `probe.cmd collect` 列出来。

### 新增按产品路径取证的 `[gui]` 步骤；本轮它的结果说明缺的是可交互桌面
- 已在 `tests/smoke/win7/probe.cmd` 加 `[gui]` 步骤（hostprobe STEPS 也加了）：以用户的方式启动应用（不带 `ELECTRON_RUN_AS_NODE`），等 25 秒，然后检查进程、`--enable-logging` 写的 `chrome_debug.log`、引擎主目录、stdout/stderr、以及 WER dump 目录。这是判据 (3) 的正确取证形式。
- 真机第一次跑它的结果：`processes_alive=0`、`NO chrome_debug.log`、`NO engine home`、无任何输出、无 dump。结合 `ssh` 会话属于服务/非交互窗口站这一事实，这**不能**读成「应用崩溃」，只能读成「我的自动化没有可交互桌面可用」。
- 因此 (3) 的下一步是环境条件：需要那台 Win7 上有一个**已登录、有桌面（explorer 运行）的会话**；`query session` 显示 console 会话存在，但 `explorer.exe` 查询没有返回。之前我说「需要管理员权限」是错的（已撤回）：HKLM 写入成功、管理员组启用。

### 一条会改变解释的事实：我最早那次 `hostprobe` 其实**跑了一个小时才被超时终止**
后台任务 `bash-h3jmhjf0` 现在回报 `timed_out`（3599s）。也就是说在我做 A/B、C/D 各种对照的整个时间段里，机器上**一直有一个未结束的探测进程**（它停在 `fingerprint`/`events`/`collect` 附近）。
影响：
- 它足以解释我之前观察到的「同一条命令在不同时刻给出不同退出码」（`0x80000003` vs `exit 3`）与「System32 的 DLL 占用/拒绝访问」——**宿主状态在我实验期间并不稳定**。
- 因此那些对照结论要降级为「在污染的宿主状态下得到的观察」；ADR-0008 里的观测事实（WER 报告、字节与上游一致、反汇编形状）不依赖这段状态，仍然成立。
- 方法修正：`hostprobe` 必须**串行、且一次只跑一个**；结束时要确认远端没有残留进程（`tasklist` 检查 + `taskkill`），否则后续对照不可信。已把这一点写进 ADR 的证据边界。

### 关键更正：产品路径与 node 模式是**两种不同**的失败
真机现在有可交互桌面（`console azusa Active` + `explorer.exe` 在运行）。前台直接启动发布产物：`app_exit=3`，加 `--no-sandbox` 仍是 3；没有任何日志、没有引擎主目录、没有输出、也没有 WER dump。
⇒ 判据 (3) 要解释的是「**在日志初始化之前静默退出 3**」；我之前追踪的 `0x80000003` int3（ProcessPrng 查找失败）只出现在 `ELECTRON_RUN_AS_NODE` 求值路径里，两者不是一回事。ADR-0008 已按这条更正改写。


### 新的待查项（可能是产品能力问题，而不是实验脚手架）

真机上按产品使用 shell 的方式调用工具（`bash -lc "... tar -czf ... && tar -xzf ... && unzip -o ..."`）：
**没有任何输出，`bash.exe` 返回 3**。同一条通道此前跑 `echo SHELL_OK; uname -srm` 与单独的 `tar --version` 都正常
（`[shell]` 步骤里 7 个工具都是 ok）。

两种可能，都需要单独验证，现在不下结论：

1. `&&` 组合与重定向在 cmd → bash 的引号层里被破坏（我的调用方式问题）。
2. `tar` 的 gzip 路径或 `unzip` 在 Win7 上确实不可用（产品能力问题，会影响判据 (2) 里「文件/shell 工具可用」的完整含义）。

判别方法（下一步）：把同样的命令写进一个 `.sh` 文件推到真机，用 `bash script.sh` 跑，绕开 cmd 的引号层；
再单独跑 `gzip --version` 与 `tar -czf`（不组合）看是否成功。做完才知道 (2) 是否完整。


## 重要撤回：上一轮的「exit 3」系列结论是**测量前提失效**造成的，不是产品行为

查证过程：为跑 shell 工具的判别实验，先检查环境，发现真机上
`…\Programs\KimiCodeCommunity\resources\windows-bash\usr\bin\bash.exe` → **不存在**，
整个安装目录 `DIR_GONE`。也就是说在我做这些实验的时候，**应用已经不在这台机器上了**：

- `[gui]` 正常启动 → `app_exit=3`
- `KimiCodeCommunity.exe <mini 应用>` → `mini_exit=3`、没有 proved.txt
- `bash -lc "… tar -czf … && unzip -o …"` → `outer_exit=3`、无输出

`cmd` 在找不到可执行路径时给出的就是 **ERRORLEVEL 3 + “The system cannot find the path specified.”**
所以上面这些「exit 3」**全部是「文件不存在」的读数**，不是产品行为。相关结论（包括「运行时层失败」
「shell 工具链可能是产品缺口」两条）都已撤回，对应的待查项也一并作废——它们需要先有一个已安装的应用才能测。

仍然成立的证据（不依赖这段状态）：

- 真机上应用**确实被安装过**（08:49 那次：`installer_exit=0`、exe 与 `win7fixups.dll` 在位）；
- 那次安装之后 `[shell]` 步骤是真实通过的：`bash 5.3.20`、`SHELL_OK`、`Windows_NT 6.1 x86_64`、7 个 helper 工具 ok；
- `[terminal]` 步骤当时返回的是 **0x80000003**（`-2147483645`），这是真实进程状态码，与 cmd 的 3 不同；
- WER 里的 `APPCRASH`（`0x80000003` @ `KimiCodeCommunity.exe+0x2e795`）与该偏移处的字节与上游原始 `electron.exe`
  逐字节相同 —— 都来自那次已安装状态。

方法论（第四次踩到同类问题，规则要写硬）：

1. **任何真机断言之前，先断言前提**：`[pre]` 一步检查 exe / bash / 版本目录是否存在，缺失就整轮判为无效，
   而不是让每个步骤各自产生一个能被误读的数字。
2. 退出码要区分来源：cmd 的 3（找不到路径）≠ 进程状态码（`0x80000003`、`0xC0000135`）。
3. 长时后台实验与手工对照不能并行共用同一台机器（上一轮已经发现一次未结束的 hostprobe 污染了状态）。

当前状态：判据 (2) 的 shell 部分成立；(3) 回到「需要重新安装后按产品路径取证」；ADR-0008 里由我误推的
「运行时层 exit 3」一节也已作废（保留原观测数据与这条撤回，不删除历史）。


### 重新确认（这次前提成立）：产品路径本身就是 0x80000003，不是 exit 3

顺序很重要，先把前提钉住：`probe.cmd pre` → **PRECONDITIONS_OK**（已安装的 exe 与内置 bash 都在），
并且 `[gui]` 步骤也在同一前提下跑过。然后前台直接启动：

```
KimiCodeCommunity.exe --enable-logging     →  foreground_exit = -2147483645 = 0x80000003
25 秒后没有任何进程；没有 chrome_debug.log；没有 %APPDATA%\KimiCodeCommunity
```

⇒ 判据 (3) 的失败模式在产品路径上被复现：**启动后极早停在一个 `int3`（STATUS_BREAKPOINT），在任何日志之前**；
那个地址与上游原始 `electron.exe` 同偏移逐字节相同（ADR-0008 的观测仍然有效）。

同时保留上一条撤回：之前那批 **exit 3** 读数确实是「可执行文件不存在」时 cmd 的返回码，属于无效读数；
本轮的错误在于我自己写的 `:pre` 守卫把 `%INSTALLDIR%` 写成了字面量 `\INSTALLDIR`（我脚本里漏了 `%`），
于是它在应用明明存在时报了 `PRECONDITION_FAILED`。守卫本身也有 bug——修好之后才得到上面的有效结果。
教训：**给前提加检查时，也要检查那个检查**（它对无效路径同样会给出可信的假失败）。

尚未解决：那次运行期查找究竟是什么、以及为什么应用目录里的替身模块不被采用。
这一轮 WER `LocalDumps` 没有为这次停止生成 dump（`dumps` 为空），所以下一步是先把 dump 取到
（`DumpType=2` 完整转储，或确认 LocalDumps 的键名与生效条件），再决定修复路径。


## 假设被否定：把 `bcryptprimitives.dll` 的三处名字全部改指向我们的实现，产品路径仍是 0x80000003

前提已验证（`PRECONDITIONS_OK`，已安装产物在位），实验在真机上做，改的是**安装目录里的可执行文件本身**（先备份、跑完还原）：

| 改动 | 结果 |
| --- | --- |
| 不改动（基线） | `0x80000003` |
| 唯一的 UTF-16 出现处（文件偏移 228604256）→ `win7fixups.dll` | `0x80000003` |
| 两处 ANSI 出现处（233624344、241191523）→ `win7fixups.dll` | `0x80000003` |

（出现次数是用我们自己的 PE 读取在本地数出来的：UTF-16 一处、ANSI 两处。`win7fixups.dll` 确实导出真实的 `ProcessPrng`，且就在同一目录。）

⇒ **「那次运行期查找失败就是启动断的原因」这个假设被否定**。断点处的代码形状（`LoadLibrary` → `GetProcAddress("ProcessPrng")` → 空 → `int3`）是事实，但把它 redirect 掉不改变结果，说明：要么那不是被执行的那一条路径，要么真正为空的是另一个指针。

因此 ADR-0008 的两条候选路径现在都不能选——**缺的是 dump**。下一步（具体）：把 LocalDumps 改成**全局**（`HKLM\SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps` 本身设 `DumpType=2`、`DumpFolder`），再触发一次；此前按 exe 名的子键没有产出任何文件，这也需要顺带查证（是键名不对、还是 WER 被禁用）。

同时保留的方法结论：`call :pre` 这类前提检查必须自己也被验证过（我写的守卫一开始把 `%INSTALLDIR%` 写成了字面量，导致假失败）。


## 又一条否定结果：这条路径**不产生 WER 报告**，所以「拿 dump」这条路要先解决别的问题

把 LocalDumps 改为**全局**（`HKLM\...\Windows Error Reporting\LocalDumps` 的 `DumpFolder / DumpType=2 / DumpCount=3` 都写入成功），
再触发一次产品路径启动：`0x80000003` 依旧，而这次连 `ReportArchive`/`ReportQueue` 里都**没有** `KimiCode*` 的新条目，`dumps` 目录也没有文件。

对比：更早的 node 模式实验**确实**产生过 `AppCrash_KimiCodeCommunit_…` 条目（我从那里读到异常码与偏移）。
⇒ 说明这个停止在产品路径上是被**内部处理**后返回状态的（Chromium 自己的崩溃处理器接管），WER 看不到未处理异常，
因此 LocalDumps 不会产出 dump。要拿到参数级证据，只能靠调试器：

- 具体下一步：在那台 Win7 上装 `Debugging Tools for Windows`（cdb.exe，SDK 7.1 独立安装包，约 30 MB），
  然后用 `cdb -g -G KimiCodeCommunity.exe --enable-logging` 复现，读异常记录与调用栈。
  这是对**测试机**的环境改动，所以我先说明再动手。
- 如果不想在那台机器上装调试工具，另一条同样有效的路径是：从上游源码构建 Electron，在源码侧定位那次断言
  （不需要真机调试器，但需要构建环境）。

在此之前，ADR-0008 的两条候选路径都**不能选**：一条候选解释（`ProcessPrng` 查找）已被上一节的三处名字 redirect 实验否定，
而这条路径连 dump 都不产生。事实边界写清楚，避免下次又从已被排除的方向重新开始。


### 一条把方向扭回来的实测（并写清它还不能证明什么）

把**完整**的上游 Electron 45 分发放到真机（`tar --force-local` 解包成功；顺带记下一个通用事实：
msys 的 `tar` 把 `D:` 当成 `host:`，Windows 盘符路径需要 `--force-local` —— 这与我们的产品无关，但会影响任何用它的人）：

| 对象 | 结果 |
| --- | --- |
| 完整上游 `electron.exe` + 我们那个 mini 应用 | **不退出**（ ssh 280s 超时仍在运行），不是 `0x80000003` |
| 同一份分发，只把**子系统下限降到 6.1**（我们的 `win7 subsystem set`）后的 `electron_p1.exe` | 同样**不退出**（219s 仍在运行） |
| 我们打包好的产物（`KimiCodeCommunity.exe`） | 立即 `0x80000003` |

⇒ 方向从「Electron 45 不支持 Win7」转向「**我们这条产物里有东西让它早早断言**」——而子系统下限这一步不是元凶。
这也说明我之前那两条「ProcessPrng 查找」的实验（都在我们自己的产物上做）不能用来否定或肯定任何东西。

还不能证明的：

1. 两次「不退出」里 mini 应用**并没有跑起来**（`proved.txt` 始终不存在），所以那只能说明进程存活、没有触发同样的断言；
   要判断上游能否运行真实应用，需要给它一个确定能加载的入口（default_app 或正确参数形式）。
2. 因此下一步是**在我们自己的产物上做二分**：从上游 `electron.exe` 出发，依次叠加我们的每一步
   （子系统 → 导入改归属 `shimimports` → relink → 打包进 asar/资源），每加一步就在真机跑一次，
   找出第一次出现 `0x80000003` 的那一步。工具链我们已经有了，这就是把「运行时不兼容」和「我们的改动」分开的正当办法。

这个实验完成后，判据 (3) 才有依据选修复路径（我们的 PE 层修法则，还是上游源码补丁）。


## 撤回本轮早先的「方向变化」：S0 的实验本身不成立

我根据「完整上游 `electron.exe` 在真机上不退出」推断问题在我们这条产物里。重测时同一条命令
（`el45full\electron.exe --version`）**阻塞到 ssh 超时都没有打印版本号**，而且稍后机器上已经没有 `electron.exe` 进程。

⇒ 之前那次「不退出」不是「Electron 在 Win7 上正常活着」，而是一次**GUI 子系统进程经由 ssh 前台调用**造成的假象
（没有可写的控制台、可能弹了错误对话框、连接被拖住）。S0 的有效结论是：**未知**，不是「不 crash」。
所以本轮的「方向变化」一并撤回；ADR 里那段保留为「当时的观测 + 此处的更正」，不删除历史。

方法论（写进规则，不再靠临场判断）：

1. 真机上启动 GUI 子系统进程时，**不允许**前台直调（`electron.exe …`、`start /wait` 都会把 ssh 拖住或吞掉输出）。
   必须：`start "" /b <exe> > out.txt 2>&1` 后台起 + 固定等待 + `tasklist` 判定是否存活 + 显式 `taskkill` 收尾；
   退出码只在 CLI 子系统工具上可信。
2. 判据 (3) 的正确取证不需要「上游能否跑」这条对照：我们的产物已经在 WER 里留下了可比较的
   `AppCrash`（异常码 + 模块 + 偏移）。下一步应先做的是**在我们产物上取一次带堆栈的证据**（调试器或 dump），
   二分设计（S1..S3）保留，但每一步的判定都要按上一条规则来写。
3. 任何「S0 结论」之前，先确认它有没有真的运行（有没有写出它应当写的东西）——这次的错误正是把
   「没有退出码」读成了「活着」。
