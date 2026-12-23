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
其中 msys-2.0.dll 那条属于「上游内置 shell 自身的 Win7 原语缺口」，见 `docs/adr/0005-*`：
导入表重写配合 kit 实现后，其运行时行为（bash、辅助工具、文件往返）已在裸 Win7 真机验证通过。

## 第三层的另一半：把整条导入描述符改归属（`make win7-shimimports`）

有的名字 Win7 的任何系统模块都没有（内置 shell 运行时的 `ntdll!RtlWaitOnAddress`、
`RtlWakeAddressSingle`、`kernel32!PrefetchVirtualMemory`），原位改名解决不了，只能让**另一个模块**
来回答这条导入。加载器按描述符归属的模块查找名字，而描述符只有一个名字字段 —— 所以
`tools/win7/shimimports.mjs` 改的是描述符的 Name：让它指向我们模块的名字字符串。字符串写在节里
**证明是死空间**的位置：只占用 `VirtualSize` 之外、所有字节为 0、且扩展后 `VirtualSize`（按 8 对齐）不超过该节 `rawSize` 与下一节 VA 上限的空间（`findSafeSlot`；新增或重写段名时也优先非可执行节），
写完把该节 header 的 `VirtualSize` 更新为新占用末尾并逐槽重算校验（放不下就带原因拒绝，绝不碰 live 数据区或 IAT/INT 数组）。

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

不能改归属的情况（一律带原因拒绝，不静默通过）：静态描述符含按序号导入（序号属于原模块 ——
`ws2_32!GetAddrInfoExCancel` 因此走 relink 原位改名；delay-load 描述符另有专门处理，见下文「延迟加载」小节，
Win7 已能满足的 delay-load 描述符也原样保留）、没有足够可声明的节尾死空间，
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
补充不变量：`procprng` 只会原位改写源 `bcryptprimitives` 字符串，从不改写已写着 `win7fixups.dll` 的字符串字节；对已存在的
`win7fixups.dll` 字符串，允许额外的 xref 是经 IAT 核实模块句柄调用 + `GetProcAddress` 且函数名属于 kit 实际导出的动态查找站点
（`win7 lookup` 引入的站点），其它引用仍拒绝；`procprng` 的 `sites` 计数仍只统计 checked ProcessPrng 站点。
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

## 动态查找与语义回退（Win7 已导出但行为/参数子集不同，或运行期 GetProcAddress 解析）

这一层缺口**静态 `win7 graph`/`win7 imports` 看不到**：它们要么不进导入表（运行期 `GetProcAddress`），要么 Win7 系统 DLL
本身导出该函数名（只是参数子集/信息类/语义不同）。因此除了导入表闭合门禁，我们把每一处都固化成 afterPack 改写 + `package-check`
读发布物的断言 + `kit-smoke` 运行时语义测试。决策与 VxKex 源码对照细节见 `docs/adr/0009` 与 `docs/adr/0010`。

### 1. `GetHostNameW`（libuv `uv_os_gethostname` → `UV_ENOSYS`，`win7 lookup`）

- **实测**：修过 `ProcessPrng` 与栈边界后，node 模式 `-e`/脚本/`-p` 已在裸 Win7 上 exit 0；但 GUI 主进程写 `[launch]` 日志后立即
  `unhandledRejection`：`SystemError [ERR_SYSTEM_ERROR]: uv_os_gethostname returned ENOSYS`，随后只剩主进程+crashpad 空转、无窗口。
  根因：libuv `uv_os_gethostname` 在运行期做 `GetModuleHandleW(L"ws2_32.dll")` + `GetProcAddress("GetHostNameW")`
  （Electron 45 主程序里 UTF-16 `L"ws2_32.dll"` 唯一的 `lea` 引用在 RVA `0x36146a0`），而 `GetHostNameW` 是 **Windows 8（6.2）** 才有的导出
  （6.1 导出转储无、6.2 有、Win7 真机 `GetProcAddress` 为 NULL，而 Win7 `gethostname` 正常返回主机名）。libuv 在指针为 NULL 时返回 `-4054`
  （`UV_ENOSYS`），桌面 controller 模块顶层调用 `os.hostname()` 直接 rejection。
- **为什么不用 `procprng` 原位改模块字符串**：`L"ws2_32.dll"` 还有其它潜在调用者，原位覆盖会把别人也指到 kit。
- **修法**（`tools/win7/lookup.mjs`，CLI `win7 lookup`；afterPack 对主 exe 执行）：
  只把匹配「`lea` 模块字符串 → IAT 证实 `call GetModuleHandleW/LoadLibraryW` → 窗口内 `lea "<procName>"` → IAT 证实 `call GetProcAddress`」
  站点的 `lea disp32` 改指到**另起一段**写入非可执行节尾的 UTF-16 `L"win7fixups.dll\0"`，原字符串字节和其它 `lea` 一律不动；
  重跑复用已有槽位，二次运行 `changed=0` 且字节完全一致（已在真实 250MB exe 内存副本验证只命中 1 处且幂等）。
  `procprng` 同步允许已存在的 kit 字符串槽上有「已核实 kit 导出函数」的动态查找 xref（源字符串仍严格全查），互验 `changed=0`。
  kit 的 `GetHostNameW` 先 `KIM_REAL` 委托，Win7 回退用 `ws2_32!gethostname`（未初始化 Winsock 报 `WSANOTINITIALISED` 时临时 `WSAStartup` 并配对 `WSACleanup`）
  + `MultiByteToWideChar`（兜底 `GetComputerNameW`），返回 `0` 成功 / `-1` 失败并设 `WSASetLastError`；连 Win11 真 `GetHostNameW` 在未初始化 Winsock 时
  也返回 `-1`（`kit-smoke` 实测抓到），所以委托分支同样加了 `WSANOTINITIALISED` 重试。
- **门禁与真机结果**：`win7-missing.json` `functions` 第 85 行 `GetHostNameW`（`appliedBy: "lookup"`，`win7 symbols` 85 行零矛盾）；
  `package-check` `mustRouteLookup` 断言主 exe 该动态查找全部指向 kit 且 kit 导出 `GetHostNameW`；`kit-smoke` 双模式测它。
  **真 Win7 实测**：干净安装包（sha256 `c34d6277…`）在 `ELECTRON_RUN_AS_NODE` 下执行脚本调用 `os.hostname()` 返回 `azusa-PC`、退出码 0。

### 2. 进程 mitigation 查询与设置（`GetProcessMitigationPolicy` / `SetProcessMitigationPolicy`，均 Win8 新增）

- `GetProcessMitigationPolicy`：Win7 `kernel32` 不导出（已移到 kit）。Chromium mitigation 掩码构建在 RVA `0x35be7a9` 调用 policy 5 后
  `test eax,eax; je int3`（`0x35be86d`）。原 `fail-open` 返回 FALSE 使主进程在 `app-ready` 前 int3。现 Win7 回退把调用方缓冲用 volatile
  字节循环清零并返回 `TRUE`——Win7 进程本来就没有这些 mitigation 标志，全 0 活动掩码是如实答案；表行 `strategy: "emulate"`。
  `process_mitigations.cc` 的 `CanSetProcessMitigationsPostStartup` 只看静态白名单常量，不受该查询掩码影响（已核对源码）。
- `SetProcessMitigationPolicy`：同为 Win8 导出。Chromium 沙盒 `process_mitigations.cc:88` 的 `SetProcessMitigationPolicyInternal` 用
  `PCHECK` 检查返回值，在 GPU 子进程 `LockDownSecurityMitigations` 阶段调用（二进制包装 RVA `0x34b1030`），返回 FALSE 会触发 fatal `NOTREACHED`。
  现 Win7 回退按 VxKex x64 Win7 的已验证做法返回 `TRUE` 确认设置请求（查询接口仍报零活动位，不声称底层原语存在）；两者在 Win8+ 均经 `KIM_REAL` 走真 kernel32。
- `kit-smoke` 覆盖两者（强制模拟走回退，默认模式测委托不崩/符合平台行为），本地双模式与真 Win7 均 PASS。

### 3. `DuplicateHandle` 段句柄只读语义（Win7 已有导出，行为比 Win8+ 宽松）

- **跨系统对照实验**（`dup-semantics3.c`，严格按 `base/memory/platform_shared_memory_region_win.cc` 创建步骤）：
  空 DACL 创建 `PAGE_READWRITE` 段 → 缩减权限复制 → `ConvertToReadOnly`（`FILE_MAP_READ|SECTION_QUERY`，`GrantedAccess=0x5`）→
  再用 `DuplicateHandle(..., FILE_MAP_WRITE, FALSE, 0)` 检查只读性：**Win11 返回 `FALSE`（`err=5` `ERROR_ACCESS_DENIED`）；Win7 返回 `TRUE` 且能 `MapViewOfFile` 出可写视图**。
  因此 Chromium `CheckPlatformHandlePermissionsCorrespondToMode`（`is_read_only = !success`）在 Win7 把只读句柄误判为可写，
  `TakeOrFail` 返回错误使上层 `CHECK` 在 RVA `0xc35e23` `int3`（`[env]` 日志后、`window-created` 前）。
- **修法**（kit C `DuplicateHandle`；因 Win7 已导出它，不进 `functions`，靠 `kit/build.mjs` 的「C 源 `__declspec(dllexport)` 名字跳过 `.def` 前转」规则自动接管已搬到 kit 的 IAT 槽）：
  Win8+ 直调真函数；Win7 下只拦截「非 `DUPLICATE_SAME_ACCESS`、请求写位 `0x2`、源进程为本进程、非伪句柄、`NtQuerySection` 确认是段句柄、
  `NtQueryObject(ObjectBasicInformation, len=56)` 读到源 `GrantedAccess` 不含写位」的情形——不调用会漏出写权限的真函数，直接返回
  `FALSE` + `ERROR_ACCESS_DENIED`（与 Win8+ 行为一致，且不在 Win7 上留下可被滥用的可写复制句柄）；其余全部原样透传。
- **验证**：`kit-smoke` 测拒绝写复制 + 正常只读复制与 `SAME_ACCESS` 不受影响，真 Win7 PASS；真机 GUI 已越过 `0xc35e23` 并写出 `window-created`。

### 4. User-Agent client hint 的 pre-WIN10 `NOTREACHED`（`win7 useragent` PE 分支补丁）

- Chromium `components/embedder_support/user_agent_utils.cc` 的 `GetUniversalApiContractVersion()` 只用于 `Sec-CH-UA-Platform-Version` /
  `userAgentData.platformVersion`（源码注释明写不用于运行环境检测，函数注释写「Otherwise, returns 0」）。它在 `Kernel32Version() <= WIN10_RS4` 时调用
  `GetPreRS5UniversalApiContractVersion()`，后者把 `WIN10(7)..WIN10_RS4(12)` 映射为 1..6，其余直接 `NOTREACHED()`。
  Win7 的 `Kernel32Version` 枚举为 4，导致真机在 `[env]` 日志后于 RVA `0x352d592` `int3`（minidbg2 抓到 `rbx=4`）。
- `tools/win7/useragent.mjs`（afterPack `20-build/0008` 对主 exe 执行）只改可执行节内唯一匹配的 25 字节块：原 `call` 字节不动，
  `eax < 7`（pre-WIN10）时令 `major_version = 0`、`minor_version = 0`（输出 `"0.0.0"`——如实报告 Win7 无 Win10 UAP 契约，不伪装成 Win10），
  `eax` 在 7..12 时保持原 `eax-6` 映射不变；重算 `jmp` 的 `rel32` 跳回原格式化代码。已用 `objdump` 核对每条跳转落在指令边界且后续指令完好。
- `package-check` 的 `mustPatchUserAgentHint` 在发布物上复核；单测覆盖幂等与拒绝误改非可执行节。真机已越过该点并写出 `window-created`、`server-start`。

### 5. 沙盒子进程创建与早期沙盒锁定（借鉴 VxKex，但不注入、不伪造 verifier）

VxKex 的方法经过完整源码核对（见 `docs/adr/0010` 对照表）：它的 `Ext_UpdateProcThreadAttribute` 跳过 `ERROR_NOT_SUPPORTED` 属性，
`SetProcessMitigationPolicy` 在 x64 Win7 返回 `TRUE`；而它**不实现** `ProcessHandleTable`（类 58）枚举，官方进程之所以不报句柄清理失败，
是因为 VxKex 的 IFEO `VerifierDlls` 把 `verifier.dll` 装进了进程，碰巧触发 Chromium `HandleCloserAgent` 开头「加载了 Application Verifier 就跳过清理」的分支。
我们不装/伪造 `verifier.dll`，而是让 Win7 原生清理逻辑真正工作：

1. **沙盒 `STARTUPINFOEX` 属性（`SBOX_ERROR_PROC_THREAD_ATTRIBUTES = 17`）**：
   子进程 `StartSandboxedProcess` 返回 17 时 GPU/renderer 直接 `launch-failed`（连子进程都没创建成功），GPU 失败 9 次后主进程
   `FATAL gpu_data_manager_impl_private.cc:389 GPU process isn't usable. Goodbye.`。源码根因在 `StartupInformationHelper::BuildStartupInformation`
   遇到 `JOB_LIST`、`SECURITY_CAPABILITIES`、`ALL_APPLICATION_PACKAGES_POLICY`、`CHILD_PROCESS_POLICY` 失败直接 `return false`。
   Win7 实测这 4 项加 `COMPONENT_FILTER` 的 `Update` 都返回 `ERROR_NOT_SUPPORTED(50)`，而 `HANDLE_LIST` 与 `MITIGATION_POLICY` **在 Win7 原生成功**。
   kit `UpdateProcThreadAttribute`（C 实现自动替代 kit 前转）先真调（保留原生 `HANDLE_LIST` 等属性），仅在 `ERROR_NOT_SUPPORTED(50)` 时按 VxKex 规则跳过返回 `TRUE`
   （`MITIGATION_POLICY` 额外做掩码/size 重试一次），非 `ERROR_NOT_SUPPORTED` 错误原样报错。部分列表交给 `CreateProcess` 的有效性已用可继承句柄实验在 Win11 与 Win7 双双证实
   （`init(8)` 只填 1 项或 0 项都能起 `cmd` 并拿到退出码 42；早期 `err=87` 是测试放进不可继承句柄造成的假失败）。真 Win7 `kit-smoke` 与真机子进程创建均已验证越过 `17`。
2. **`ProcessHandleTable`（`PROCESSINFOCLASS = 58`）→ renderer `SBOX_FATAL_CLOSEHANDLES = 7010`**：
   子进程能创建后，renderer 进入 `TargetServicesBase` 的 `CloseOpenHandles` 时，`HandleCloserAgent` 调 `NtQueryInformationProcess(类 58)`；
   Win7 `ntdll` 实测返回 `0xC0000003`（`STATUS_INVALID_INFO_CLASS`），Chromium 随即 `TerminateProcess(7010)` 自杀（`childdbg` 捕获 `exitCode=7010`、无 `int3`）。
   - 落点：`config/win7-missing.json` 顶层 `"semanticRedirects"` 声明 `NtQueryInformationProcess`（host `ntdll.dll`，kit `win7fixups`，`win7table.mjs` 校验）；
     `shimimports` 的 `shimPlan()` 并入它，把主 exe 的 `ntdll.dll` 静态描述符（实测仅 8 个按名导入、0 个序数导入）整条 `szName` 改指到 `win7fixups.dll`
     （`pIAT`/`pINT`/槽位地址不动），其余 7 个槽由 kit `.def` 前转回 `ntdll` 并对照 6.1 导出表校验；`NtQueryInformationProcess` 由 kit C 实现导出（非前转）。
   - kit C 实现只在「Win7（或模拟模式）+ 本进程句柄 + 类 58」时用 Win7 原生 `NtQuerySystemInformation(SystemHandleInformation=16)` 枚举句柄表
     （布局经运行时验证：条数 ULONG 在 `+0`、条目从字节 `+8` 起每条 24 字节、`UniqueProcessId` USHORT 在条目 `+0`、`HandleValue` USHORT 在 `+6`；
     实测枚举出的本进程句柄数与 `GetProcessHandleCount` 完全相等），筛出本进程句柄输出 `uint32_t` 数组与字节长度；其它 info class 和 Win8+ 原样调真 `ntdll` 函数。
     这样 Chromium 的沙盒句柄清理**真实执行**（不靠伪造 verifier 跳过清理），清理动作本身用的 `SetHandleInformation`/`CloseHandle` 等都是 Win7 原生 API。
   - `package-check` 的 `mustImportFromKit` 在发布物断言 `NtQueryInformationProcess` 已从 `win7fixups.dll` 导入且不再从 `ntdll.dll` 导入、kit 以非前转实现导出它；
     `kit-smoke` 测类 58 枚举能找到刚创建的两个已知句柄且类 20 透传准确。
   - **排错教训（已废弃并删除的工具）**：曾尝试写 `importname.mjs` 只把 `ntdll.dll` 描述符里该槽的名字改成 kit 的另一个导出名，结果 Win7 报
     `0xC0000139`（`STATUS_ENTRYPOINT_NOT_FOUND`）——因为导入项的名字必须到**所属描述符声明的模块**（`ntdll.dll`）里去找，只改函数名不改模块归属必然找不到。
     该工具与其接线、单测已全部删除，改用上文复用 `shimimports` 的整条描述符归属方案。

### 6. edition 运行期内联与首行 bootstrap（与 Win7 启动链的交互，详见 `docs/adr/0009`）

除了原生 API 缺口，桌面启动还在模块顶层调 `os.hostname()`、读 `KIMI_CODE_HOME` 与 `userData`，因此身份/特性矩阵必须在任何 chunk 求值前就位。
已修复两处 bundler 行为差异（均有发布物断言）：
- `define` 只替换裸标识符：`edition()` 与 `injectedPlan()` 改读裸 `__KIMI_EDITION__` / `__KIMI_WIN7__`（不再读 `globalThis.`），
  `detectHost` 的 `maxWindowsVersion` 改为包含上界；否则 `autoUpdateEnabled()` 曾因 `FALLBACK.id === 'unspecified'` 返回 `true` 使 `00-edition/0004` 守卫失效。
  `package-check` `mustContain` 在主进程非 bootstrap 代码与 renderer 代码里断言内联了社区身份与 Win7 开关。
- rolldown CJS 输出把 chunk `require()` 提升到模块语句之前：进程身份与 Win7 命令行开关由 `companion/build` 生成的自包含
  `out/win7-bootstrap.cjs` 承担，经 `tsdown` 的 main `banner` 输出 `require("./win7-bootstrap.cjs");` 放在 `main.cjs` 最顶端；
  `package-check` `mustRequireFirstInArchive` 断言它是 `main.cjs` 的第一个本地 `require`。真机已证实社区日志写入 `~/.kimi-code-community`、
  `userData` 用 `%APPDATA%\KimiCodeCommunity`、Win7 降级开关已应用，且官方主日志零社区 PID 写入（完全分离实测成立）。

## 真机验证结论与剩余边界（2026-12-22 最终干净安装包复核后更新）

以下结论全部来自最终干净 `build package` 产出的安装包 `kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe`
（148,620,784 字节，sha256 `1fb055be3da914fd1b1817f5d5987de52c89794d8dce63b4e5ce4b6efc059240`）在 `192.168.0.107`（Windows 7 SP1 x64，`6.1.7601`）上的实测：
**无 VxKex**（所有 `probe.cmd` 步骤 `PRECONDITIONS_OK`；GUI 7 个进程 `kexdll`/`verifier`/`kxcryp` 模块数均为 0），
**安装后零手工替换文件**（已装 `KimiCodeCommunity.exe` sha256 `304e2869cee65ef3fefe36becefd534f6416f29f4ff84d5bae6edabc3c76c52a` 与构建目录 `win-unpacked` 完全一致）。

1. **内置 POSIX shell 与文件工具（真机已验证）**：`probe.cmd shell` 通过——bash `5.3.20(2)-release`、`SHELL_OK`、
   `MSYS_NT-6.1-7601 3.6.11-00eb8435.x86_64`（保持上游 msys2-runtime 3.6.11 不降版本）、`ALL_HELPER_TOOLS_OK`（bash 内部启动 ls/grep/sed/tar 等全过），exit 0。
   另测 bash `--noprofile --norc` 下文件写入→读回校验→删除往返通过（`FILE_ROUNDTRIP_OK`，exit 0）。上游 lock 里 msys 运行时的 Win8 原语缺口
   由 relink + shimimports + kit 前转/实现吸收（见 `docs/adr/0005`）。
2. **终端与原生 addon（真机已验证）**：`probe.cmd terminal` 在干净安装包上 `TERM_OK`（包内 node-pty 在包内运行时里通过 winpty 0.4.4-dev 真起 `cmd` 读到输出，exit 0）
   与 `NATIVE_OK 3/8`（所有本平台 win32-x64 `.node` addon 在发布运行时里加载成功，exit 0）。`os.hostname()` 在 `ELECTRON_RUN_AS_NODE=1` 下返回 `azusa-PC`（exit 0）。
   这同时推翻了早期「Win7 上 `ELECTRON_RUN_AS_NODE` 一律 exit 3、不进入 node 求值」的误判（当时读数来自文件路径不存在或 `ProcessPrng` 未修复的旧包）。
3. **GUI 产品路径（真机已验证通过）**：不带 `--user-data-dir` 覆盖、参数仅 `--enable-logging`，经一次性计划任务在交互 Session 1 启动 45 秒后采样
   （完整证据：`reports/manual/win7-gui-clean-2026-12-22T11-36Z.md`；A 组 hostprobe 报告：`reports/manual/win7-hostprobe-2026-12-22T11-33-06Z.md`）：
   - **7 个社区进程在 Session 1 全部存活**（主进程、crashpad-handler、gpu-process、network utility、3 个 renderer），主进程 `Responding=True`；
     `win7fixups.dll` 在 **7/7** 进程加载。ConPTY 在 Win7 不存在，按 `plan.json` 降级到 winpty，产品终端路径实测可用。
   - **GPU/合成降级生效**：`--disable-gpu-compositing --disable-direct-composition` 被应用（`[win7-compat] degraded for Windows 6.1 ... needsCompatKit:true`），
     GPU 进程存活，日志报 `gpu_compositing:disabled_software`，窗口与页面正常绘制（未再触发 GPU 崩溃或白屏看门狗重载）。DPI 按系统级处理（`devicePixelRatio=1.5` 正常）。
   - **主窗口真实可见**：在 Session 1 内 `EnumWindows` 实测 `hwnd=262650`、`Chrome_WidgetWin_1`、标题 `Kimi Code`、`IsWindowVisible=1`、最大化（`-11,0-1931,1035`）。
     （SSH 位于 Session 0，跨会话直接查 `EnumWindows`/`MainWindowHandle` 会看不到该窗口，属会话隔离而非无窗口。）
   - **日志与启动检查全过**：`window-created` → `embedded server listening on http://127.0.0.1:50731` 与 `connected` → `app://renderer/index.html` 加载完成 →
     `ui-mounted` → `auth.check ok` / `server.health ok` / `server.models ok` / `server.server-meta ok` / `config.load ok` / `sessions.* ok` → **`ui-ready at=+3077ms`**；
     无 `0xC0000005`、无 `renderer gone`、无 `FATAL`。
   - **与官方完全分离**：社区只写 `~/.kimi-code-community` 与 `%APPDATA%\KimiCodeCommunity`；官方主日志前后均 731,971 字节（0 行追加），官方 `Kimi Code.exe` 保持 7 个进程。
4. **仍然保留的边界（如实写明，未写成已完成）**：
   - 未给社区版配置模型 provider / BYOK 凭据（也未借用官方凭据），因此未实测真实 LLM 对话 turn；已验证到 `ui-ready` 的启动链、内嵌 server 各启动接口与 shell/终端/文件工具。
   - 社区日志里 `Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"` 是上游 `resolveWindowsBashEnv` 在系统 Git Bash 通过 `checkSystemBash` 时的正常优先选择；内置 shell 本身已由 `probe.cmd shell` 单独证明在裸 Win7 可用。
   - 两个全局快捷键 `Shift+CommandOrControl+Space`/`S` 在测试时被同机运行的官方实例占用，社区日志记 `already taken` 警告并继续运行（多实例共存时的正常表现）。
   - 产物未做代码签名。

写终端探针时踩到的一个**方法错误**（第一次判断是错的，留在这里作为记录）：

- 我先假设 OpenConsole.exe（node-pty 的 ConPTY 宿主）在包里 STATUS_DLL_NOT_FOUND 是因为它需要一份只在应用根目录的 DLL；
  把根目录的 d3dcompiler_47/ffmpeg 复制到它旁边后现象变了，我就写成了「上游打包缺陷」。
- 复核是否成立时发现：**它单独启动本来就没有意义**。OpenConsole 是被 ConPTY 以继承的句柄拉起的宿主进程，
  裸启动会得到段错误（rc=139）或加载错误，取决于控制台句柄；所以「裸启动失败」不是产品缺陷的证据。
- 结论：runcheck 不探测它（Win7 上没有 ConPTY，走的是 winpty-agent —— 那条**确实**被探测并通过）。
  这条记录留着，是因为它示范了同一个陷阱：把「我的测试方法不成立」误报成「被测对象有缺陷」。

## PowerShell 2.0 终端进程枚举兼容（补丁 `10-win7/0002`，真机实测）

上游 `apps/desktop/src/main/terminal/processes.ts` 的 `readTerminalProcesses("win32")` 用
`Get-CimInstance Win32_Process ... | ConvertTo-Json -Compress` 枚举终端子进程与启动时间（供终端活动状态显示）。
真机实测本机 Windows 7 自带 PowerShell 版本为 **2.0**：`Get-CimInstance` 与 `ConvertTo-Json` **都是 PowerShell 3.0 才引入的 cmdlet**，
在 PS 2.0 中均不存在（`ConvertTo-Json` 报 `not recognized`），原命令在 Win7 上必然失败。上游调用方虽会 catch 并降级为
`state: "unknown"`（不崩溃，但终端「正在运行什么命令」指示失效），本项目选择把该能力补齐：

- 补丁 `10-win7/0002-powershell-2-process-fallback.patch` 先执行上游原命令（**Win8+ / PowerShell 3+ 行为逐字节不变**，上游 `processes-windows.test.ts` 在 CI 上走该分支）。
- 首次调用失败时回退到 `Get-WmiObject Win32_Process` 计算 `ProcessId`/`ParentProcessId`/`Name`/`StartedAt`（Unix 毫秒整数，空值 `$null`），
  用 `.NET System.Web.Script.Serialization.JavaScriptSerializer` 序列化，并以 **`[Console]::Out.Write(...)`** 直接写标准输出。
- 为什么不用 `Write-Output`：PS 2.0 真机实测 `Write-Output` 会把长 JSON 按控制台宽度折行插入 `\r\n`（实测在 `"StartedA\r\nt"` 处断开导致 JSON 解析报错）并带 BOM；
  `[Console]::Out.Write` 绕开格式化器，真机实测输出首字节 `[`（无 BOM）、内部 0 个 CR，91 个进程全部字段合法且 `StartedAt` 为安全整数，可直接交给上游 `parseWindowsProcesses`。

## PowerShell 7.2.24 随包默认选项与卸载锁 PS 2.0 修复（2026-12-23 真机验证）

- **安装器形态**：补丁 `20-build/0009` 将 `nsis.perMachine` 设为 `true`，manifest 为 `RequestExecutionLevel admin`（UAC 管理员授权），默认路径 `C:\Program Files\KimiCodeCommunity`；向导通过 `customPageAfterChangeDir` 增加一个**默认勾选**的 PowerShell 7.2.24 LTS 安装选项，离线嵌入官方原版 MSI（经 `vendor/manifest.json` 锁 sha256 并在 `config/build.json` 配方中先 `vendor fetch`）。
- **MSI 前置条件绕过机制（不改 MSI 字节）**：官方 PowerShell 7.2.24 MSI 的 `LaunchCondition` 为 `Installed OR PWRSHPLUGIN_VERSION`（查 WinRM 插件 `pwrshplugin.dll`，仅用于远程处理），而安装序列中的 `EnablePSRemoting` 默认因 `ENABLE_PSREMOTING` 未设为开而不执行。安装器给 `msiexec` 传 `PWRSHPLUGIN_VERSION=4.0.0.0` 满足该属性检查，`/qn /norestart USE_MU=0 ENABLE_MU=0` 静默安装。真机 WMF 2.0 Win7 实测 `msiexec` 退出码 0，系统 `powershell.exe` 仍为 2.0。
- **卸载边界与版本规则**：卸载器不包含任何 PowerShell 卸载代码；PowerShell 7 保留其官方 MSI 安装和 Windows 自己的卸载项。`v0.2.1` 起默认规则为：未装则安装、低于 `7.2.24` 运行 MSI 原地升级、**等于 `7.2.24` 默认跳过保留**、高于 `7.2.24` 保留不降级；显式传 `/KIMI_REINSTALL_PS72`（或 `/KIMI_REINSTALL_BUNDLES`）时才对相等版本执行 `REINSTALL=ALL REINSTALLMODE=vamus` 修复重装（高版本不降级）。处理动作写入应用注册表键 `KimiLastPs72Action` 与 `KimiLastPs72MsiExit`。构建机 `install-check` 默认传 `/KIMI_NO_PS72` 隔离测试；维护者显式验证完整默认安装可用 `node tools/cli.mjs package install-check --with-ps72`。

- **补丁 `10-win7/0003`（卸载电源锁 PS 2.0 修复与目录隔离）**：上游 `windows-lid-state.ts` 的 `withWindowsLidLock` spawn `powershell.exe` 拿命名互斥体，脚本用了 PS 5.0 的 `[Threading.Mutex]::new()` 与 .NET 4 的 `Mutex.Dispose()`。Win7 PowerShell 2.0 下两句均报 `MethodNotFound`，导致卸载前电源恢复每次卡 **185 秒**锁超时（实测日志 `[uninstall] failed to restore lid-close power settings: Power settings lock timed out`）。补丁改用 `New-Object System.Threading.Mutex` 与 `.Close()`（真机 PS 2.0 实测秒完成 exit 0），并将 `statePath()` 目录名由写死的 `Kimi Code` 改为 `app.getName()`（官方 `app.getName()` 为 `Kimi Code` 不变；社区为 `KimiCodeCommunity`，互斥锁 hash 随之不同）。真机修复后卸载约 2 秒完成。
- **实测边界**：在只有 WMF 2.0 的机器上，PowerShell 7.2 的 `Get-CimInstance` 仍报 `Microsoft.Management.Infrastructure.CimException`（`FAILED`），且 PS7 移除了 `Get-WmiObject`。因此 `processes.ts` 后台进程枚举继续使用 `10-win7/0002` 的系统 `powershell.exe` `Get-WmiObject` 回退，而不是改用 `pwsh.exe`。
- 完整证据：`reports/manual/win7-installer-ps72-permachine-verification.md` 与 `reports/manual/win7-hostprobe-2026-12-22T16-14-20Z.md`。
## 离线 UCRT 旁加载与捆绑 Git for Windows Win7（本机门禁已过，Win7 真机待复核）

### 离线 UCRT：只旁加载到目标程序目录，不写 `System32`

- 裸 Win7 SP1 x64 没有自带 UCRT（KB2999226），`PowerShell-7.2.24-win-x64.msi` 的 `LaunchCondition` 与 `coreclr`/`pwsh` 的 PE 导入都需要它。
- `tools/vendor/ucrt.mjs`（`node tools/cli.mjs vendor ucrt`）下载微软官方 `Windows6.1-KB2999226-x64.msu`（`vendor/manifest.json` 固定 URL/size/sha256 `43234d2986ca9b0de75d5183977964d161a8395c3396279ddfc9b20698e5bc34`），只用系统自带 `expand.exe -F:*` 先解 `.msu` 再解内层 `.cab`（输出目录预先 `mkdir`），**不运行 dism、msiexec 或 wusa**，从不出产到 `System32`。它按 PE `Machine == 0x8664` 筛出 `ucrtbase.dll` 与 15 个 `api-ms-win-crt-*.dll` 共 16 个 DLL（1,258,528 字节）到 `vendor/ucrt-x64/` 并写 `manifest.json`。
- 安装器 `powershell72.nsh`（`overlay/companion/nsis/`）在运行时检查 `$WINDIR\Sysnative\ucrtbase.dll`（`Sysnative` 绕过 32 位 NSIS 进程的 WOW64 重定向）：
  - **系统已有 UCRT**：完全不启用本地 UCRT 机制——`msiexec` 不加 `UNIVERSAL_C_RUNTIME_INSTALLED`，也不往 `pwsh.exe` 目录拷任何 DLL。
  - **系统无 UCRT**：`msiexec` 加 `UNIVERSAL_C_RUNTIME_INSTALLED=1`（同时恒带 `PWRSHPLUGIN_VERSION=4.0.0.0` 绕过 WinRM 插件 LaunchCondition），安装成功后用 `File` 把 16 个 DLL 释放到 `C:\Program Files\PowerShell\7`（`pwsh.exe` 同目录，Windows 加载器优先搜索应用目录）。
- Git 模块则在**构建期**就把这 16 个 UCRT DLL 直接复制进 Git 树内 12 个导入 UCRT 的 PE 所在目录，因此 `ucrt64` 下的 git/bash 在裸 Win7 上天然本地旁加载 UCRT。

### Git for Windows Win7 模块（`modules/git-for-windows-win7/`）

- **不降版本**：pin 上游最新 Git tag（当前 `v2.56.1.windows.2`），不改主包 `compat/` 与 `config/win7-missing.json`。适配链：`PortableGit` sha256 校验解压 → 16 个 UCRT DLL 本地旁加载 → `etc/gitconfig` 的 `helper = helper-selector` 置空（防 Win7 弹 GUI 凭据助手选择器）→ subsystem 降 6.1 → `relink` + 导入表改指模块自有 `.cache/git-win7/kit/win7fixups.dll`（主包 shim 计划 + `kit-extra.c` 的 6 个导出）→ 编译并铺设 19 个 api-set 前转 DLL（能前转 kit 的前转 kit，其余前转回 Win7 真实宿主 DLL）。
- **6 个模块专属补桩**：4 个 XState API（`GetEnabledXStateFeatures`、`InitializeContext`、`LocateXStateFeature`、`SetXStateFeaturesMask`）仅 `git-credential-manager.exe` 静态导入，缺导出时在 Win7 回退 0/FALSE/NULL；`D3DCompile`、`D3D12SerializeRootSignature` 仅 `libSkiaSharp.dll` delay 导入，回退 `E_FAIL`（`0x80004005`）并置输出指针 `NULL`。主命令行 git/bash 链不使用它们，但补齐后整棵 PortableGit 树的静态门禁全绿。
- **模块门禁**（`tools/git/adapt.mjs`）：`win7 imports` **0 unhandled**，`win7 graph` 对 6 条入口镜像（`cmd/git.exe`、`bin/bash.exe`、`usr/bin/bash.exe`、`ucrt64/bin/git.exe`、`git-remote-https.exe`、`git-lfs.exe`）**全部 0 unresolved**（不继承主包的 `--known-open` 豁免）。
- **Git 独立安装包**（`tools/git/package.mjs` → `dist/git/Git-<version>-Win7-x64.exe`）：`RequestExecutionLevel admin`、`SetRegView 64`、默认 `$PROGRAMFILES64\Git`，支持 `/D=路径` 自定义目录。目录解析使用原生 `InstallDirRegKey`，并把 `InstallLocation`/`Version` 同步写入/删除 32 位与 64 位两个 `HKLM` 视图（因为 32 位 NSIS 在 `.onInit` 的 `SetRegView 64` 之前就读 `InstallDirRegKey`，只写 64 位视图会导致启动时读不到而回退默认目录——此坑由 Win7 实测抓出并修复，`/D=` 原生优先级亦经探针验证）。安装/升级先通过 `ExecWait` 调 Windows PowerShell 2.0（`Get-WmiObject` 按 `ExecutablePath` 前缀过滤，只停 `$INSTDIR` 内的进程，不用 `nsExec` 调 PS 2.0）结束占用进程；已有官方 Inno Git（`Git_is1`）先跑它自己的卸载器 `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART`；对本模块已安装过的目录（注册表匹配或存在 `cmd\git.exe`）做带安全护栏（长度 > 3，且非 `Program Files`/`Windows`/用户根目录）的清目录后再 `File /r`，保证旧版残留文件不遗留。系统 PATH 用纯 `StrCpy` 去重追加 `$INSTDIR\cmd` 并在卸载时只移除该段；支持 `/KIMI_NO_PATH` 供测试。

- **与主包捆绑与 Bash 选择关系**：PowerShell 7.2 与 Git 都内嵌进同一个主安装包、默认勾选安装（升级默认沿用上次勾选），卸载主程序不连带卸载它们。Git 的版本比较与安装/升级/相等跳过/重装决策**由 Git 安装包自身**（`installer.nsi`）完成：主安装器 `KimiInstallGit` 只做一件事——当 Git 选中时释放并运行内嵌的 `Git-<ver>-Win7-x64.exe /S`（可选追加 `/KIMI_REINSTALL`），不再在 `powershell72.nsh` 里重复解析 `git --version` 或拼 `/D=`。Git 安装器内部用原生 `git.exe --version`（`nsExec` 调用原生 exe 正常）与 `${APP_VERSION}` 做数值比较：未装 → `installed`；旧 Inno Git → `replaced-inno`；低于内嵌版本 → `upgraded`；**等于内嵌版本 → 默认 `skipped-same`（保持相等跳过，不跑安装段、不动 PATH 和进程）**；高于内嵌版本 → `kept-newer`（不降级）；`/KIMI_REINSTALL` 时相等版本 → `reinstalled`。每次决策写入 `HKLM\Software\GitForWindowsWin7` 的 `LastInstallAction` 供诊断与测试核验。上游 `resolveWindowsBashEnv` 先 `KIMI_SHELL_PATH`、再 `locateWindowsGitBash`（搜 PATH 中的 `git.exe` 推导 `<root>\bin\bash.exe`，并查 `C:\Program Files\Git` 等固定根）、最后回退包内自带 `windows-bash`。因此装上 Win7 适配 Git 后，只要 `checkSystemBash` 探针在真机通过，Kimi 的 Bash 工具就会优先用这个最新 Git Bash；若探针未过则回退包内 bash。



### Win7 真机复核结果（2026-12-23，`6.1.7601` 全过）

- 默认 `/S` 安装后 `C:\Program Files\Git\cmd\git.exe --version` 输出 `git version 2.56.1.windows.2`（exit 0），`bin\bash.exe` 运行 `git` 往返成功；原 Inno Git `2.46.2.windows.1` 自动升级且旧 `Git_is1` 键清除。
- GUI 日志 `Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"`——Kimi Bash 工具在 Win7 上通过上游探针后优先选用了适配后的最新 Git Bash。
- 版本比较升级（假 `2.50.1.1` → 真 `2.56.1.windows.2`）与跳过（假 `9.9.9.9` 保持且 `pwsh.exe` mtime 不变）均实测通过。
- 系统已有 UCRT 时默认安装未向 PS 目录释放捆绑 UCRT（0/16 匹配，`System32` 哈希不变）；同宏跳过与强制释放（16/16 sha256 一致）在 Win7 实测通过。物理无 UCRT 整机未拆机测试。
- 用 `http://192.168.0.112:8080/v1`（`qwen3.8-flash-next-iq3_s`）在独立社区配置下完成两轮真实对话与 Bash 工具写文件实测（`bash-proof.txt` 落盘且工具输出/文件内容精确一致，第二轮回复精确为标记串）。证据见 `reports/manual/win7-llm-sideeffect-verification-2026-12-23.json` 与 `win7-verdict.md`。
## 覆盖升级与版本显示机制



- **主程序覆盖升级链路**：electron-builder NSIS（`oneClick: false`、`perMachine: true`、固定 `nsis.guid`）发现旧卸载项时，先把旧卸载器复制到 `$PLUGINSDIR\old-uninstaller.exe` 并 `ExecWait` 以 `/S /KEEP_APP_DATA /allusers --updated _?=<旧目录>` 执行；旧卸载器因 `--updated` 置 `${isUpdated}` 为真，跳过 `--restore-lid-sleep-on-uninstall` 电源恢复与 `userData` 删除，清空程序目录后退出；新安装器随后释放新文件并写注册表（`registryAddInstallInfo`）。主 NSIS 不比较新旧版本号，同版本或跨版本覆盖都可走通。

- **per-user 旧版自动迁移**：`installSection.nsh` 在 `$installMode == "all"` 时还会执行 `uninstallOldVersion HKEY_CURRENT_USER`，因此早期 `HKCU` / `%LOCALAPPDATA%\Programs\KimiCodeCommunity` 旧版会被自动静默卸载并迁移到 `C:\Program Files\KimiCodeCommunity`，不留双目录双键（Win7 真机跨 pin 实测验证）。

- **运行中升级不再假成功**：electron-builder 原生 `_CHECK_APP_RUNNING` 用 `Get-CimInstance` 探测 PowerShell，Win7 PS 2.0 没有该 cmdlet 导致落入 `tasklist`/`taskkill` 分支；其 `INSTALL_MODE_PER_ALL_USERS` 分支漏拼 `$0`（`/F`），实测 Win7 `taskkill` 不带 `/F` 无法终止 `KimiCodeCommunity.exe`（报只能强制终止），循环超限后 `MessageBox /SD IDCANCEL` → `Quit` 退出码为 0，安装器根本没执行替换。我们的 `powershell72.nsh` 在 `!ifndef BUILD_UNINSTALLER` 之外定义 `customCheckAppRunning`（上游 `CHECK_APP_RUNNING` 宏检测到该宏即用它替换原生实现，安装器 Section 与卸载器 `un.checkAppRunning` 同时生效）：只用原生 `tasklist`/`findstr`/`taskkill`（精确 `${APP_EXECUTABLE_FILENAME}`），失败或取消时 `SetErrorLevel 2` 再 `Quit`（退出码 2）。**关键底层事实**：Win7 `powershell.exe` 2.0 在 `nsExec` 的管道句柄下启动即报「对路径的访问被拒绝」（exit 1，连 `Write-Output` 都跑不了），而 `pwsh.exe`（PS 7）正常；需要跑 Windows PowerShell 2.0 脚本时须用 `ExecWait`（Git 目录内进程关闭即采用 `ExecWait`）。

- **版本号双层呈现**：上游 git 树里 `apps/desktop/package.json` 是未盖章的静态版本（pin `f36086c` 时为 `1.7.2`），上游官方靠 CI `scripts/canary-version.mjs --stamp` 改写。补丁 `20-build/0011` 从 `upstream.json` 解析 pin：写 `extraMetadata.version = base semver`（如 `1.8.0`），使 `app.getVersion()`、`identity().version` 与安装器 `ProductVersion` 反映当前跟踪的大版本线；同时把精确 tag 版本（如 `1.8.0-canary.20261222081704-f36086c`）经 `process.env.KIMI_UPSTREAM_DISPLAY_VERSION` 传给 NSIS，在 `customInstall`（位于 `registryAddInstallInfo` 之后）覆写 `DisplayVersion`。不把 `-canary.` 放进 `app.getVersion()` 的原因：上游 `app/index.ts` 会对 `-canary.` 调 `app.setName('Kimi Code Canary')`，`release-channel.ts` 的 `windowsAppId()` 会追加 `.canary` 导致与快捷方式 AUMID 不一致，`isScreenshotShortcutEnabled` 会关截图快捷键，`isCanaryChannelEnabled` 会开启 PR Preview 下载未经 Win7 适配的上游二进制。

- **捆绑选择持久化与可选重装**：`customInit` 先默认 `"1"`，再读 `HKLM\Software\<guid>` 下 `KimiPs72Selected`/`KimiGitSelected`，再应用 `/KIMI_WITH_*`、可选 `/KIMI_REINSTALL_PS72` / `/KIMI_REINSTALL_GIT` / `/KIMI_REINSTALL_BUNDLES`（同时把对应 `Kimi*ForceReinstall` 置 `"1"`），最后应用 `/KIMI_NO_*`（优先级最高）；`installKimiPowerShell72` 在 `customInstall` 内把选择写回 `${INSTALL_REGISTRY_KEY}`，并用 `SHELL_CONTEXT` 覆写 `DisplayVersion`。（注：`v0.2.1` 起 Git 的版本比较与 `/D=` 目录处理移入 Git 安装器内部，修订了本节下方历史段落中主包 `KimiInstallGit` 传 `/D=` 的旧描述。）




## 其它真实风险（清单见 `config/win7-surface.json`）


- **内置 POSIX shell**：上游用 `apps/desktop/build/windows-bash-packages.lock.json` 钉住 msys2 包（当前 `msys2-runtime` 3.6.11、`bash` 5.3.20）。
  实测不需要降 msys2 版本：其导入的 Win8 原语缺口由 PE relink/shimimports + `win7fixups.dll` 吸收后，bash 与全部辅助工具、文件往返已在裸 Win7 通过（见 `docs/adr/0005-bundled-shell-floor.md`）。上游未来若升级 msys2 引入新缺口，优先在兼容层补齐，只有原语无法在用户态实现时才评估 override。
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
