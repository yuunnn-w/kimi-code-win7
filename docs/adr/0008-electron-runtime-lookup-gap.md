# 0008 — Electron 在 Windows 7 上的一次运行期查找失败：证据边界与候选修复路径

> 2026-12-22 后续状态指引：本文记录的是按时间推进的取证过程，前中段若干「exit 3」「三处改名无效」「缺 dump」等结论
> 已被后文及后续测量推翻（例如「三处改名」改的是错的 UTF-16/ANSI 字符串组合、改名当时 kit 的 `ProcessPrng` 本身实现有 bug）。
> 当前有效的根因链（ProcessPrng 双字符串路由与 kit 修复、栈边界 TEB 读取、delay-load 门禁修复，以及 GUI 顶层 `os.hostname()`
> 的 `GetHostNameW` Win8 缺口和 edition define/import 提升问题）分别见 `docs/win7-compat.md` 和 `docs/adr/0009-edition-define-and-dynamic-lookup.md`。
> 引用本文早期段落时先看所在小节的日期与撤回说明。

状态：**已解决（resolved，2026-12-22 最终干净安装包真机复核通过）**。这条 ADR 保留按时间推进的取证过程与已排除的方向（含当时被推翻的中间判断）；
最终生效的根因链见文末「验证状态（最终真机复核更新）」及 ADR-0009、ADR-0010。它由真机测量与二进制取证支撑（原始记录：`reports/manual/win7-verdict.md`、
`reports/manual/win7-hostprobe-*.md`）。

## 背景

判据要求：应用能在真机 Windows 7 SP1 x64 上启动并写出日志。加载类问题（子系统下限、静态导入里
出现 Win7 没有的函数）已由既有的两层机制解决（ADR-0004 的阶梯、ADR-0003 的自带兼容层）。
真机上仍然挡住的是一个**不同类型**的缺口：运行期查找。

## 观测（可复现）

- 一次 node 模式脚本路径触发 `APPCRASH`：异常 `0x80000003`（STATUS_BREAKPOINT），故障模块是主二进制自身，
  RVA `0x2e795`。该地址的字节与上游原始 `electron.exe` 在**同一文件偏移完全相同** ⇒ 不是我们的 PE 改写造成的。
- 反汇编形状：加载模块（UTF-16 名 `bcryptprimitives.dll`）成功 → `GetProcAddress("ProcessPrng")` 返回 0 → `int3`。
- Win7 SP1 的 `System32\bcryptprimitives.dll` **存在**（298,288 字节）但只导出 6 个 `Get*Interface`，
  没有 `ProcessPrng`（该导出从 Windows 8 起才有）。KnownDLLs 不含 bcrypt*。
- 三种吸收尝试在真机都被否定：
  1. 应用目录放同名替身（`ProcessPrng` 前转到 `win7fixups.ProcessPrng`）；
  2. 同名替身改为**自己实现** `ProcessPrng`；
  3. 直接把二进制里的模块名（UTF-16）改成 `win7fixups.dll`（我们的 kit 确实导出真实的 `ProcessPrng`）。
- 证据方法的边界：对**正在发布的产物**，`ELECTRON_RUN_AS_NODE` 下不执行任何脚本（`-e`/脚本文件都 `exit 3`、无副作用），
  因此基于 node 模式的终端/插件探针**不能**作为 Win7 终端能力的证据。已在 `config/win7-run-probes.json`
  与 `docs/win7-compat.md` 把它们标为「仅构建主机有效」。

## 更正（同日，真机有可交互桌面之后）：产品路径的失败方式不是那个 int3

确认 `console azusa Active` 且 `explorer.exe` 正在运行的桌面会话里，前台直接启动**正在发布的产物**：

```
KimiCodeCommunity.exe --enable-logging --user-data-dir=…   → app_exit=3（立即）
同上再加 --no-sandbox                                      → app_nosandbox_exit=3
没有 chrome_debug.log、没有引擎主目录、没有 stdout/stderr、没有 WER dump
```

⇒ 产品路径是「**在日志初始化之前静默退出 3**」。上面那个 `0x80000003`（`ProcessPrng` 查找失败）只出现在
`ELECTRON_RUN_AS_NODE` 的求值路径里。**两者不是同一次失败**：判据 (3) 要解释的是 exit 3。
下面「还缺的证据」与「候选路径」按这条更正重新理解 —— 在没有 exit 3 的来源之前，不选修复路径。

## 再一条实测：发布产物连「两行代码的 Electron 应用」都跑不起来

> **本节已作废（同日撤回）**：复查发现做这些实验时真机上**应用并不存在**（安装目录 `DIR_GONE`）。
> `cmd` 找不到可执行路径时给出的正是 **ERRORLEVEL 3 + “The system cannot find the path specified.”**
> 所以下面的 `app_exit=3`、`mini_exit=3`、`outer_exit=3` 都是「文件不存在」的读数，不是产品行为。
> 完整撤回与保留下来的有效证据见 `reports/manual/win7-verdict.md`（「重要撤回」一节）；
> 为防止这类误读，`probe.cmd` 现在每个能力步骤前先 `call :pre` 检查已安装产物，缺失就整轮以 90 退出。

在真机（有桌面会话）上，用**已安装的发布产物**作为运行时，指向一个最小应用：

```
D:\Code\kimi-code-win7\mini\package.json   {"name":"mini","main":"m.js"}
D:\Code\kimi-code-win7\mini\m.js           写一个 proved.txt，内容是 process.versions.electron

KimiCodeCommunity.exe <该目录>   →   mini_exit=3，proved.txt 不存在
```

⇒ 失败发生在我们的应用代码之前，也与入口无关：这个产物在这台 Win7 上跑**任何** Electron 应用都是 exit 3。
判据 (3) 的问题因此落在运行时/启动层，不是我们的 main 进程代码。

**对照实验无效，必须写清**：随后我只把上游 `electron.exe` 单个文件拷到真机跑同一个 mini 应用，也得到 3 ——
但那次缺少 `icudtl.dat`、`*.pak`、快照 blob 与随包 DLL，所以它**不能**用来判断「是不是 Electron 45 本身不支持 Win7」。
完整的对照需要把整个 distribution 传到真机；我两次尝试都在真机解包失败（`tar -xzf` 与 `unzip -o` 都是 exit 3）。
这两条 msys 工具在真机被绝对路径调用时为何失败，值得单独查 —— 产品的 shell 工具会用到它们，
所以这可能不是「实验脚手架」问题而是真实能力问题（先不结论，待测）。

## 还缺的证据

按产品路径的 `[gui]` 取证（正常启动 + 独立 `--user-data-dir` + `--enable-logging` + WER LocalDumps）目前
**拿不到进程、也拿不到崩溃报告**：ssh 会话与计划任务都进不了可交互窗口站。也就是说需要那台机器上有一个
**已登录、有桌面的会话**。权限不是障碍（已验证该会话令牌含 `BUILTIN\Administrators` 且为 High IL，HKLM 可写）。

## 候选路径与代价（未选）

1. **上游源码补丁**：该查找失败时回退到 Win7 可用的随机源（`BCryptGenRandom` / advapi32 `RtlGenRandom`）。
   代价：需要上游接受或我们从源码构建 Electron（目标允许「必要时从上游源码构建」）。语义最正确。
2. **我们的 PE 层改写调用点**：把那次 `LoadLibrary` 的目标改到我们的实现所在模块。已试的一种写法无效；
   没有 dump 与调用参数之前不再猜。代价：对 250MB 二进制做定向改写，必须配可复现证据与门禁。
3. **系统级安装替身 DLL**：与「安装包自带一切、不要求任何系统级前置条件」的设计冲突 ⇒ **排除**。

#### 第四种被排除的修法：三处模块名同时改指向我们的实现，结果不变

上一轮我只分别改过（1 处 UTF-16）与（2 处 ANSI），没有同时改过全部三处。这次补齐：先确认前提（已安装产物在位），
备份可执行文件，把三处 `bcryptprimitives.dll`（文件偏移 228604256 的 UTF-16、233624344 与 241191523 的 ANSI）
**全部**替换为 `win7fixups.dll`（同目录、确实导出真实的 `ProcessPrng`），然后按用户方式启动：

```
all_patched_exit = 0x80000003     ← 与未改动时完全一样
restored = 0                       （已还原可执行文件，实验文件已从真机删除）
```

⇒ 「那次查找的模块名可以被我们 redirect」这条假设排除。最可能的解释是它用 `GetModuleHandle`（只返回已加载模块，
不搜目录），或者 GUI 路径的断点根本是另一处——**这一点仍未测**：GUI 路径没有产生任何 WER 记录，所以我没有它的地址。

要往下走只剩两类手段，都需要新的工具条件：(a) 支持 Win7 的调试器（SDK 7.1/8.1 的 Debugging Tools，本机没有）；
(b) 从上游源码侧读该断言（Electron/Chromium 里对 `ProcessPrng` 的处理）。在这两者之一到位前，(3) 不选修复路径。
#### 追加：Win10 SDK 的调试工具在 Win7 上救不活（不是缺 VC 运行库）

把 `cdb.exe + dbghelp.dll + dbgeng.dll` 拷到真机：`0xC0000135`（STATUS_DLL_NOT_FOUND）。再把
`vcruntime140.dll`、`msvcp140.dll` 一并放进同目录：结果不变。说明它依赖的是 Win8+ 的系统组件，
不是 VC 运行库缺失。本机只有 `Windows Kits\10\Debuggers`，没有 7.1/8.1 时代的调试工具包。

⇒ 这条取证路线的前置条件是：取得 **Windows SDK 7.1/8.1 的 “Debugging Tools for Windows”（支持 Win7）**。
拿不到就走另一条被允许的路：从上游源码构建/阅读 Electron，在源码侧定位那次断言。
两条都没做之前，判据 (3) 保持未成立；本文其余部分只陈述已测事实与已排除项。

## 决定

不猜。等可交互桌面会话 + WER dump（LocalDumps 已启用），再在 1 与 2 之间选。
若最终需要改上游源码，按补丁契约登记为 `patches/` 里的一条并注明 `Upstream: pending#<n>`。

### 实验纪律（自己踩到的）：一次 hostprobe 跑了一小时未结束 ⇒ 期间所有对照都被污染
- 结论：涉及真机的对照实验必须串行、跑完确认无残留进程；ADR-0008 的「观测事实」选取的是不依赖宿主状态的证据（WER 报告、二进制字节比对、反汇编）。

## 下一步的取证方式（写在 ADR 之外，避免它变成计划堆）

1. **隔离「Electron 本身」与「我们的应用」**：同一台真机上，用带 `default_app.asar` 的那份产物直接跑 `electron.exe`（不带我们的 `app.asar` 入口）。如果它也 exit 3 ⇒ 问题在 Electron/运行时；如果它能起 ⇒ 问题在我们这条链（入口解析、`--user-data-dir`、单实例锁、companion 注入等）。
2. **拿到 exit 3 的来源**：GUI 子系统进程的 stderr 即使重定向也可能不落盘；用 `--enable-logging=stderr` 并把整个进程放在 `cmd /c` 下运行、同时检查 `%APPDATA%\KimiCodeCommunity\logs`，或启用进程级 CETSPA… 更实际的做法是用调试器附加（需要 Win7 上的 cdb/windbg，当前没有）。
3. 有了 (1) 的结果才决定走哪条修复路径；否则任何补丁都是在猜。


## 重新确认（这次前提成立）：产品路径本身就是 0x80000003，不是 exit 3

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


### 又一条否定结果：这条路径**不产生 WER 报告**，所以「拿 dump」这条路要先解决别的问题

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


## 把范围再收紧一步：断点所在函数里**只有** `ProcessPrng` 这一个字符串引用

用我们自己的 PE 读取器扫描断点前 4 KB 内所有 `lea reg,[rip+disp32]` 指向的字符串（ANSI 与 UTF-16 都解），
按距离排序：

```
  -32   "ProcessPrng"                      ← 紧挨着断点，就是那次 GetProcAddress 的参数
-3186   "Blink.HTMLParsing.*" 等（另一个函数，与断点无关）
```

也就是说：这个函数里被引用的名字只有 `ProcessPrng`，而我三处 redirect（1 个 UTF-16 + 2 个 ANSI 的
`bcryptprimitives.dll`）都不改变行为。两者合起来的含义：**那次调用拿到的模块句柄不是通过我改的那些字符串得到的**
（最可能是模块已被别的路径加载，`LoadLibrary`/`GetModuleHandle` 按名字返回已加载模块；Win7 的 System32 里确实有这个 DLL）。
⇒ 应用目录放同名替身、改字符串名字，都不足以影响它 —— 这与实验观察一致。

到这里能确定的边界是：

- 断点：`KimiCodeCommunity.exe+0x2e795`（与上游 `electron.exe` 同偏移同字节），异常 `0x80000003`；
- 触发条件：拿 `ProcessPrng` 的那次查找返回 0；
- 已被排除的“我们的修法”：app-dir 同名替身（前转/自实现）、改模块名字符串（三处全改）；
- 仍缺的证据：调用现场（句柄从哪来、用什么标志）——只能靠调试器或从上游源码读该函数。

下一步（明确）：在测试机上用 `cdb.exe`（Debugging Tools for Windows）复现一次，读异常记录与调用栈；
或者从上游源码构建 Electron 定位该函数。两条都不做时，判据 (3) 保持未成立、ADR-0008 不选路径。

### 一个必须写下的推断边界：GUI 路径与 node 路径的断点**并未证明是同一处**
我拿到过地址（RVA 0x2e795）只来自 **node 模式**那次运行产生的 WER `AppCrash` 记录。产品路径（GUI 启动）只给回 `0x80000003` 这个状态码，**没有任何 WER 报告**，所以我并没有它的地址。
由此：我三处 redirect `bcryptprimitives.dll` 的实验（都无效）不能用来否定「GUI 路径也卡在那次 `ProcessPrng` 查找」——它们否定的是另一回事。这个区分很重要，否则我会把一个无关的实验结果当成结论。
正在做的取证：把**完整**的上游 Electron 45 分发（含 `resources/default_app.asar`）放到真机运行，拿它的退出码与 WER 记录。若它产生 `AppCrash` 记录，就有可比较的地址；若同样没有报告，则说明这条路径的停止被内部处理器接管，需要调试器（Win7 上可用的 cdb/旧版 procdump）才能进一步。


## 一条把方向扭回来的实测（并写清它还不能证明什么）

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


### 撤回本轮早先的「方向变化」：S0 的实验本身不成立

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


### 调试器路线的第一次尝试失败（原因明确，不是权限）

把 workstation 上 Win10 SDK 的 `cdb.exe + dbgeng.dll + dbghelp.dll` 拷到真机运行：
**`cdb.exe` 自己以 `0xC0000135`（STATUS_DLL_NOT_FOUND）退出** ⇒ Win10 SDK 的调试工具不支持 Windows 7。
（顺带：Sysinternals 现行 `procdump64.exe` 在同一台机器上也是 `0xC0000135`——同样是「只支持 Win10+」。）

可用的下一步（不猜，先按顺序试，成本从低到高）：

1. 装 **Windows SDK for Windows 7 and .NET Framework 4** 里的独立 `Debugging Tools for Windows`（x64 MSI，约 10 MB 量级），
   其 `cdb.exe` 支持 Win7；用它跑 `cdb -c "sxe 3; g; r; kP 24; q" <app> --enable-logging`，
   就能拿到那次 int3 的寄存器与调用栈 —— 这是判据 (3) 目前唯一缺的证据类型。
2. 若 (1) 装不上：从上游源码构建 Electron（目标允许），在源码里定位那次断言。
3. 若两条都要时间：判据 (3) 保持未成立，文档只写已经确定的部分（异常类型/位置/与上游一致/已排除的修法）。

本轮的清理：真机上 `dbg/`、`cdb-run.cmd`、`cdb.out` 移除；已安装的应用保持原状（实验里也确认过它确实被加载过）。


#### 源码侧证据：这个断点在 Chromium 里是明确的 `CHECK`，`ProcessPrng` 是 Win8+ 的 API

Chromium `base/rand_util_win.cc`（[chromium.googlesource.com](https://chromium.googlesource.com/chromium/src/+/master/base/rand_util_win.cc)）：

```cpp
// Import bcryptprimitives!ProcessPrng rather than cryptbase!RtlGenRandom to
// avoid opening a handle to \Device\KsecDD in the renderer.
decltype(&ProcessPrng) GetProcessPrng() {
  HMODULE hmod = LoadLibraryW(L"bcryptprimitives.dll");
  CHECK(hmod);
  decltype(&ProcessPrng) process_prng_fn =
      reinterpret_cast<decltype(&ProcessPrng)>(GetProcAddress(hmod, "ProcessPrng"));
  CHECK(process_prng_fn);          // ← 真机上那个 int3 的形状与此完全一致
}
```

而 `ProcessPrng` 的最低客户端就是 **Windows 8**（[Microsoft Learn](https://learn.microsoft.com/pt-br/windows/win32/seccng/processprng)：
"Client minimum supported: Windows 8 [desktop apps only]"，DLL `BCryptPrimitives.dll`，API set `CngRngExt`）。
同一症状在别的项目里也被报告为 Win7 上的启动错误（[hacash/rust#4](https://github.com/hacash/rust/issues/4)、
[nextai-translator#1485](https://github.com/nextai-translator/nextai-translator/issues/1485)）。

⇒ 与真机测量吻合：Win7 的 `bcryptprimitives.dll` 存在但不导出 `ProcessPrng`，`CHECK(process_prng_fn)` 停下。
这不是我们的改写造成的（该处字节与上游二进制相同），而是 Chromium 有意的实现选择。

#### 因此可行的修法有两条，且第一条完全在我们这侧（可验证）

1. **让加载器先把我们的代理模块按这个名字缓存住**：在 exe 的导入表里新增一条对
   `bcryptprimitives.dll!ProcessPrng` 的**静态导入**（代理 DLL 放在 exe 同目录，我们已经有铺放它的机制）。
   这样进程加载阶段就会映射我们的 `bcryptprimitives.dll`；之后 Chromium 的 `LoadLibraryW(L"bcryptprimitives.dll")`
   按模块名返回**已加载的那个**，`GetProcAddress` 就能拿到我们实现的 `ProcessPrng`。
   这条解释了为什么我之前「只在应用目录放同名文件」无效（没有任何东西先加载它），也解释了
   「改字符串」无效（GUI 路径的断点地址我从未测到，可能不是同一处）。
   成本：一次 PE 层改动（我们的工具链已经会做同类改写），加上真机验证与门禁。
2. 上游源码补丁：在该处回退到 `cryptbase!RtlGenRandom` / `advapi32!SystemFunction036`（Win7 可用）。
   成本：需要维护到上游或从源码构建 Electron。

顺序：先试 1（不依赖上游接受，也不改变版本），失败再走 2。两条都要在真机上以 `probe.cmd` 的产品路径取证为准。

---

## 2026-12-22 15:00–16:00 状态更新：根因闭环、旧计划更正、实现落地（真机复核进行中）

本节更正本 ADR 前面几段里的推断；**在真机复核通过之前，不宣称 GUI 已在 Win7 上工作**。

### 1. 官方桌面在这台测试机上能跑，是因为它被 VxKex-NEXT 注入了（撤回「原版 Electron 裸 Win7 能跑 GUI」的推断）

对照官方安装目录后发现：官方 `Kimi Code.exe`（1.7.2）的代码段 `.text` 与 stock Electron 45.1.0 **逐字节一致**
（全量 diff 只有资源节 `.rsrc`、PE 头签名/校验和字段、`.rdata` 里 1 个版本字节差异），因此一度推断「Electron 45 GUI 在裸 Win7 上本来就能跑」。
**这个推断是错的。** 实测证据：

- 官方进程加载模块含 `verifier.dll`、`kexdll.dll`/`KexDll.dll`、`kxcryp.DLL`（VxKex-NEXT 的内核扩展与加密补丁模块）；
- 注册表 `HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\Kimi Code.exe` 有 `UseFilter=1`、
  `GlobalFlag=0x100`、`VerifierDlls=kexdll.dll`，`FilterFullPath` 指向 `C:\Program Files\Kimi Code\Kimi Code.exe`，
  `bash.exe` 的过滤项也指向 `C:\Program Files\Kimi Code\resources\windows-bash\bin\bash.exe`；
- 我们的 `KimiCodeCommunity.exe`（安装在 `%LOCALAPPDATA%\Programs\KimiCodeCommunity\`）**没有 IFEO 过滤项**，也不匹配上面任何 `FilterFullPath`
  ⇒ 我们的全部真机测量都在**无 VxKex 注入的裸 Win7** 上（前提也写进了 `probe.cmd :pre` 守卫：发现 IFEO `UseFilter`/`VerifierDlls` 直接判前置失败）。

官方在本机的表现因此只能说明「Electron 45 + VxKex 在这台机器上能跑」，不能作为裸 Win7 的参照。

### 2. 产品 GUI 路径与 node 模式崩在同一处（撤回「exit 3 与 node 模式 int3 不同」的说法）

在交互会话（计划任务，session 1）正常启动社区版，`schtasks /query /v` 得到 `Last Result = -2147483645`，即 `0x80000003`（低字节是 3，
之前把它读成了「静默 exit 3」）。WER `Report.wer` 记录：`Sig[6] 异常代码 = 80000003`，`Sig[7] 异常偏移 = 000000000002e795`，
故障模块为 `KimiCodeCommunity.exe` 自身 —— 与反汇编出的 `GetProcessPrng()` 失败分支 `int3`（`0x2e795`）完全同一个地址。
报告中的 `LoadedModule` 列表同时证实：`win7fixups.dll` 从**应用目录**加载，`bcryptprimitives.dll` 从 **`C:\Windows\system32`** 加载。
即：进程里 `bcryptprimitives.dll` 已被 `bcrypt.dll` 带入，Chromium `LoadLibraryW(L"bcryptprimitives.dll")` 按名返回系统那份（只有 6 个 `Get*Interface`），
`GetProcAddress("ProcessPrng")` 为 NULL → `CHECK` `int3`。应用目录里放同名文件不会生效。

### 3. 为什么早先「把模块字符串改成 `win7fixups.dll`」也没成：kit 的 `ProcessPrng` 当时是坏的

给 `kit-smoke` 补了 `ProcessPrng` 运行时测试后立刻暴露：旧实现用 `GetModuleHandleW(L"advapi32.dll")`（未加载 advapi32 时返回 NULL），
并且 `GetProcAddress(h, "RtlGenRandom")` —— **`RtlGenRandom` 不在 `advapi32.dll` 的导出表里**，导出表的名字是 **`SystemFunction036`**
（`win7 symbols` 的 6.1 导出转储和本机导出表均为 `SystemFunction036: true / RtlGenRandom: false`）。两个原因叠加使旧 `ProcessPrng` **恒返回 FALSE**。
也就是说早先改模块名的方向是对的，但当时目标函数本身是坏的，路由过去后调用仍失败。
现实现已改为 `LoadLibraryW(L"advapi32.dll")` + `GetProcAddress(..., "SystemFunction036")`，`kit-smoke` 在强制模拟与随包两种模式下都通过
（验证返回非零、两次结果不同的 64 字节）。

### 4. 替代原「静态导入」计划（第 1 条）的理由

原计划是在 exe 里**新增**一条对 `bcryptprimitives.dll!ProcessPrng` 的静态导入、并在应用目录放同名代理。这里有两个问题：
其一，加载器绑定静态导入同样按模块名解析到**已加载**的 System32 模块（`bcrypt.dll` 早已带入），同名代理依然抢不到名字；
其二，往 2.5 亿字节的主二进制里新增 import descriptor/IAT/重定位面太大。
替代实现是 `tools/win7/procprng.mjs`（`win7 procprng`）：只把 `GetProcessPrng` 用的那个 UTF-16 模块字符串
（实测 3 处引用全部是已确认的 `LoadLibraryW`→`GetProcAddress("ProcessPrng")`→条件跳转→`int3` 站点）原位改写成 `win7fixups.dll`（14 字符 < 20 字符，补 NUL）。
其它 `ProcessPrng` 查找（非致命的回退路径）和其它 `bcryptprimitives` 字符串一律不碰；任一引用不是已验证站点就整体拒绝、不写盘。
已接入 afterPack（`20-build/0008`），并由 `package-check` 的 `mustTargetKitProcessPrng` 断言复核（源码不触及系统文件，兼容层不注入、不 hook）。

### 验证状态（最终真机复核更新，2026-12-22 19:4x）

已成立（机制与真机全部闭环）：
- `ProcessPrng` 双字符串路由与 kit 实现、栈边界 TEB 读取、delay-load 门禁全部纳入 `shimimports`/`imports`/`graph` 后，`win7 graph` 对安装包主程序与内置 `bash.exe` 均 0 unresolved，`win7 runcheck` 5/5。
- `ProcessPrng` 修好后 `ELECTRON_RUN_AS_NODE=1` 下 `-e`、脚本文件、`-p` 与 `os.hostname()` 在裸 Win7 均 exit 0（推翻本文中段「一律 exit 3 不进入 node 求值」的旧判断——那些 `exit 3` 来自路径不存在或旧包）。
- 最终干净安装包（sha256 `1fb055be3da914fd1b1817f5d5987de52c89794d8dce63b4e5ce4b6efc059240`）零手工替换静默安装到裸 Win7：shell（bash 5.3.20 `SHELL_OK`/`ALL_HELPER_TOOLS_OK`/文件往返）、terminal（`TERM_OK`/`NATIVE_OK 3/8`）、kit-smoke 全项 PASS（`reports/manual/win7-hostprobe-2026-12-22T11-33-06Z.md`）。
- 默认参数 GUI 启动在 Session 1 存活 45 秒以上（7 个社区进程，`win7fixups` 7/7 加载，外部注入模块为 0），主窗口 `Kimi Code` `IsWindowVisible=1` 最大化可见，日志经 `embedded server listening`/`connected` 到达 `ui-ready at=+3077ms`；后续暴露的 edition 注入与沙盒语义缺口由 ADR-0009 与 ADR-0010 修复并真机闭环（`reports/manual/win7-gui-clean-2026-12-22T11-36Z.md`）。
