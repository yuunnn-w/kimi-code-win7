# Windows 7 真机结论（2026-12-21，host: azusa@192.168.0.107, 6.1.7601 x64）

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
   在此之前 release 只能声明「未在 Windows 7 上可用」。

对工具的一条正确理解（避免误读证据）：`YY.Depends.Analyzer /IgnoreReady` 会跳过「YY-Thunks 已有桩」的 API，
而那正是我们自己提供的那些，所以它报 0 failing 不代表没有问题；去掉该参数时它与 `win7 graph` 一致
（列出同样 4 项，并标注 `YY-Thunks Ready: Yes` — 只表示有桩，不表示 Win7 支持）。
**主门禁是 `win7 graph`**，`make gate` 只是第二意见。
