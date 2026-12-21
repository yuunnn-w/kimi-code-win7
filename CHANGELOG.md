# Changelog

本项目的所有显著变更都记录在这里。格式参考 Keep a Changelog；每个发布都写清它针对的上游版本
（`upstream.json` 是唯一事实来源）。

## [0.1.0] - 2026-12-21

上游 / Upstream: `kimi-code-desktop@1.8.0-canary.20261221034113-9d2c7ea`
（commit `9d2c7eaff94cf2a22d519b87e862a2412cb59c0e`，即 Kimi Code Desktop **1.8.0-canary.20261221034113**）。
产物: `kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe`（NSIS，x64，
安装后不需要任何系统级前置条件）。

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
