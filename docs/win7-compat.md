# Windows 7 支持

目标形态：**一个 x64 安装包，在干净（未装任何运行库、未装任何第三方兼容层）的 Windows 7 SP1 x64 上直接可用**。
不出现「请安装 VxKex / VC++ 运行库 / .NET 更新」这类提示：缺少的原语由内置兼容层补齐，
补不了的能力在内部走降级路径（`overlay/companion/win7/plan.json`），用户看不到功能缺失的说法。

## 为什么不能用现成的兼容层

VxKex NEXT 的思路（用 API 扩展让新程序跑在旧系统上）是对的，但它的**机制**不适合随产品分发：
IFEO `Debugger` 注入 + 全局 loader hook + 系统目录里的 `api-ms-win-*.dll`。这类改动会被杀毒软件
判成可疑程序（用户已经观察到 VxKex 本体常被误报），而且要求写系统位置。所以我们**借用思路、
自己实现机制**（见 `docs/adr/0003-own-compat-kit.md`）。

## 兼容层怎么工作

```
应用目录（安装目录）
├── <app>.exe                      上游 Electron 主程序
├── win7fixups.dll                 我们实现缺失 API（compat/src/win7fixups.c）
└── api-ms-win-core-*.dll          api-set 前转 DLL，把符号转发进 win7fixups.dll
```

原理是 Windows 加载器自己的行为，不需要注册、注入或 hook：

1. Win7 通过 `apisetschema.dll` 解析 `api-ms-win-*` 名字；Win8 之后新增的 api-set 它不认识；
2. 名字解析不到时，加载器退回普通 DLL 搜索顺序；
3. 搜索顺序的第一站是**可执行文件所在目录**，于是找到我们放的那个小 DLL；
4. 小 DLL 的导出表只含转发行（`WaitOnAddress=win7fixups.WaitOnAddress`），没有代码。

每个 Electron 子进程（GPU / renderer / utility）的可执行文件也在同一目录，所以它们自动获得同样的解析。
这正是「内置」的含义：兼容性是安装包的一部分，不是系统的一部分。

## 第三层机制：导入表重写（`make win7-relink`）

前转件只对「从 api-set 或从整个不存在的 DLL 导入」有效。如果二进制**直接从 kernel32/user32 请求一个
Win7 没有的函数**，加载器只会在 kernel32 里找它，应用目录放什么都没用。对预编译产物有两条路：
用 YY-Thunks 重新链接（只有我们自己编译的文件可以），或者改写导入表本身。

`tools/win7/relink.mjs` 走后者，而且只做安全的原地替换：

- 目标由 `config/win7-missing.json` 里 `strategy: "fallback"` + `forwardTo` 给出（不是散在脚本里的规则）；
- 替换名必须**同 DLL 导出、长度不大于原名、x64 调用约定下参数兼容**；
- 写完后重新解析该 PE 校验导入表未被破坏，文件大小不变；
- 在 electron-builder 的 `afterPack` 里执行（`20-build/0001`），所以安装包里的文件已经是修好的，
  不是装完之后再补救。

实测对打包目录（251 个 PE）扫描后的结果：需要处理的只有两处 ——
`kernel32!GetSystemTimePreciseAsFileTime` 与 `user32!SetProcessDpiAwarenessContext`，
命中 4 个文件：`Kimi Code.exe`、`resources/screenshot-window-list/screenshot-window-list.exe`、
`resources/windows-bash/usr/bin/msys-2.0.dll`（内置 shell 运行时！）、以及 node-pty 的 conpty.node。
其中 msys-2.0.dll 那条属于「上游内置 shell 自身的 Win7 问题」，见 `docs/adr/0005-*`：
导入表重写让它能加载，但整套 msys2 运行库是否还有别的 Win7 行为问题，必须真机确认。

## 第三层的另一半：把整条导入描述符改归属（`make win7-shimimports`）

有的名字 Win7 的任何系统模块都没有（内置 shell 运行时的 `ntdll!RtlWaitOnAddress`、
`RtlWakeAddressSingle`、`kernel32!PrefetchVirtualMemory`），原位改名解决不了，只能让**另一个模块**
来回答这条导入。加载器按描述符归属的模块查找名字，而描述符只有一个名字字段 —— 所以
`tools/win7/shimimports.mjs` 改的是描述符的 Name：让它指向我们模块的名字字符串。字符串写在导入节里
**证明是死空间**的位置：`usedRanges()` 把每一个 data directory、每一条导入结构自身、以及每一个
base-relocation 目标都标成在用，剩下的洞才可以占用（放不下就带原因拒绝）。

为什么是整条描述符而不是一条 thunk：代码通过 IAT 里的**固定地址**调用（`__imp_X`），搬动或拆分
ILT/IAT 数组都会改变调用点够到的函数。在内置 shell 的 msys-2.0.dll（3.6.11）上实测过：

- 把导入目录逐字节复制到腾出来的位置、只改 data directory：镜像拒绝加载（0xC0000135）；
- 只是扩大某个节的 raw 范围（原来的零填充 VA 变成文件支撑）而不动目录指针：正常；
- 追加一个新节：Cygwin 系运行时拒绝加载。

改归属之后 kit 必须为这条描述符里的**每个**名字负责：系统缺的由 `compat/` 实现，其余生成**转发导出**
（`name=host.name`）。清单不靠手写：工具把结果写进 `reports/win7-shimimports.json`，`make kit` 读它
生成 `win7fixups-forward.def`，打包时在 afterPack 里对**包内镜像**扫描并重编译 kit（`20-build/0004`）——
上游换版本，转发集合自己跟着变。这条链路在构建主机上是跑起来的：pristine 3.6.11 →
relink → shimimports（3 个缺口、377 条转发）→ kit build → `bash.exe` 输出版本并执行文件/管道/sleep。

还有一条不是「修补」而是「约束」的规则：**描述符改归属之后，kit 就要为那条描述符里的每个名字负责，
包括新系统本来自己有的那些。** 于是实现不能只在 Win7 上成立就算对 —— 它在 Windows 11 上也会顶掉系统实现。
实测过这条代价：把主程序的 kernel32 描述符改归属到带 fail-open 实现的 kit 之后，打包好的应用在任何日志
之前停在断点（0x80000003）；把同一条描述符指向一个**只前转不实现**的模块，应用正常启动。两类现象同源
（真机上更早的 0xC0000005 属于同一类「我们自己的改动造成的早期失败」，但要等新包在真机复测才能确认是不是同一条原因）。

规则因此是：**每个实现先解析系统导出，存在就调用系统的，只有系统没有时才用自己的实现**
（`kim_system()` + `KIM_REAL()`，结果 memoize；覆盖清单里全部 `kit: win7fixups` 的行）。这条规则也让
兼容层的测试必须两种模式都跑：`KIMI_KIT_EMULATE_ONLY=1` 强制走我们自己的实现（这才是 Win7 上唯一的路径），
默认模式验证「延迟到系统」这条路在新系统上不破坏行为。只跑默认模式的话，冒烟测试测的其实是操作系统。

不能改归属的情况（一律带原因拒绝，不静默通过）：描述符含按序号导入（序号属于原模块 ——
`ws2_32!GetAddrInfoExCancel` 因此走 relink 原位改名）、含 delay-load 描述符、没有足够死空间，
或者同一个名字在别的镜像里来自另一个模块（一个导出只能有一个转发目标）。每次改写后都重新解析并
逐槽比较：地址→名字必须与改写前一致，否则构建失败（`tests/tools.test.mjs` 守着这条不变量）。

## 两层缺口，两个工具

沿用参考文档（仓库外的 `../Rust-Win7-兼容性指南.md`，本项目的起点）的分层判断：

| 缺口 | 谁受影响 | 我们的做法 |
| --- | --- | --- |
| CRT（UCRT / VCRUNTIME140） | 我们自己编译的 native addon 与兼容层 DLL | MinGW `-static` 或 MSVC + VC-LTL5（`assets/vc-ltl`），使导入表里不出现 `api-ms-win-crt-*` |
| Win32 API（Win8+/Win10+） | Electron 自身的 PE、以及我们的 native 产物 | `compat/` 的前转 DLL + `win7fixups.dll`；需要新符号时加一行表 + 一个实现 |

## 不靠记忆：对照真实的 Windows 导出表

`make vendor` 取回 YY-Thunks 包里的历史导出转储（`vendor/yy-thunks/Config/x64/{6.0,6.1,6.2,6.3,10.0}.txt`，
不提交）。`make win7-symbols` 用它校验 `config/win7-missing.json`：

- 声明「Win7 有」的行必须真的在 6.1 表里；
- 声明「某版本新增」的行要在旧表里缺席、在新表里出现；
- 反过来，表里写了但 6.1 实际有的行会被判为过期。

这条已经抓到两处真实错误（都来自我们参考的那份指南）：
`PdhAddEnglishCounterW` **在 Vista/Win7 就有**（不是 Win8），`DwmGetWindowAttribute` 也在 6.1 存在
（缺的只是 Win8 才有的 attribute 取值，那种要在代码里门控而不是塞进兼容层）；同时把
`QueryInterruptTimePrecise`、`CompareObjectHandles` 修正为 Win10 才有，`ProcessPrng` 为 Win8。
这就是把「记忆」换成「数据」的意义：错误会被机器发现，而不是等人发现。

## 已验证的部分（本机，2026-12-21）

- `tools/lib/pe.mjs` 能解析 PE32+ 导入表；对 `C:/Program Files/nodejs/node.exe` 的输出准确：
  从 `api-ms-win-core-synch-l1-2-0.dll` 请求 `WaitOnAddress`、`WakeByAddressSingle`、`WakeByAddressAll`，
  从 `kernel32.dll` 请求 `GetSystemTimePreciseAsFileTime` —— 正是指南里预言的 Win7 拒绝点。
- `make kit` 用 MinGW-w64 编译出 `win7fixups.dll`，并**按扫描结果**生成
  `api-ms-win-core-synch-l1-2-0.dll` 前转件；对产物再跑 `win7 imports` 自检：0 个缺失符号、0 个 UCRT 导入。
- `work/packages/pi-tui/native/win32/prebuilds/*.node` 本身已经是 Win7-clean（`-nostdlib`，只用 kernel32/user32）。
- 打包后的完整检查：`win7 imports` 对安装包解包目录（251 个 PE、20616 条导入）只报出上述两处，
  且两处都已有对应机制处理；`win7 depends`（`YY.Depends.Analyzer /Target:6.1.7600`）对
  253 个二进制报告 **0 failing**。这说明「静态导入表」层面这套包是 Win7-clean 的；
  它不能证明运行时行为（delay-load、LoadLibrary、GPU 驱动、DWM 行为），那仍然只能真机验证。
- 扫描**已安装依赖**的 native 产物（`make win7-imports DIR=work/node_modules`）发现
  `@electron-internal/extract-zip` 的 win32-x64 addon 从 `bcryptprimitives.dll` 导入 `ProcessPrng`。
  **更正**：Win7 SP1 的 `System32` **有** `bcryptprimitives.dll`（6.1.7601 实测 298,288 字节，导出 6 个 `Get*Interface`），
  缺的是 `ProcessPrng` 导出。静态导入该名字的镜像由 `shimimports`/`relink` 把导入移到 `win7fixups.dll`
  （`win7fixups.dll` 里用 `advapi32!SystemFunction036` 实现 `ProcessPrng`）；不需要、也不能靠应用目录同名文件顶替（见下条）。

### `ProcessPrng` 动态查找（Electron 45 / Chromium `base/rand_util_win.cc`，真机崩点 0x2e795）

主程序运行时按名字加载模块，不走导入表：`LoadLibraryW(L"bcryptprimitives.dll")` → `GetProcAddress(h, "ProcessPrng")` → `CHECK(process_prng_fn)`。
在 Win7 上 `bcryptprimitives.dll` **在进程启动早期已被 `bcrypt.dll` 映射进进程**（真机 WER 的 `LoadedModule` 列表证实），
因此 `LoadLibraryW` 按名返回 **System32 那份**，应用目录同名代理永远不会被采用（真机实验与 ADR-0008 记录一致）；
`GetProcAddress` 拿到 NULL，`CHECK` 触发 `int3` → 进程退出码 `0x80000003`（WER 异常偏移 `0x2e795`；`Last Result -2147483645` 就是它，低字节是 3）。

我们的处理（完全在产物内部，不注入、不 hook、不动系统文件、不要求装 VxKex）：
`tools/win7/procprng.mjs`（`win7 procprng`，由 afterPack `20-build/0008` 调用）定位上述 `GetProcessPrng` 站点，
要求该模块字符串的**每一处**引用都经 IAT 证实是 `LoadLibraryW`→`GetProcAddress("ProcessPrng")`→条件跳转→`int3` 序列，
才把这个 UTF-16 模块字符串原位改为 `win7fixups.dll`（已随主程序加载，且 `ProcessPrng` 已用 `advapi32!SystemFunction036` 正确实现）。
`package-check`（`config/package-assertions.json` 的 `mustTargetKitProcessPrng`）在每次打包后断言：模块字符串已全部指向
`win7fixups.dll`、且旁边的 `win7fixups.dll` 导出 `ProcessPrng`。

### 延迟加载（delay-load）导入曾是静态门禁的盲区（已修复并纳入全部检查）

真机把 `ProcessPrng` 与栈边界两处修过后，node 模式在裸 Win7 上已能执行脚本（`-e`/脚本文件/`-p` 全部 exit 0，文件副作用验证通过），
`probe.cmd terminal` 也拿到了 `TERM_OK`（node-pty 在 Win7 上通过 winpty 真起了 `cmd` 并读到输出）与 `NATIVE_OK 3/8`（全部 win32-x64 原生 addon 加载成功）。
但 GUI 主进程仍 `int3`。用自带的 Win32 调试器小程序（只用 `CreateProcess`/`WaitForDebugEvent`/`GetThreadContext`/`ReadProcessMemory` 等 Win7 原生 API）抓到：
异常字符串为 `api-ms-win-core-winrt-l1-1-0.dll`，崩在加载该延迟导入模块失败的路径。

追查发现延迟导入从未进入静态门禁，原因有三层：

1. `tools/lib/pe.mjs` 的 `ntHeader` 没暴露 `delayImportRva`，使 `delayImports()` 的 `if (!h.delayImportRva) return []` **恒返回空数组**；
   且它把 `ImgDelayDescr + 8`（`phmod`）当成名称表，而真正的 `pINT` 在 **`+16`**（已修正，并覆盖 `grAttrs` 与序数标志位）。
2. `shimimports.mjs` 原本写有「含延迟描述符的镜像整体跳过」的保护，但因 `delayImports()` 恒空而从未触发；现在直接支持延迟描述符：
   - 只改写描述符的 `szName` 字段（`descAt + 4`），**`pIAT`/`pINT` 及其地址和每个槽位完全不动**；
   - 只在 Win7 无法自行加载并解析该描述符时改写：kit 实现的缺失名字由 `win7fixups.dll` 给出实现，其余名字用 **Win7 6.1 导出转储查到的真实模块**
     前转回系统（例如 api-set 里的 `CallNtPowerInformation` 在 Win7 由 `powrprof.dll` 提供，前转到 `powrprof`，避免 api-set 前转目标不存在）；
   - 序数延迟导入（实测 Electron 45 里 `d3d12.dll` 的序数 101 = `D3D12CreateDevice`）通过策略行 `delayOrdinal` 在 kit `.def` 里按同一序数导出同名实现
     （返回 `E_NOTIMPL` 优雅降级到非 D3D12 路径），槽位里的序数原样保留；
   - 改写后逐槽位复算校验；已指向 kit 的旧描述符也计入前转/序数需求，保证工具重复运行时报告的 kit 导出清单依然完备。
3. `imports.mjs` 与 `graph.mjs` 此前完全不扫延迟导入（现已并入，并加「声明了延迟导入目录却读出 0 条描述符」的报错守卫，防假绿）。
   `imports.mjs` 对导入模块名为 `.exe`（如 `.node` 插件延迟导入 `node.exe` 的 `napi_*`）的项不再算作系统库缺口——那是宿主进程可执行文件在运行期提供的符号，
   由加载器/宿主解析，不是 Windows 7 系统库的责任。

为这批 Win8+ 延迟导入函数新增了策略行（`config/win7-missing.json` 的 `functions`）与实现（`compat/src/win7fixups.c`）。
**所有 35 个实现都先经 `KIM_REAL` 委托真实系统导出，只在系统没有时才走 Win7 回退**（教训：第一版写成了无条件 `fail-open`，在 Win11 构建主机上
把原本存在的 `EventSetInformation` 和 `RoInitialize` 也搞失败，导致 `Provider resistration failure` 日志后线程 int3、`win7 runcheck` 挂掉——
正是 `win7fixups.c` 注释里早就写过的教训）。Win7 回退分支里：`RoInitialize`/`RoUninitialize` 委托给真实 `ole32` 的 `CoInitializeEx`/`CoUninitialize`
（调用方检查 `RoInitialize` 的 HRESULT，返回 `E_NOTIMPL` 会在后续初始化处 `int3`）；`WindowsCreateString*`/`GetStringRawBuffer`/`DeleteString` 用 `HeapAlloc`
实现一套自洽的最小 `HSTRING`（自己创建自己释放，调用方不会拿到悬空指针；`kit-smoke` 在模拟模式下实测了创建→读字符串→释放与 `RoInitialize` 回退）；
WinRT 类激活本身（`RoGetActivationFactory`/`RoActivateInstance`）和 `RoGetAgileReference` 在无 WinRT 运行时的 Win7 上返回 `E_NOTIMPL` 让调用方走非 WinRT 分支；
指针输入/挂起通知/UWP 排列（`GetPointer*`、`RegisterPointerDeviceNotifications`、`RegisterSuspendResumeNotification` 等）返回 `FALSE`/`NULL`；
D3D12/DirectComposition/MediaFoundation DXGI 互操作（`D3D12CreateDevice`、`DCompositionCreate*`、`MF*DXGIDeviceManager` 等）返回 `E_NOTIMPL`；
`AppContainer` SID/TPM claim/`Tbsi_GetDeviceInfo`/`NCryptCreateClaim`/`EventSetInformation`/`UiaDisconnect*` 返回明确错误码（不碰调用方内存）。
少数能在 Win7 原语上如实模拟的用 `emulate`：`GetDpiForMonitor`/`GetScaleFactorForMonitor`（Win7 只有系统级 DPI，用 `GetDC`+`GetDeviceCaps` 如实计算）、
`SetProcessDpiAwareness`（映射到 Win7 `SetProcessDPIAware`）、`QueryUnbiasedInterruptTimePrecise`（映射到 Win7 `QueryUnbiasedInterruptTime`）、
`PowerDeterminePlatformRoleEx`（委托 `powrprof!PowerDeterminePlatformRole`）。
新增 `delayOrdinal` 数据行方式支持「按序数导入且系统缺该模块」的情形，不写一次性特例脚本。

### `GetCurrentThreadStackLimits` 实现回退的坑（修 `ProcessPrng` 后暴露的下一个断点，节点 15:39）

`ProcessPrng` 断点跨过后，node 模式走到 `0x62875b`（`0x80000003`）再停：那个函数在调 `DuplicateHandle` 之后调用
`GetCurrentThreadStackLimits`（Win8+ 的 `void` API，被 `shimimports` 移入 `win7fixups.dll`），随后立即检查输出缓冲非空
（为空则 `je` 进 `int3`）。kit 旧的回退实现用 `NtQueryInformationThread((HANDLE)-1, ...)` —— **`-1` 是进程伪句柄，线程伪句柄是 `-2`**
——导致 `STATUS_OBJECT_TYPE_MISMATCH`（`0xC0000024`），输出留 0，触发调用方 `CHECK`；且返回类型写成了 `BOOL`（真 API 是 `void`）。

现实现改为优先委托 `kernel32` 真导出（新系统），Win7 回退直接 `__readgsqword(0x10)`（StackLimit）和 `__readgsqword(0x08)`（StackBase）
读 TEB（真机 6.1.7601 已与 `GetCurrentThread()` 句柄的 `NtQueryInformationThread` 返回值核对一致，返回类型改为 `void`）。
`kit-smoke` 同时覆盖 `GetCurrentThreadStackLimits`（验证上下限非零、顺序正确且夹住局部变量地址），在强制模拟模式
（`KIMI_KIT_EMULATE_ONLY=1`）下于构建主机也能测这条回退分支。教训：**kit 里每个 Win8+ 回退函数都要有运行时语义测试**，
静态导入检查只能证明符号存在、不能证明实现能跑。

真机注意（本测试机实测）：这台机器的**官方桌面能跑是因为它被 VxKex-NEXT 通过 IFEO `FilterFullPath` 注入**
（`Kimi Code.exe` 加载 `kexdll.dll`/`kxcryp.dll`），不能当作裸 Win7 的参照；我们的社区版安装路径不匹配任何 `FilterFullPath`，
`probe.cmd :pre` 也会拒绝在带 IFEO `UseFilter`/`VerifierDlls` 的环境下测量，保证我们的结论是裸 Win7 的。
- 上游真实缺陷被抓到：`apps/desktop/native/screenshot-window-list/windows/main.cpp` 调用
  `SetProcessDpiAwarenessContext`（Win10 1703+），Win7 上会导致该辅助 exe 启动失败 → 由兼容层提供回退
  （映射到 `SetProcessDPIAware`）。

### 构建主机的坑（与目标系统无关，但会挡住复现）

- 本机 VS 是 `Microsoft Visual Studio8`（预览版），node-gyp 编译 `node-pty` 时报
  `MSB8040: 需要缓解了 Spectre 漏洞的库`。上游的 postinstall 会退回 node-pty 自带的 win32-x64 prebuild，
  所以流程不中断；但要**重链接** node-pty（让它带上我们的兼容处理）就必须装 Spectre 库或强制
  `GYP_MSVS_VERSION=2022`（已写进 `config/build.json`）。
- pnpm 10 默认不执行依赖的安装脚本。`20-build/0002` 把允许构建的依赖集合显式写进 workspace 配置，
  否则 Electron 二进制 / esbuild / native addon 会静默缺失，故障在打包或首启动时才出现。

- 本机到外网的 TLS 路径不稳定，而且**分工具**：git 与系统 `curl`（schannel）在设置 `HTTP(S)_PROXY=127.0.0.1:7890` 时握手失败
  （`unexpected eof` / `schannel: failed to receive handshake`），而不设代理时直连正常；node 的 `fetch` 两种情况都能通。
  因此 `windows-bash deps` 取 msys2 索引与包改用 node `fetch`，并把最近一次取到的索引缓存到 `vendor/downloads/msys2-index.html`
  （索引只在镜像发新版时变；包仍下载后校验 sha256，并把版本钉进 `vendor/manifest.json`，缓存不会掩盖变化）。
  复现打包流程时：`env -u http_proxy -u https_proxy ...`（带着代理跑会在 electron-builder 下载 Electron 时断掉）。
- electron-builder 下载 Electron 走的是 GitHub 的 release-asset 主机，这台机器上它不通（带代理也不通）：表现是停在
  「unpacking default Electron distribution」且无 CPU、无子进程、无连接。已加逃生口：
  `KIMI_WIN7_ELECTRON_DIST=<解包好的 electron dist>` 让打包直接用磁盘上的那份（`20-build/0005`）。electron-builder 会校验
  它的 `version` 与钉住的依赖一致 —— 改的是字节的来源，不是字节本身。本机可用的一份来自 `npm install electron` 的缓存：
  `tar -xf %LOCALAPPDATA%/electron/Cache/<hash>/electron-v<version>-win32-x64.zip -C .cache/electron-dist`。

## 尚未验证的部分（必须真机做）

到这里为止，两件事的**性质不同**，不要合并成一句「Win7 上跑不起来」：

1. **内置 POSIX shell**：缺口已经在二进制层闭合 —— `win7 relink` 换掉同模块内的可替名字，
   `win7 shimimports` 把需要 Win8+ 原语的两条描述符改归属到 `win7fixups.dll`，其余名字由 `make kit`
   生成的转发导出补足（每个转发目标都对照真实 6.1 导出表校验）。构建主机上：打包链路 0 unresolved，
   `bash.exe` 报出 5.3.15 并执行文件/管道/sleep 通过。**这还只在构建主机（Win11）上成立。**
   真机上必须跑 `make win7-hostprobe` 的 `shell` 步骤（期望 `SHELL_OK`）与 `start`/`launch`，
   因为 Win7 的加载器对前转件、对镜像基址、对等待原语的行为都可能不同。

2. **应用本体（Electron 45 / Chromium 14x）**：仍未判定。2026-12-21 那次真机 `0xC0000005` 不能算它的证据 ——
   那个包用的是会把 ImportAddressTable 搬走的导入改写策略，而我们已经在构建主机上证明「逐字节一致的导入目录
   换个地址」就足以让一个镜像拒绝加载。判定顺序因此是：先用当前策略重新打包，在构建主机上跑
   `win7 runcheck`（GUI 用 `alive` 探针）——它在任何 Windows 上都能暴露我们自己的补丁造成的问题；
   通过之后再到真机。只有真机上仍然崩，ADR-0004 的第 3 档（换运行时）才有被考虑的理由。

另外两条与运行有关的先验风险（清单见 `config/win7-surface.json`）：GPU/ANGLE 与 DWM 合成功能在
Win7 驱动上经常是失败点；ConPTY 在 Win7 上不存在，终端必须走 winpty 路径。这些不是导入问题，
需要真机结论才能定级。

写终端探针时踩到的一个**方法错误**（第一次判断是错的，留在这里作为记录）：

- 我先假设 OpenConsole.exe（node-pty 的 ConPTY 宿主）在包里 STATUS_DLL_NOT_FOUND 是因为它需要一份只在应用根目录的 DLL；
  把根目录的 d3dcompiler_47/ffmpeg 复制到它旁边后现象变了，我就写成了「上游打包缺陷」。
- 复核是否成立时发现：**它单独启动本来就没有意义**。OpenConsole 是被 ConPTY 以继承的句柄拉起的宿主进程，
  裸启动会得到段错误（rc=139）或加载错误，取决于控制台句柄；所以「裸启动失败」不是产品缺陷的证据。
- 结论：runcheck 不探测它（Win7 上没有 ConPTY，走的是 winpty-agent —— 那条**确实**被探测并通过）。
  这条记录留着，是因为它示范了同一个陷阱：把「我的测试方法不成立」误报成「被测对象有缺陷」。

- 包里的 node-pty ConPTY 辅助程序
  `resources/app.asar.unpacked/node_modules/node-pty/prebuilds/win32-x64/conpty/OpenConsole.exe`
  从自己的目录启动会 **STATUS_DLL_NOT_FOUND**：它需要的一份 DLL 只在应用根目录。把那批根目录 DLL
  （d3dcompiler_47 / ffmpeg / libEGL / libGLESv2 之一）复制到它旁边后它能正常启动。
- 为什么这不阻塞 Windows 7：Win7 没有 ConPTY，终端走的是 winpty 路径；
  `winpty-agent.exe --version` 是 runcheck 的探针之一。更强的那条也是：**用包内可执行文件以
  `ELECTRON_RUN_AS_NODE=1` 加载包内的 node-pty，并真的 spawn 一个 pty 读到输出（`PTY_OK`）** ——
  这才是在发布物里测「终端能力」，而不是测一个 `--version` 横幅；`.node` addon 用的 ABI、解析路径
  都和应用运行时一致。真机侧同一个动作在 `tests/smoke/win7/probe.cmd` 的 `terminal` 步骤里
  （`make win7-hostprobe` 会跑；批处理写法已在构建主机上用同样的引号干跑过，只差目标机没开机）。
  同一步骤里还有第二条探针：**把包里所有本平台会用到的 `.node` addon 逐个 `require`**
  **但这两条真机探针已被实测否证为无效**（2026-12-22 晚，写在 `reports/manual/win7-verdict.md`）：
  对**正在发布的产物**在 Win7 上跑 `ELECTRON_RUN_AS_NODE=1 … -e "…"` 与 `… script.js` 都是 `exit 3`、
  没有任何输出，连一个 `fs.writeFileSync` 都没执行；换成工作站产物则是 `0x80000003` 的断言。
  也就是说在 Win7 上这条路径根本不进入 node 求值，**谈不上**加载插件或起 pty。
  ⇒ 终端能力在 Win7 上的有效证据只能来自产品路径（应用在桌面会话里启动、内嵌 server 走 node-pty/winpty），
  即 `make win7-hostprobe`；`config/win7-run-probes.json` 里这两条已明确标注为**只在构建主机成立**的证据。（从 `process.execPath` 解析，
  其它平台的 prebuild 明确跳过）。ABI 不对、缺 VC 运行库、或导入表被我们改坏，都会在这里失败并**指名那个模块**。
  构建主机实测 `win7 runcheck` 5/5，其中 `NATIVE_OK 3/8`（这棵树里 8 个 `.node`，本平台 3 个，全部加载）；
  批处理形式也在构建主机干跑通过（同样 `NATIVE_OK 3/8`，exit 0）。
- 为什么仍然记下来：这说明上游包里的 ConPTY 辅助程序在任何 Windows 上都可能起不来，
  属于上游打包问题；要把它纳入门禁，必须先修打包（把需要的 DLL 放到它旁边），否则只会得到一个恒红的探针。

## 其它真实风险（清单见 `config/win7-surface.json`）

- **内置 POSIX shell**：上游用 `apps/desktop/build/windows-bash-packages.lock.json` 钉住一整套 msys2 包
  （`msys2-runtime` 5.x）。msys2 运行库自身有 OS 下限，必须实测后换一个 Win7 可用的版本组合，
  并把 lock 文件的变化做成 `20-build` 补丁（见 `docs/adr/0005-bundled-shell-floor.md`）。
- **终端**：ConPTY 是 Win10 1809+；Win7 上走传统管道路径（`plan.json` 的 `terminal.conpty=legacy`），
  `win7fixups.dll` 让 `CreatePseudoConsole` 明确返回 `ERROR_NOT_SUPPORTED`，调用方因此选择降级而不是崩溃。
- **GPU/合成**：Win7 的 DWM/ANGLE 组合与驱动黑名单很常见，默认加 `--disable-gpu-compositing`、
  `--disable-direct-composition`；`@xterm/addon-webgl`、`@rive-app/canvas` 需要 canvas 后备路径。
- **DPI**：只有系统级 DPI；`GetDpiForWindow` 由 `GetDeviceCaps` 提供近似值，代码不得假设 per-monitor v2。
- **长路径**：上游测试语料里有超过 260 字符的路径（检出时会报 `Filename too long`，工具已开
  `core.longpaths`）。Win7 没有长路径支持，**安装目录与用户数据目录的深度必须保持可控**，
  这条要在 smoke 测试里检查会话文件路径长度。
- **OS 版本探测**：只用 `RtlGetVersion`（`win7fixups.dll` 里重导出为 `KimiCompatGetVersion`），
  不用会被 shim 影响的 `GetVersionEx`。

## CI 抓到过的真实问题（这套门禁的价值）

1. **兼容层自己引入了 UCRT**：CI 上的 MinGW 与开发机不是同一个构建，`-static -static-libgcc` 仍然把
   `libucrt.a` 的 api-set 引用带了进来（`api-ms-win-crt-heap/-runtime/-stdio/-string/-private`）。
   一个需要 UCRT 的「UCRT 替代品」不成立。修法：`-nostdlib` + 无入口（这个 DLL 在 attach 时什么都不做），
   并把手写的字符扫描替代 `wcsrchr`。修完 self-check 与冒烟都通过。
2. **冒烟测试测错了对象**：在 Win8+ 主机上按路径加载 api-set 名字，加载器会解析到系统实现，
   于是测的是宿主而不是我们的代码。现在语义测试直接从 `win7fixups.dll` 取符号，前转件的内容由
   `make kit` 静态校验（每个 forward 目标必须是 win7fixups 的导出，新增 PE 导出表读取器）。
3. **依赖的安装脚本被 pnpm 默认跳过**：不加 `onlyBuiltDependencies`，Electron 二进制与 native addon
   会静默缺席，故障推迟到打包或首次启动。

4. **搬动导入表把一个能通过的包变成了启动即断点的包**（2026-12-22）。所有静态门禁都是绿的
   （`win7 imports` 未覆盖 0、`depends` 0 failing、`win7 graph` 两条链 0 unresolved），但 `win7 runcheck` 抓出两件真事：
   - 主程序启动后停在自己的启动路径里（STATUS_BREAKPOINT 0x80000003）。原因是名字字符串被放进了「没有被导入结构引用」的 .rdata 洞里 ——
     MSVC 的 .rdata 是密的，洞也是别人的数据。现在只占用**节里 VirtualSize 之外的文件支撑尾巴**（加载器今天根本不映射这些字节），
     并要求它是零、只把 VirtualSize 抬到需要的程度、绝不超过下一个节的 RVA。
   - 内置 shell 的 bash.exe 在换了当前目录后 0xC0000135：加载器按**被启动的可执行文件所在目录**搜索，
     而 agent 跑 shell 命令时的当前目录是用户的工作区。修法：afterPack 把 kit 同时铺到 `resources/windows-bash/usr/bin`，
     并且 runcheck 从**中性目录**启动探针，避免当前目录恰好是应用根目录造成的假通过。
5. **代理会改变结论**：同一个流程带 `HTTP(S)_PROXY` 时 git 与系统 curl 的 TLS 握手失败，不带则正常（见上一节）。
   记录这一点是因为「构建失败」与「打包不可复现」常常其实是同一台机器上的网络路径差异。
## 发布门禁

1. `make kit` → 兼容层自身必须通过 `win7 imports`（0 缺失符号、0 UCRT 导入），且每个前转件
   的转发目标都必须在 `win7fixups.dll` 的导出表里。由 `shimimports` 生成的转发导出还要**逐个对照真实的
   6.1 导出表**（`checkForwardTargets`）：描述符改归属之后，扫描器会把「来自随包模块的导入」当作构造上已经
   满足，一个我们没见过的缺口正好藏在这里 —— 那时 kit 会转发到 OS 根本没有的名字，镜像要到加载才失败。
2. `make win7-graph --root <解包目录> --entry <exe>` 是**主门禁**：沿加载链逐条解析导入，系统模块查真实的 6.1 导出表，
   随包模块查该模块自己的导出表；读不回导入目录算失败；已知未修的缺口必须在
   `config/win7-known-open.json` 里带理由列出（`KNOWN OPEN` 会被打印，不计为失败也不被抹掉）。
3. `make win7-runcheck DIR=<解包目录>`：静态门禁看不出「表被搬走了」这种情况 —— 实测过：逐字节一致的导入
   目录换到别的地址、只改 data directory，镜像就拒绝加载。runcheck 把被改写过的镜像**真的启动**：shell 用
   `exec` 探针（必须打印期望内容），GUI 程序用 `alive` 探针（必须活到超时）；退出码是加载器状态码
   （0xC0000135 / 0xC0000139 / 0xC000013A / 0xC0000005 …）即失败。探针清单在 `config/win7-run-probes.json`。
4. `make gate`（`YY.Depends.Analyzer /Target:6.1.7600`）只作为第二意见：`/IgnoreReady` 会跳过「YY-Thunks 有桩」的 API，
   正是我们自己负责提供的那些。不加该参数时它与 graph 一致（`Yes` 只表示有桩，不表示 Win7 支持）。
   （分析器与导出转储由 `make vendor` 取回，已固定 sha256）。
5. `make win7-symbols`：API 表与真实导出转储不矛盾。
6. 真机 Win7 SP1 x64 smoke：启动、BYOK 发消息、编辑文件、跑 shell 命令、打开终端、截图、
   退出后无 SxS 错误；矩阵见 `tests/smoke/win7/checklist.md`。

真机不是手工流程：`node tools/cli.mjs win7 hostprobe`（`make win7-hostprobe`）通过 SSH 驱动
`tests/smoke/win7/probe.cmd`，依次做：snapshot（身份面是否与官方版隔离）→ 静默安装 → `kit`（兼容层在真机上的
行为）→ `shell`（内置 bash 版本 + 真实命令 + 辅助工具）→ `start`（直接启动 + `--enable-logging`，并打开 WER
LocalDumps 以便崩溃留下 dump 与故障模块）→ `launch`（用 Task Scheduler 投到交互会话：Windows 上 SSH 是 session 0，
GUI 进程不会出现在桌面上）→ fingerprint → `events`（Application 日志里的 APPCRASH/故障模块）→
`collect`（dump 列表 + 应用自己写的日志）→ cleanup。结果写入 `reports/manual/win7-hostprobe-*.md`。`WIN7_HOST` / `WIN7_DEST`
环境变量可改目标机器与目录。

### 扫描器自己的两个已知不足（真机跑出来的）

1. 对**随包分发的 DLL** 的导入，现在只是「跳过」，没有去查那个文件自己的导出表：
   `msys-z.dll!compress`、`msys-zstd-1.dll!ZSTD_*` 这类条目因此语义不清（可能是名字确实不在那里面）。
   修法：用已有的 PE 导出读取器，把「来自自带模块的导入」改为按该模块的导出表判定。
2. ~~`ntdll.dll!RtlWaitOnAddress` / `RtlWakeAddressSingle` 是真实的 Win7 缺口（ntdll 是系统模块，前转件不管用）。~~
   已解决（2026-12-22，构建主机）：整条描述符改归属 + 生成转发导出，见上面「第三层的另一半」。
   真机上是否同样可用仍未测——`config/win7-known-open.json` 只有在打包链路复验（graph 0 unresolved +
   真机 `probe.cmd shell`）之后才删。
3. `msvcrt.dll!__p___initenv` 等 5 个名字只出现在 msys 的冷门辅助程序（`getprocaddr*.exe`）里：
   要么从包里去掉这些工具，要么承认它们在 Win7 上不可用；不该假装通过。
