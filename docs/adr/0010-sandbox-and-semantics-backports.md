# ADR-0010: Win7 语义回退（mitigation / DuplicateHandle / User-Agent 契约 / 沙盒 STARTUPINFOEX / ProcessHandleTable）与 VxKex 方法对照

状态：已采纳（2026-12-22）。本文记录 Electron 45 / Chromium 156（上游官方支持下限为 Windows 10）在裸 Windows 7 SP1（6.1.7601）上
GUI 启动后半段暴露的五个**「API 存在但语义不同，或 API 在 Win7 存在但特定参数/属性/信息类不受支持」**缺口。
这些缺口**不能**写成 `config/win7-missing.json` 的 `functions` 缺失行——因为 `win7 symbols` 与 `win7table.mjs` 的正确契约是
「`functions` 里的行必须真的是 Win7 不导出的符号」，而它们都能通过两条既有/扩展规则在我们的 kit 里落地（见下文机制总表）。
各机制均已在构建机双模式自检与 Win7 真机验证，并在最终干净安装包（零手工替换）上完成 GUI 端到端复核（见文末「验证状态」）。

## 背景与设计立场

VxKex NEXT 能在这台 Win7 机器上跑官方 Kimi Code Desktop，但它的路线依赖 IFEO `VerifierDlls=kexdll.dll` + `verifier.dll`
把代码注入每个目标进程、在运行期用 loader hook 把系统 DLL 导入改到 `kx*` 模块，并配合版本伪装。这有两个本项目不能接受的问题：

1. 用户明确要求**不要求安装 VxKex**，且指出 VxKex 本体常被安全软件报毒；我们的机制必须**不注入、不 hook、不写系统目录、不写 IFEO**，全部随安装包落地。
2. 我们希望保持上游版本且**不谎报操作系统能力**（不全局伪造 `RtlGetVersion` / `kernel32.dll` 文件版本为 Win10），缺什么原语在兼容层如实实现或做内部降级，并让用户可见行为与真实系统一致。

因此本 ADR 的全部修法都在我们自己的 PE 工具（afterPack）与 `win7fixups.dll` 内完成，运行时无 hook、无 IFEO、无版本号全局伪装。

## VxKex NEXT 源码对照（工作区 `VxKex-NEXT-1.2.4.2487` 直接读源码 + 目标机注册表/模块实测）

目标机上官方 `C:\Program Files\Kimi Code\Kimi Code.exe` 通过 IFEO `UseFilter=1`、子键 `VxKex_1CE288893E6DD68C`
（`FilterFullPath` 精确指向官方 exe，`KEX_DisableForChild=0`、`KEX_DisableAppSpecific=0`、`KEX_WinVerSpoof=0`、
`KEX_StrongVersionSpoof=0`、`VerifierDlls=kexdll.dll`）加载了 `verifier.dll`、`kexdll.dll` 与 `kxnt`/`kxbase`/`kxnet`/`kxadvapi`/`kxuser`/`kxcom`/`kxdw`/`kxdx`/`kxmi`/`kxcrt`/`kxcryp`/`dwrw10` 等模块。
逐文件核对 VxKex 源码得到的关键事实：

| 表面 | VxKex 源码与做法 | 对本项目的启示与取舍 |
| --- | --- | --- |
| `UpdateProcThreadAttribute` | `KxBase/process.c:283-361` `Ext_UpdateProcThreadAttribute`：先真调；`ERROR_NOT_SUPPORTED` 时 `MITIGATION_POLICY` 裁剪为 `VALID_MASK`（`DEP|ATL|SEHOP`，`KxBase.h:34`）并缩到 `sizeof(ULONG)` 重试；其它属性直接返回 `TRUE`、`ERROR_SUCCESS`（注释原话 “Just pretend we succeeded”） | 直接借鉴其「`ERROR_NOT_SUPPORTED` 跳过返回成功、`MITIGATION_POLICY` 裁剪重试」语义，加上 Win8+ 100% 直调真函数与 `emulate_only` 模拟测试支持。 |
| 原生进程创建 `AttributeList` | `KexDll/propagte.c:746-873` `Ext_NtCreateUserProcess` **不修改 `AttributeList`**（只加子进程句柄 `VM_*` 权限、初始线程挂起与扩展 DllPath 供注入自己的 loader） | 证明 VxKex 跳过属性后的部分列表原样就能通过 `CreateProcess`；随后我们的 `attr-clean` 对照实验独立证实了这一点。 |
| `SetProcessMitigationPolicy` | `process.c:92-127`：x64 Win7 下所有 policy 记录警告后返回 `TRUE` | 借鉴：Win7 回退返回 `TRUE` 确认调用，而 `GetProcessMitigationPolicy` 仍报零活动位，避免 Chromium `PCHECK` 中止。 |
| `GetProcessMitigationPolicy` | `process.c:129-236`：`ProcessMitigationOptionsMask` 返回 `VALID_MASK`，`SystemCallDisable`/`Signature` 返回 0 + TRUE，`DEP` 走 `GetProcessDEPPolicy` | 我们的「零活动位 + 返回 TRUE」在实测 Chromium 的查询点已通过并继续推进。 |
| `GetHostNameW` | `KxNet/winsock.c:4-43`（在 `kxnet.dll`）：注释点名 libuv 依赖它，`gethostname` + `MultiByteToWideChar` | 与我们在 `win7 lookup` 里独立做的 `ws2_32` 动态查找路由 + kit `gethostname` 实现殊途同归。 |
| `NtQueryInformationProcess` 类 58 与 `HandleCloser` | `KexDll/ntps.c` `Ext_NtQueryInformationProcess` **只打警告日志（`==58`、`>=51`）后原样调用真函数**，并未实现类 58。官方在 VxKex 下不报 `7010` 的真正原因是：进程里加载了 `verifier.dll`，触发 Chromium `HandleCloserAgent::CloseHandles` 开头的 `if (base::win::IsAppVerifierLoaded()) return true;`（`handle_closer_agent.cc:158-162`）直接跳过句柄清理 | 我们不伪造/加载 `verifier.dll`（那会破坏无注入原则并掩盖真实清理逻辑），而是**在 Win7 真正实现 `ProcessHandleTable` 类 58**（用 Win7 支持的 `NtQuerySystemInformation(SystemHandleInformation=16)`），让沙盒句柄清理**真实执行**。 |
| 子进程 Job 分配 | `KexDll/ntjob.c`：`NtAssignProcessToJobObject` 返回 `STATUS_ACCESS_DENIED` 且为 Chromium 时改为 `STATUS_SUCCESS`（注释：否则 Chromium 会不停重拉子进程） | 备用知识储备：若后续真机出现 job 分配 `ACCESS_DENIED` 证据，再按证据决定是否加针对性回退（未提前盲加）。 |
| Chromium 特殊子系统 | `KexDll/ashcrsup.c`：识别 Chromium 后强制使用 VxKex 自带 Win10 DWrite（`dwrw10.dll`），并提前 `KexRtlInitializeKsec()`；`KxMi/verspoof.c`：把 `GetFileVersionInfoW` 的 `kernel32.dll` 版本伪装成 `10.0.10240.0`（注释说明 >118 Chromium 需要） | 这解释了 VxKex 下 Chromium 为何不踩 `GetPreRS5UniversalApiContractVersion` 的 `NOTREACHED`（`Kernel32Version` 读 kernel32 文件版本被伪装成 Win10）。我们不全局伪装文件版本，只修正那一个 User-Agent client-hint 分支，诚实报告 `0.0.0`。 |

## 机制总表：为什么这些符号不在 `functions` 缺失行里，又如何进 kit

`config/win7-missing.json` 新增两类明确的落地方式（`$comment` 已写明）：

1. **已有描述符已搬到 kit → kit C 实现自动替代 `.def` 前转**：
   `tools/kit/build.mjs` 现在从 `win7fixups.c` 收集全部 `__declspec(dllexport)` 函数名（`cImplemented`），生成 `win7fixups-forward.def` 时跳过这些名字，
   `manifest.json` 的 `exports` 也并入它们。主 exe 的 `kernel32.dll` 导入描述符早已被 `shimimports` 整条改归属到 `win7fixups.dll`，
   因此 `DuplicateHandle`、`SetProcessMitigationPolicy`、`UpdateProcThreadAttribute` 在 C 源里给出 `__declspec(dllexport)` 实现后，
   主 exe 的对应 IAT 槽自动绑定到我们的实现（其余未实现名字仍由 kit `.def` 前转回系统模块）——不需要伪造 `functions` 缺失行。
2. **`semanticRedirects`（新顶层数据数组，`win7table.mjs` 校验）**：供「只有某个小描述符里个别 API 的特定参数在 Win7 不支持、而该描述符尚未搬到 kit」的场景。
   `shimPlan()` 在 `functions` 之外也读取 `semanticRedirects` 的 `(host, name)` 加入改归属计划。`shimImage` 仍沿用已验证的整条描述符规则：
   只改描述符 `szName` 指向 `win7fixups.dll`（`pIAT`/`pINT`/槽位地址完全不动），其余 thunk 由 `.def` 前转回原 Win7 系统模块并逐个用 6.1 导出表校验。

## 五个缺口的证据、根因与修法

### 1. `GetProcessMitigationPolicy` 与 `SetProcessMitigationPolicy`（kernel32，Win8 新增导出）

- **证据**：
  - `GetProcessMitigationPolicy` 在 6.1 `kernel32` 导出表不存在（YY-Thunks 6.1 dump 无、6.2 有）。主进程 GUI 启动早期在 RVA `0x35be7a9` 调用它（`policy=5`，缓冲 8 字节）后立即 `test eax,eax; je 0x35be86d`（`int3`）——minidbg2 在真机抓到 `rip` 停在该 `int3`。原 kit 回退返回 `FALSE + ERROR_NOT_SUPPORTED` 触发 Chromium `CHECK`。
  - `SetProcessMitigationPolicy` 同样不在 6.1 `kernel32` 导出表。Chromium `process_mitigations.cc:85-90` `SetProcessMitigationPolicyInternal` 用 `PCHECK(::SetProcessMitigationPolicy(...))` 检查返回值；对应二进制包装函数 RVA `0x34b1030` 调 kit 槽后 `test eax,eax; je 0x34b107f`（`PCHECK` fatal 路径）。原 kit 返回 `FALSE` 使 GPU 沙盒进程在 `LockDownSecurityMitigations` 处 `NOTREACHED` 崩溃（`0x34b10a9` → `0x753651e`）。
- **修法**：
  - `GetProcessMitigationPolicy` Win7 回退：将调用方 `length` 字节用 `volatile` 字节写循环清零（无 CRT `memset`），返回 `TRUE`；表行 `strategy: "emulate"`。语义依据：Windows 7 进程确实没有任何这些 mitigation-policy 标志，「活动掩码 = 0」是事实，而不是伪装支持。`CanSetProcessMitigationsPostStartup` 经源码核对只看静态常量白名单（`process_mitigations.cc:626`），不依赖该查询掩码，不会连锁误拒。
  - `SetProcessMitigationPolicy` Win7 回退：返回 `TRUE` 确认这次设置调用（与 VxKex x64 Win7 一致；确认请求但不让查询方看到虚构活动标志）。
  - 两者 `KIM_REAL` 在系统有真导出时 100% 委托真 kernel32 函数（Win8+ 原样行为不变）。
- **验证**：`kit-smoke` 强制模拟与默认委托双模式通过；真 Win7 `kit-smoke` PASS；真机 GUI 已越过 `0x35be86d`（并推进到后续阶段）。

### 2. `DuplicateHandle` 段句柄只读语义（Win7 已有 API，行为不同）

- **证据**（跨系统对照实验 `dup-semantics3.c`，完全按 `platform_shared_memory_region_win.cc` 的步骤）：
  空 DACL `CreateFileMappingW(PAGE_READWRITE)` → `DuplicateHandle`（`FILE_MAP_READ|FILE_MAP_WRITE|SECTION_QUERY|READ_CONTROL`）得到 `h2`（`GrantedAccess=0x20007`）→ 再 `DuplicateHandle`（`FILE_MAP_READ|SECTION_QUERY`）得到只读句柄 `hRO`（`GrantedAccess=0x5`）→ 最后调 `DuplicateHandle(hRO, ..., dwDesiredAccess=FILE_MAP_WRITE(0x2), FALSE, 0)` 检查是否可写：
  - **Windows 11**：返回 `FALSE`，`GetLastError()=5`（`ERROR_ACCESS_DENIED`）；
  - **Windows 7 SP1 6.1.7601**：返回 `TRUE`（`err=0`），且结果句柄能 `MapViewOfFile(FILE_MAP_WRITE)` 成功（实测可写地址非 NULL）。
  Chromium 的 `PlatformSharedMemoryRegion::CheckPlatformHandlePermissionsCorrespondToMode`（`platform_shared_memory_region_win.cc:346-370`）正是靠 `success == FALSE` 判断只读（`is_read_only = !success`），在 Win7 上因此把只读句柄误判成可写，`TakeOrFail`（二进制 `0x38d090`）返回错误，调用方 `CHECK` 在 RVA `0xc35e23` `int3`（真机日志在 `[env]` 后、`window-created` 前，minidbg2 抓到断点并在断点 `0x38d1a3` 处实测源句柄 `GrantedAccess=0x5`、`ebp(success)=1`）。
- **修法**（kit C `DuplicateHandle`，利用 `cImplemented` 规则替代前转）：
  - Win8+（`RtlGetVersion`）非模拟模式：直调真 `kernel32!DuplicateHandle`；
  - Win7 下仅拦截同时满足以下条件的情形：非 `DUPLICATE_SAME_ACCESS`；`dwDesiredAccess` 含 `SECTION_MAP_WRITE(0x2)`；源进程句柄是当前进程（`GetCurrentProcess()` 或 `-1`，绝不碰跨进程句柄）；`hSourceHandle` 非伪句柄（`(LONG_PTR)>0`）；`NtQuerySection` 返回 0（确认是段句柄）；`NtQueryObject(ObjectBasicInformation=0, 长度=56)` 读出的 `GrantedAccess`（`+4` 偏移，长度 56 已实测为准确结构大小）不含 `SECTION_MAP_WRITE`。命中时不调用 Win7 会漏出写权限的真函数，直接令 `*lpTargetHandle=NULL`（非空时）、`SetLastError(ERROR_ACCESS_DENIED)`、返回 `FALSE`——**既修好了调用方检查，又堵住了 Win7 从只读句柄复制出可写句柄的安全语义缺口**；其余一切调用原样透传。
- **验证**：`kit-smoke` 正反对照（只读句柄请求写拒绝、正常只读复制与 `SAME_ACCESS` 仍成功）双模式与真 Win7 均 PASS；真机 GUI 已越过 `0xc35e23` 并打出 `window-created`（+806ms）日志。

### 3. `user_agent_utils.cc` `GetPreRS5UniversalApiContractVersion` 的 pre-WIN10 `NOTREACHED`

- **证据与源码**（Chromium tag `156.0.8078.49` `components/embedder_support/user_agent_utils.cc`）：
  `GetUniversalApiContractVersion()` 仅用于 `UserAgentMetadata.platform_version`（`Sec-CH-UA-Platform-Version` 与 `userAgentData.platformVersion`；源码注释明写「Do not use this for runtime environment detection logic」，函数文档注释写「Otherwise, returns 0」）。当 `Kernel32Version() <= WIN10_RS4`（枚举 `0xc` = 12）时调用 `GetPreRS5UniversalApiContractVersion()`，后者只映射 `WIN10(7)..WIN10_RS4(12)` 到 `1..6`，其余落 `NOTREACHED()`（clang-cl 官方构建直接 `int3; ud2`）。
  真机在 `[env]` 日志后捕获到 `0x80000003` 于 RVA `0x352d592`（`rbx=4` = Win7 的 `Kernel32Version` 枚举，`rax=0xfffffffd` 来自 `lea eax,[rbx-7]`）。原 25 字节机器码块在 stock Electron 45.1.0 与打包 exe 中均唯一，无外部跳转落入槽内。
- **修法**（`tools/win7/useragent.mjs`，CLI `win7 useragent`，afterPack `20-build/0008` 执行）：
  只改这一处 25 字节槽：`call Kernel32Version` 原字节不动，随后 `cmp eax,7` → `jb pre_win10`（`xor ebx,ebx` 令 `major_version=0`），其余 `eax` 走 `lea ebx,[rax-6]`（原 `WIN10..RS4` → `1..6` 不变），汇合后 `xor edi,edi`（`minor_version=0`）跳回原来的格式化代码 `0x352d455` 生成 `"0.0.0"`。不改 `L"ws2_32"` 类字符串、不动 UA 字符串本体（UA 本体走 `GetOSVersion`）、不做全局版本伪装。经 `objdump` 核对所有新跳转精确落在指令边界且返回目标与原 `call` 目标不变。
- **门禁**：`package-check` `mustPatchUserAgentHint`（`--verify` 语义）在打包与 `install-check` 安装树上复核。单测覆盖唯一匹配/不动非可执行节诱饵/目标保持/字节级幂等。
- **验证状态**：真机已越过该断点并打出 `window-created`、`[nav] start`、`server-start`；最终干净安装包复核已通过（见文末验证状态）。

### 4. 沙盒 `STARTUPINFOEX` 属性导致子进程 `StartSandboxedProcess` 失败（`error_code=17`）

- **证据**：修完 `DuplicateHandle` 后 GUI 到 `window-created`，但 GPU/renderer 子进程日志报 `reason=launch-failed exit_code=17`，GPU 重试 9 次后主进程 FATAL `content\browser\gpu\gpu_data_manager_impl_private.cc:389 GPU process isn't usable. Goodbye.`。
  - 源码 `child_process_launcher_helper_win.cc:170`：`launch_result` 来自 `SandboxWin::StartSandboxedProcess`；`sandbox_types.h:56` 确认 `17 = SBOX_ERROR_PROC_THREAD_ATTRIBUTES`；`broker_services.cc:559` `if (!startup_info->BuildStartupInformation()) return base::unexpected(SBOX_ERROR_PROC_THREAD_ATTRIBUTES);`。
  - `StartupInformationHelper::BuildStartupInformation`（`startup_information_helper.cc`）对 `JOB_LIST`、`SECURITY_CAPABILITIES`、`ALL_APPLICATION_PACKAGES_POLICY`、`CHILD_PROCESS_POLICY` 失败直接 `return false`（`COMPONENT_FILTER` 仅容忍 `ERROR_NOT_SUPPORTED`）。
  - Win7 实测（`attr-probe`）：`HANDLE_LIST` 与 `MITIGATION_POLICY` 的 `Update` 在 Win7 **原生成功**；其余上述 5 项返回 `GetLastError() == ERROR_NOT_SUPPORTED (50)`。
  - 属性表二进制布局与部分列表实测（`attr-clean.c`，可继承句柄 `bInheritHandle=TRUE`）：`init(8)` 只实际添加 1 项（甚至 0 项）在 Win11 与 Win7 上 `CreateProcessW` 全部成功、子进程退出码精确为 42。说明 `CreateProcess` 按表头实际 `Count`（`+8`）处理条目，不要求等于初始化 `MaxCount`（`+4`）。（先前 `err=87` 是测试误放不可继承句柄进 `HANDLE_LIST` 的假失败，已在工具与文档里更正记录。）
- **修法**：kit C `UpdateProcThreadAttribute`（借 VxKex `Ext_UpdateProcThreadAttribute` 语义）：
  - Win8+ 非模拟模式 100% 直调真函数；
  - Win7/模拟模式先调真函数，成功则原样返回（`HANDLE_LIST` 句柄白名单等原生生效）；仅当 `GetLastError() == ERROR_NOT_SUPPORTED(50)` 时：`MITIGATION_POLICY` 按 Win7 的 `DEP|ATL|SEHOP` 掩码和 `DWORD` 大小重试一次，仍不支持则与其它不支持属性一样跳过并 `SetLastError(ERROR_SUCCESS)` 返回 `TRUE`（让 `BuildStartupInformation` 计数正常递减到 0，其 `CHECK(expected_attributes == 0)` 通过）。非 `ERROR_NOT_SUPPORTED` 的真实错误不掩盖、原样返回 `FALSE`。
- **验证**：`kit-smoke` 在本机 `kernel32` 不支持 `JOB_LIST` 时自动验证跳过 + 部分列表 `CreateProcess` 子进程退出码 42；在支持 `JOB_LIST` 的系统验证委托成功——本地双模式及真 Win7 均已 PASS。真机 GUI 的子进程状态从 `launch-failed exit_code=17` 推进为子进程真正被创建并进入沙盒子进程初始化内部。

### 5. `NtQueryInformationProcess(ProcessHandleTable=58)` 在 Win7 不存在 → renderer `SBOX_FATAL_CLOSEHANDLES=7010`

- **证据**：子进程被成功创建后，renderer 以 `exit_code=7010` 退出（`childdbg` 捕获 `EXIT pid=... exitCode=7010 (0x1b62)`，无 `int3` 前兆）。
  - 源码 `sandbox_types.h:188`：`SBOX_FATAL_CLOSEHANDLES = 7010 // Failed to close pending handles`；`target_services.cc:146-147` `if (!CloseOpenHandles(&is_csrss_connected)) ::TerminateProcess(::GetCurrentProcess(), SBOX_FATAL_CLOSEHANDLES);`。
  - `handle_closer_agent.cc:173-180`：`HandleCloserAgent::CloseHandles` 调 `NtQueryInformationProcess(GetCurrentProcess(), ProcessHandleTable=58, handles, ...)`，非 `NT_SUCCESS` 即返回 `false`。
  - Win7 实测（`hnd-enum.c`）：`NtQueryInformationProcess(class=58)` 返回 `0xC0000003`（`STATUS_INVALID_INFO_CLASS`）；Win11 同类调用 `status=0x0` 成功。
- **方案取舍（含一次失败实验的诚实记录）**：
  - 第一版尝试 `tools/win7/importname.mjs`（只把 `ntdll.dll` 描述符里该 ILT 槽的名字字符串改成 kit 导出的 `KimiQueryInfoProcTable`）——**失败**：Win7 加载器因此去 **`ntdll.dll`**（描述符仍指向它）里找 `KimiQueryInfoProcTable`，主进程直接以 `0xC0000139`（`STATUS_ENTRYPOINT_NOT_FOUND`，`Last Result=-1073741511`）在入口前退出。教训：导入项的名字由**所属描述符的模块名**共同决定，改名必须改模块归属或放进新描述符。该工具与其接线、测试已删除，不留在仓库里。
  - 最终采用完全复用既有 `shimimports` 机制的 `semanticRedirects`：
    - `config/win7-missing.json` `semanticRedirects` 声明 `{ name: "NtQueryInformationProcess", host: "ntdll.dll", kit: "win7fixups" }`（`win7table.mjs` 校验字段）；
    - `shimPlan()` 并入 `semanticRedirects`，`shimimports` 把主 exe 的 `ntdll.dll` 静态描述符（实测只有 **8 个按名导入、0 个序数导入**）整条 `szName` 改指到 `win7fixups.dll`（`pIAT`/`pINT` 与槽位地址不动），其余 **7 个** ntdll 导入由 `.def` 生成回 `ntdll` 的 forwarder 并由 `kit build` `checkForwardTargets` 对照 6.1 `ntdll.dll` 导出表逐个验证；`NtQueryInformationProcess` 由 kit C `__declspec(dllexport)` 实现（`cImplemented` 规则保证它不会被写成 forwarder）。
  - kit C `NtQueryInformationProcess` 行为：
    - 非类 58、`kim_os_is_win8plus() && !emulate_only`、或非本进程句柄 → 经 `kim_system("ntdll.dll", "NtQueryInformationProcess")` 原样调用真 ntdll 函数（新系统与其它 info class 100% 原生行为）；
    - Win7 本进程类 58 → 用 Win7 原生 `ntdll!NtQuerySystemInformation(SystemHandleInformation=16)` 枚举系统句柄（动态 `GetProcAddress`，堆缓冲按 `got` 扩容重试最多 8 次），过滤本 PID 条目并写成 `uint32_t` 句柄值数组与 `ReturnLength` 字节数（手动字节写入无 CRT；缓冲不足返回标准 `STATUS_INFO_LENGTH_MISMATCH(0xC0000004)`）。`SystemHandleInformation` 布局经 Win7 运行时实测核对（`NumberOfHandles` 在 `+0`、条目自字节 `+8` 起每条 24 字节、`UniqueProcessId` USHORT 在条目 `+0`、`HandleValue` USHORT 在条目 `+6`），枚举出的本进程句柄数与 `GetProcessHandleCount` **完全相等**（Win7 26=26，Win11 对照 74=74），并精确找到测试创建的两个已知句柄。
  - 这使 Chromium 的 `HandleCloserAgent` **真正执行**沙盒挂起句柄清理（而不是像 VxKex 那样靠加载 `verifier.dll` 跳过清理），随后它的 `SetHandleInformation`/`CloseHandle`/关闭后补 dummy Event 等均为 Win7 原生 API。

## 门禁汇总

- `package-check`（`config/package-assertions.json` + `tools/package/check.mjs`）在本 ADR 相关机制上新增的断言：
  - `mustImportFromKit`（主 exe 从 `win7fixups.dll` 导入 `NtQueryInformationProcess` 且不再从 `ntdll.dll` 导入它，且 kit 以非前转实现导出该符号）；
  - 此前的 `mustRouteLookup`、`mustPatchUserAgentHint`、`mustTargetKitProcessPrng`、`mustRequireFirstInArchive`、`mustContain` 也全部读最终发布物本身。
- `kit-smoke` 覆盖上述所有 C 实现（双模式在 CI `series` 跑，在 Win7 由 `probe.cmd kit` 跑）。
- `node --test` 单测覆盖 `lookup.mjs`、`useragent.mjs`、`shimPlan` 含 `semanticRedirects`、`bootstrapSource`/`detectHost` 一致性与 `edition()` 裸全局行为。

## 验证状态（最终干净安装包真机复核已通过，2026-12-22 19:4x）

- 安装包：`kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe`，148,620,784 字节，sha256 `1fb055be3da914fd1b1817f5d5987de52c89794d8dce63b4e5ce4b6efc059240`，由干净 `build package` 产出；安装后已装 `KimiCodeCommunity.exe` sha256 `304e2869cee65ef3fefe36becefd534f6416f29f4ff84d5bae6edabc3c76c52a` 与构建树完全一致（零手工替换）。
- 构建机门禁：`package-check` 668/668（`win-unpacked` 与 `install-check` 装出的树各 668 项全过），`win7 imports` 0 未覆盖/0 UCRT，`win7 depends` 254 个二进制 0 failing，两条 `win7 graph` 0 unresolved，`win7 runcheck` 5/5，`check-bundle` 4/4，`make check` 7/7，`node --test` 29/29，`kit smoke` 默认委托与 `KIMI_KIT_EMULATE_ONLY=1` 双模式均 PASS。
- 裸 Win7 真机（无 VxKex，`PRECONDITIONS_OK`）：
  - `kit-smoke` 全项 PASS（含本 ADR 全部 C 实现自检：GetHostNameW、GetProcessMitigationPolicy、DuplicateHandle 只读守卫、UpdateProcThreadAttribute 部分列表子进程退出码 42、ProcessHandleTable 类 58 枚举数与 `GetProcessHandleCount` 一致且找到已知句柄）。
  - shell `SHELL_OK` + `ALL_HELPER_TOOLS_OK` + 文件往返 `FILE_ROUNDTRIP_OK`；terminal `TERM_OK` + `NATIVE_OK 3/8`。
  - 默认参数 GUI 启动（Session 1，仅 `--enable-logging`）：7 个进程存活 45 秒以上，`win7fixups` 在 7/7 进程加载、外部注入模块为 0；主窗口 `title=[Kimi Code]` `IsWindowVisible=1` 最大化可见；GPU/renderer 子进程无 `launch-failed`、无 `7010`、无 `renderer gone`；日志经 `window-created`、内嵌 server `listening`/`connected`、renderer `auth.check`/`server.health`/`server.models`/`config.load`/`sessions.*` 全部 `ok` 到达 **`ui-ready at=+3077ms`**；官方 7 个进程与官方主日志（0 行追加）完全不受干扰。
- 证据文件：`reports/manual/win7-hostprobe-2026-12-22T11-33-06Z.md`、`reports/manual/win7-gui-clean-2026-12-22T11-36Z.md`、`reports/manual/win7-verdict.md` 顶部当前结论。
- 剩余边界：未配置社区版模型 provider/BYOK 凭据，未跑真实 LLM 对话 turn；本 ADR 不声称已验证模型推理对话本身。
