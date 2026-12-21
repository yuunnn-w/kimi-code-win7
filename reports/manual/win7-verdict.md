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
