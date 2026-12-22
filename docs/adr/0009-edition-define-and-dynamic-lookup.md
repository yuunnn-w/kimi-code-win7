# ADR-0009: 运行期 edition 注入、首行 bootstrap 与动态 GetProcAddress 查找缺口

状态：已采纳（2026-12-22）。本 ADR 固定三条在「构建门禁全绿、但真机启动仍然失败/身份不分离」中暴露的根因与机制。
本 ADR 的各机制已通过单测、构建门禁与裸 Win7 真机复核（最终干净安装包 sha256 与证据见文末「验证状态」）。

## 背景

在干净 `build package`（`ProcessPrng` 路由、栈边界 TEB 修复、延迟导入全部纳入 `shimimports`/`imports`/`graph` 之后）上：
`win7 graph` 两条链 0 unresolved、`win7 imports` 0 unhandled、`win7 runcheck` 5/5、`package-check` 657 项全绿，
`probe.cmd shell` 在裸 Win7 上通过（bash 5.3.20、`SHELL_OK`、辅助工具全过）、`terminal` 通过（`TERM_OK`、
`NATIVE_OK 3/8`），`ELECTRON_RUN_AS_NODE=1` 下 `-e`/脚本文件/`-p` 在裸 Win7 上 exit 0。

但真机 GUI 正常启动（不带任何 `--user-data-dir` 覆盖）出现两个新问题：
1. 主进程写出 `[launch]` 日志后立即 `unhandledRejection`：
   `SystemError [ERR_SYSTEM_ERROR]: A system error occurred: uv_os_gethostname returned ENOSYS (function not implemented)`，
   随后进程不死不活（只剩主进程 + crashpad，CPU 0:00:00，无窗口，跑普通 Windows 消息循环）；
2. 社区版往**官方**的 `~/.kimi-code/logs` 写日志、`userData` 用的是默认 `%APPDATA%` 名称，而不是 `.kimi-code-community` / `KimiCodeCommunity`。

## 根因 1：`define` 只替换裸标识符，`globalThis.__KIMI_EDITION__` 从未被内联

- `overlay/companion/build/index.mjs` 的 `editionDefines()` 给出 `__KIMI_EDITION__` / `__KIMI_WIN7__`，
  `tsdown.config.ts` 与 `vite.renderer.config.ts` 也确实把它合进了 `define`；
- 但 `companion/edition/index.ts` 写的是 `globalThis.__KIMI_EDITION__ ?? FALLBACK`，
  `companion/win7/index.ts` 写的是 `(globalThis as …).__KIMI_WIN7__`。
  esbuild / rolldown / vite 的 `define` 替换的是**裸标识符**（如 `__KIMI_EDITION__`），不是 `globalThis` 的属性访问。
- 后果（全部在打包产物 `work/apps/desktop/out/*.cjs` 中核实）：
  - `identity()` 返回 `FALLBACK.identity`（`productName: "kimi-code-desktop"`、`userDataDirName: "Kimi Code"`、
    `homeDirName: ".kimi-code"`）——连 `shared/identity.ts` 与 `deep-link.ts` 读到的都是上游身份；
  - `feature()` 读到 `features: {}` —— 运行时 L0 特性矩阵全部为空；
  - `autoUpdateEnabled()` 因为 `FALLBACK.id === 'unspecified'` 返回 `true` —— `00-edition/0004` 的运行时更新门禁形同虚设
    （只有 `publish: null` / 无 `app-update.yml` 与 L1 别名仍然有效）；
  - `injectedPlan()` 返回 `null` → `detectHost()` 走 `passthrough` → `plan.json` 的 Win7 命令行开关
    （`--disable-gpu-compositing`、`--disable-direct-composition`）从未被应用。

同一文件里还有第二处语义错误：`detectHost` 用 `atLeast(version, ceiling)`（`rank(version) >= rank(ceiling)`）判断上界，
把 `applyWhen.maxWindowsVersion: "6.1.7601"` 当成**排他**上界 —— 即使 `__KIMI_WIN7__` 内联了，Win7 SP1（`6.1.7601`）本身也会
走 `passthrough`。`maxWindowsVersion` 按名字与 `plan.json` 注释语义是**包含**上界。

### 决策

- `edition()` 与 `injectedPlan()` 改读**裸标识符**：`typeof __KIMI_EDITION__ === 'object' && __KIMI_EDITION__ !== null ? __KIMI_EDITION__ : FALLBACK`
  （`typeof` 在未 `define` 的测试/开发环境下不会 ReferenceError）。`stubs/upgrade.ts` 改为从 `companion/edition` 的
  `identity()` 取 `docsUrl`，不再直接摸 `globalThis`。
- `detectHost` 上界改为 `rank(version) > rank(ceiling)` 时 passthrough：`6.1.7601` 与 `6.1.7600` 应用降级开关，`6.2.9200` 及以上与 mac/linux 不应用。
- 新增打包断言 `mustContain`（`package-check`）：主进程 `out/*.cjs`（排除 `win7-bootstrap.cjs`）必须含 `.kimi-code-community`
  与 `--disable-direct-composition`，renderer `resources/desktop-dist/assets/*.js` 必须含 `.kimi-code-community` ——
  直接证明 define 内联真的进入了两个进程的代码，而不只是配置文件里写了。

## 根因 2：rolldown CJS 输出提升 `require()`，import 之后的语句来不及跑

`00-edition/0003` 原本把 `app.setName` / `KIMI_CODE_HOME` / `app.setPath('userData')` 写在 `app/index.ts` 的 import 之后。
但打包出的 `out/main.cjs` 实测形态是：

- 第 **67** 个字符就是 `require("./ui-state-EJPJKuIc.cjs")`；
- `app.setName` 在第 **39,721** 个字符；
- `ui-state` chunk 进而加载 `controller` chunk，其**模块顶层代码**调用了 `os.hostname()` 并读取日志/引擎路径。

也就是说：即便根因 1 修好，只要身份语句还在模块语句体里，`ui-state` / `controller` 的模块顶层副作用仍然先执行，
`KIMI_CODE_HOME` 和 `userData` 就已经被读过、被缓存了。这就是真机上社区版写进官方 `~/.kimi-code` 的直接原因。

### 决策

不跟 bundler 的提升规则搏斗，而是把 bootstrap 放到任何 chunk `require()` 之前：

- `companion/build` 导出 `bootstrapSource(edition, win7Plan)`，生成**自包含 CommonJS**（只 `require('electron')` / `node:os` / `node:path`）；
- `editionPlugin({ bootstrap: true })`（只在 `main` entry 开）在 `writeBundle` 里写出 `out/win7-bootstrap.cjs`；
  它的逻辑同时读 `edition.json`（身份）与 `plan.json`（Win7 命令行开关，比较规则与 `detectHost` 相同，单测用模拟 Electron app
  逐版本对照 `bootstrapSource` 与 `detectHost`+`applyCommandLine` 的输出一致）；
- `tsdown.config.ts` 为 `main` 设置 `banner: 'require("./win7-bootstrap.cjs");'` —— `banner` 在 chunk 最顶端，先于一切 chunk `require()`；
- `00-edition/0003` 不再改 `app/index.ts`（避免同一身份在两处设置、也减少与 `10-win7/0001` 的补丁重叠）；
- 新增打包断言 `mustRequireFirstInArchive`：`package-check` 在 `app.asar` 里解析 `out/main.cjs` 文本，断言第一个
  本地 `require("./…")` 就是 `./win7-bootstrap.cjs`，并断言 `out/win7-bootstrap.cjs` 在 `mustBeInArchive` 里。
- Windows 上 `shell-env.ts` 的 `resolveShellEnv` 直接 `return`（不导入登录 shell 环境覆盖 `KIMI_CODE_HOME`），
  `runtime-environment.ts` 只在独立 `userData` 下读 `runtime-environment.json`（默认不存在）——bootstrap 设下的
  `KIMI_CODE_HOME` 不会被这两条路径覆盖；用户显式预设的 `KIMI_CODE_HOME` 也予以保留（`!process.env['KIMI_CODE_HOME']` 才赋值）。

## 根因 3：`ws2_32!GetHostNameW` 是 Win8 导出，libuv 动态解析失败后返回 UV_ENOSYS

### 证据链

- libuv 的 `uv_os_gethostname`（静态链接进主程序）通过 `GetModuleHandleW(L"ws2_32.dll")` + `GetProcAddress("GetHostNameW")`
  在运行期取函数指针：主程序里 UTF-16 `L"ws2_32.dll"` 只有一个 `lea` 引用（Electron 45.1.0 RVA `0x36146a0`，
  字节序列 `lea` → `call GetModuleHandleW` → `mov rcx, rax` → `lea "GetHostNameW"` → `call GetProcAddress`）。
- `GetHostNameW` 是 **Windows 8（6.2）新增**导出：YY-Thunks 6.1 导出转储无、6.2 有；真机 Win7 6.1.7601 上
  `GetProcAddress(ws2_32, "GetHostNameW")` 为 NULL（而 Win7 的 `gethostname` 在 `WSAStartup` 后正常返回 `azusa-PC`）。
- libuv 调用约定（反汇编核实）：`int fn(WCHAR *buf, int len)`，**返回 0 表示成功**，失败时调用方从
  `ws2_32` 序数 111（`WSAGetLastError`）取错误。`GetProcAddress` 返回 NULL 时 libuv 返回 `-4054`（`0xfffff02a`，`UV_ENOSYS`）。
- `config/win7-run-probes.json` 中 node 模式的探针不触发桌面 controller 的模块顶层 `os.hostname()`，所以 node 模式 `-e` 全过
  而 GUI 主进程在模块加载阶段就 unhandled rejection —— 两条路径的差异由此解释，不需要假设「GUI 另有神秘断点」。

### 为什么不能复用 `procprng` 的原位字符串改写

`ws2_32.dll` 字符串还有别的模块加载用户（虽然本镜像只有一个 `lea`，但通用工具不能假设上游下个版本也只有一个）。
`lookup.mjs` **不改 `L"ws2_32.dll"` 的一个字节**，只把命中站点那条 `lea` 的 `disp32` 改指到一段**独立**放进
非可执行节尾（原 `VirtualSize` 之外、全零、不超过 `rawSize` 与下一节 VA 上限）的 UTF-16 `L"win7fixups.dll\0"`。

`procprng.mjs` 的配套规则：
- 对**源字符串**（`L"bcryptprimitives.dll"`、`L"bcryptprimitives"`，会被原位覆盖字节）仍然要求**所有** xref 都是已验证的
  `ProcessPrng` CHECK 查找（严格性不变）；
- 对已经写着 `L"win7fixups.dll"` 的字符串（`procprng` 从不动它的字节），允许额外的 xref 是**已验证的 kit 导出函数动态查找**
  （模块句柄调用 + `GetProcAddress` 且函数名在该 kit 的导出表里）——这样 `lookup` 新增的 `win7fixups.dll` 字符串与 `lea` 引用
  不会让 `procprng` 在二次运行或 `package-check` 幂等校验里误报拒绝，且 `procprng` 的 `sites` 计数仍只数 ProcessPrng 站点。

### 兼容层实现（`compat/src/win7fixups.c`）

`GetHostNameW` 与其它 kit 函数同一铁律：**先 `KIM_REAL` 委托系统导出**；系统导出不存在时才用 Win7 `ws2_32!gethostname`
（若返回 `WSANOTINITIALISED` 10093，则临时 `WSAStartup(2.2)` 重试并配对 `WSACleanup`），再用 `MultiByteToWideChar(CP_ACP)`
转宽字符，最后兜底 `GetComputerNameW`；成功返回 `0`，失败设置 `WSASetLastError`/`SetLastError` 并返回 `-1`。
实现中实测发现：**即使在 Windows 11 上，系统 `GetHostNameW` 在进程未调 `WSAStartup` 时也返回 `-1`（`WSANOTINITIALISED`）**
（`kit-smoke` 的 as-shipped 模式先抓到，emulation 模式已过）——因此委托分支同样加了 `WSANOTINITIALISED` 时的临时初始化重试。
不新增 `ws2_32.dll` 静态导入（全部 `LoadLibraryW` + `GetProcAddress`），kit 仍只依赖 Win7 基础库与 `-nostdlib` 规则。

### 门禁与已知边界

- `win7-missing.json` 新增第 85 行（`GetHostNameW`、`host: ws2_32.dll`、`since: 6.2`、`strategy: emulate`、`appliedBy: "lookup"`），
  `win7 symbols` 85 行零矛盾；`kit build` 的 `verifyImplementations` 校验 C 导出存在。
- `shimPlan()` 虽把 `GetHostNameW` 列入 `ws2_32.dll` 名字集合，但 `shimImage` 只搬动描述符 thunk 里**实际出现**的名字，
  没有任何 Win7 二进制静态导入 `GetHostNameW`，所以静态描述符不受这一行影响。
- afterPack `20-build/0008` 对主 exe（`${productFilename}.exe`）运行 `win7 lookup`；`package-check` 新增 `mustRouteLookup`
  复核最终安装包字节（kit 导出 `GetHostNameW` 且所有匹配站点已指向 kit，`--verify` 语义）。
- **边界（重要）**：`win7 graph` 只沿导入表（含 delay-load 与转发）闭合验证；像 `ProcessPrng`、`GetHostNameW` 这样
  完全在运行期用 `GetProcAddress` 取指针、失败后又自己处理（返回错误码而不必 import）的调用，**不在静态导入图里**。
  本项目不把「`graph` 0 unresolved」等同于「运行期没有动态查找缺口」；动态查找缺口靠真机日志/调试器发现，
  再由 `win7 lookup` / `procprng` + `package-check` 固化成发布物断言。

## 验证状态（随复核更新）

已验证（2026-12-22 构建主机）：
- 单测 `node --test "tests/**/*.test.mjs"` 全过（含 `lookup` 只改命中 `lea`、不动 `ws2_32.dll` 字符串与其他 `ws2_32` 查找、
  幂等字节一致、`verify` 语义；`bootstrapSource` 与 `detectHost` 在 `6.1.7600`/`6.1.7601`/`6.2.9200`/`10.0`/linux 开关一致、
  显式 `KIMI_CODE_HOME` 不被覆盖；`edition()` 裸全局回退与注入行为）。
- `kit-smoke` 在 `KIMI_KIT_EMULATE_ONLY=1` 与默认委托两种模式下均 PASS（含 `GetHostNameW`）。
- `make check` 7/7 通过；series 在独立目录顺序 `git am --3way` 13/13 干净落地。
- 在真实 250MB 主程序内存副本上验证 `lookupImage`：恰好命中 1 处（RVA `0x36146a0`），改写后 `verify` 通过，
  二次运行 `changed: 0` 且字节完全一致，`procprng` 前后互验 `changed: 0`。

真机复核（已通过，2026-12-22 最终干净安装包零手工替换复核）：
- 安装包 `kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe`，148,620,784 字节，sha256 `1fb055be3da914fd1b1817f5d5987de52c89794d8dce63b4e5ce4b6efc059240`；已装 `KimiCodeCommunity.exe` sha256 `304e2869cee65ef3fefe36becefd534f6416f29f4ff84d5bae6edabc3c76c52a` 与构建目录一致。
- `os.hostname()` 在 `ELECTRON_RUN_AS_NODE=1` 下返回 `azusa-PC`（exit 0）；`probe.cmd shell` 全过且文件往返 `FILE_ROUNDTRIP_OK`（exit 0）。
- 默认参数（仅 `--enable-logging`）GUI 启动 45 秒后 7 个 `KimiCodeCommunity.exe` 进程在 Session 1 存活，主窗口 `title=[Kimi Code]` `IsWindowVisible=1` 最大化可见；主日志含 `degraded for Windows 6.1`、`window-created`、内嵌 server `listening`/`connected` 与 `ui-ready at=+3077ms`。同时叠加 ADR-0010 的语义修复后沙盒 renderer 无崩溃。
- 社区日志/崩溃目录写在 `~/.kimi-code-community`，`userData` 在 `%APPDATA%\KimiCodeCommunity`；测试时间窗内官方 `~/.kimi-code/logs/kimi-code-desktop.log` 保持 731,971 字节 0 新增行（无社区 PID 泄漏），官方 `Kimi Code.exe` 进程保持 7 个。
- 证据文件：`reports/manual/win7-hostprobe-2026-12-22T11-33-06Z.md` 与 `reports/manual/win7-gui-clean-2026-12-22T11-36Z.md`。
