# Windows 7 验证报告 — 上游 pin `1.8.0-canary.20261222081704-f36086c`（2026-12-22 20:43）

- 上游 tag：`kimi-code-desktop@1.8.0-canary.20261222081704-f36086c`（commit `f36086cd81b196f75c5afcbee90434342a6716a4`），Electron `45.1.0` / Chromium `156.0.8078.49`。
- 安装包：`kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261222081704.f36086c-win-x64.exe`
  - size：`148,636,126` 字节；sha256：`b5194c06df1d5c7420b4f6654ec38565fdb178cd9521993b162fd96427cfba23`。
  - 由本地干净 `build dist`（与 CI `app` job 同一配方）一次完整跑通（exit=0）产出。
- 机器与方式：`azusa@192.168.0.107`（Windows 7 SP1 x64 `6.1.7601`）。安装包零手工替换、无 VxKex（各探针步骤均 `PRECONDITIONS_OK`，GUI 7 个进程外部注入模块计数全 0）。

## 1. 构建机门禁（同一次 `build dist` 内部）

- `package check`：668/668 全过（`win-unpacked` 与 `package install-check` 静默安装后的目录各 668 项全过）；
- `win7 imports`：0 未覆盖、0 UCRT 导入者；
- `win7 depends`（YY.Depends.Analyzer）：**254 个二进制 0 failing**；
- `win7 graph`：入口 `KimiCodeCommunity.exe` 与入口 `resources/windows-bash/usr/bin/bash.exe` 两条链均 **0 unresolved**；
- `win7 runcheck`：5/5（含真 pty 与原生 addon 加载）；
- `edition check-bundle`：**5 rule(s), 0 did not fire**（含新增 `useDesktopAnnouncement.ts -> stubs/useDesktopAnnouncement.ts`，requester 为 `app.vue`）。

## 2. 真机 A 组与附加能力

- hostprobe A 组报告：`reports/manual/win7-hostprobe-2026-12-22T12-43-04Z.md`（报告头安装包 sha256 即 `b5194c06df1d5c7420b4f6654ec38565fdb178cd9521993b162fd96427cfba23`）：
  - `installer_exit=0`；已安装 `KimiCodeCommunity.exe` 实测 sha256 `63feb5eb311f0f2fbbcd8183daf53d3f3b8f46a2fe615fb66c01b1b121f57706`，与构建目录 `win-unpacked` 完全一致（零手工替换）；
  - `shell`：bash `5.3.20(2)`、`SHELL_OK`、`MSYS_NT-6.1-7601 3.6.11`、`ALL_HELPER_TOOLS_OK`；
  - `kit`：`kit-smoke` 全项 PASS，`kit_smoke_exit=0`；
  - `terminal`：`TERM_OK`（winpty）、`NATIVE_OK 3/8`（全部 exit 0）。
- 附加能力：`ELECTRON_RUN_AS_NODE=1` 下 `os.hostname()` = `azusa-PC`（exit 0）；bash 文件写/读/删往返 `FILE_ROUNDTRIP_OK`（exit 0）。
- PowerShell 2.0 回退命令（`10-win7/0002`）：在同机 PowerShell 2.0 实测输出 JSON（`[Console]::Out.Write`），解析出 91 个进程，`ProcessId`/`ParentProcessId`/`Name`/`StartedAt` 全部合法（上游原命令的 `Get-CimInstance`/`ConvertTo-Json` 在本机 PS 2.0 不存在）。

## 3. 真机 GUI 默认启动与官方目录隔离

- 参数仅 `--enable-logging`（无 `--user-data-dir` 覆盖），计划任务在交互 Session 1 启动，45 秒后采样：
  - **7 个 `KimiCodeCommunity.exe` 进程在 Session 1 存活**（主 PID 2788、crashpad、gpu、network utility、3 个 renderer）；
  - 模块：`win7fixups.dll` 在 **7/7** 进程加载，`kexdll=0`、`verifier=0`、`kxcryp=0`；
  - 主窗口（Session 1 `EnumWindows`）：`hwnd=197202 pid=2788 vis=1 iconic=0 rect=-11,0-1931,1035 cls=[Chrome_WidgetWin_1] title=[Kimi Code]`（可见、最大化）；
  - 主日志：`[win7-compat] degraded for Windows 6.1 ... needsCompatKit:true` 生效，`embedded server listening on http://127.0.0.1:50799`，`ui-ready at=+3249ms`，无崩溃标记。
- 官方目录与数据隔离：社区只写 `~/.kimi-code-community` 与 `%APPDATA%\KimiCodeCommunity`；测试前后官方主日志 `~/.kimi-code/logs/kimi-code-desktop.log` 均为 **732,806** 字节（`appendedLines=0`、无社区 PID 泄漏）。
- **关于官方进程数量的如实说明**：本 pin 测试开始（20:42）时官方 `Kimi Code.exe` 进程数为 0。查证官方主日志末尾最后一行是 `2026-12-22T12:19:18.400Z INFO  [m2928] [kimi-desktop] quitting`（北京时间 **20:19:18** 正常退出），比本测试早约 23 分钟；官方 `C:\Program Files\Kimi Code\Kimi Code.exe` 修改时间仍为 `2026/12/21 22:07` 未变。我们没有终止或启动官方进程。此前在 `9d2c7ea` 包上已实测过与同时运行的官方 7 进程共存且官方日志 0 行追加（记录见下方保留的历史报告与 `win7-gui-clean-2026-12-22T11-36Z.md`）。

## 4. 社区主日志全文

```text
2026-12-22T12:43:41.468Z INFO  [m2788] [launch] version=1.7.2 channel=stable launch=f2aab0a030cf os=win32 6.1.7601 (kernel 6.1.7601) arch=x64 electron=45.1.0 chrome=156.0.8078.49 cpus=20 cpu_model="12th Gen Intel(R) Core(TM) i7-12700" mem=65346MB log=~\.kimi-code-community\logs\kimi-code-desktop.log
2026-12-22T12:43:41.468Z INFO  [m2788] [win7-compat] degraded for Windows 6.1: {"platform":"win32","windowsVersion":{"major":6,"minor":1,"build":7601},"needsCompatKit":true,"features":{"conpty":false,"perMonitorDpiV2":false,"directComposition":false,"dwmCloak":false,"gpuCompositing":false},"switches":["--disable-gpu-compositing","--disable-direct-composition"],"degradation":{"terminal.conpty":"legacy","gpu.webgl":"canvas-2d","window.animations":"none","window.dwmShadow":"none"}}
2026-12-22T12:43:41.482Z INFO  [m2788] [crash] reporter started (local only) dir=~\.kimi-code-community\logs\desktop-crashes\stable
2026-12-22T12:43:41.914Z INFO  [m2788] [startup] app-ready at=+498ms
2026-12-22T12:43:41.915Z INFO  [m2788] [env] locale=zh-CN system_locale=zh-CN theme=light vibrancy=on hw_accel=on displays=1(1280x720@1.5x)
2026-12-22T12:43:42.076Z INFO  [m2788] [startup] window-created at=+660ms
2026-12-22T12:43:42.155Z INFO  [m2788] [nav] start url=data:(inline page) at=+739ms
2026-12-22T12:43:42.164Z INFO  [m2788] [startup] shell-env-ready at=+748ms waited=0ms
2026-12-22T12:43:42.164Z INFO  [m2788] [gpu] {"devices":[{"active":false,"vendorId":4318,"deviceId":9479,"deviceString":"NVIDIA GeForce RTX 3050","driverVersion":"30.0.14.7411"}]}
2026-12-22T12:43:42.172Z INFO  [m2788] [startup] server-start at=+757ms
2026-12-22T12:43:42.175Z INFO  [m2788] [gpu] features=direct_rendering_display_compositor:disabled_off_ok,gpu_compositing:disabled_software,raw_draw:disabled_off_ok,skia_graphite:unavailable_off,trees_in_viz:disabled_off,webnn:disabled_off
2026-12-22T12:43:42.227Z INFO  [m2788] [nav] finish at=+811ms renderer_pid=5108
2026-12-22T12:43:42.371Z INFO  [m2788] [kimi-desktop diag] zoom factor=1 level=0 devicePixelRatio=1.5 url=data:(inline page)
2026-12-22T12:43:43.467Z INFO  [m2788] [screenshot] native-window=459252 {"ok":true,"style":67108864,"transitionResult":0,"fullscreenResult":0,"monitor":{"x":0,"y":0,"width":1920,"height":1080}}
2026-12-22T12:43:43.537Z INFO  [m2788] [screenshot] overlay-painted display=1618285296 elapsed_ms=88 bounds={"x":0,"y":0,"width":1280,"height":720}
2026-12-22T12:43:43.738Z INFO  [m2788] [kimi-desktop] embedded server listening on http://127.0.0.1:50799
2026-12-22T12:43:43.738Z INFO  [m2788] [startup] server-ready at=+2323ms took=1566ms
2026-12-22T12:43:43.738Z INFO  [m2788] [kimi-desktop] connected to http://127.0.0.1:50799
2026-12-22T12:43:43.741Z INFO  [m2788] [startup] load-url at=+2326ms url=app://renderer/index.html
2026-12-22T12:43:43.748Z INFO  [m2788] [nav] start url=app://renderer/index.html at=+2333ms
2026-12-22T12:43:43.762Z INFO  [m2788] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"
2026-12-22T12:43:44.032Z INFO  [m2788] [startup] boot-auth at=+2617ms
2026-12-22T12:43:44.128Z INFO  [r5724] [renderer] [boot] auth.check start  {"runId":1}
2026-12-22T12:43:44.189Z INFO  [m2788] [startup] ui-mounted at=+2773ms
2026-12-22T12:43:44.322Z INFO  [m2788] [nav] finish at=+2906ms renderer_pid=5724
2026-12-22T12:43:44.322Z INFO  [m2788] [startup] load-url-done at=+2907ms took=581ms
2026-12-22T12:43:44.329Z INFO  [r5724] [renderer] [boot] auth.check ok  {"runId":1,"durationMs":199}
2026-12-22T12:43:44.334Z INFO  [r5724] [renderer] [boot] server.health start  {"runId":1}
2026-12-22T12:43:44.334Z INFO  [r5724] [renderer] [boot] server.server-meta start  {"runId":1}
2026-12-22T12:43:44.334Z INFO  [r5724] [renderer] [boot] server.models start  {"runId":1}
2026-12-22T12:43:44.335Z INFO  [m2788] [startup] boot-server at=+2919ms
2026-12-22T12:43:44.336Z INFO  [m2788] [kimi-desktop diag] zoom factor=1 level=0 devicePixelRatio=1.5 url=app://renderer/index.html
2026-12-22T12:43:44.477Z INFO  [r5724] [renderer] [boot] server.models ok  {"runId":1,"durationMs":144}
2026-12-22T12:43:44.478Z INFO  [r5724] [renderer] [boot] server.health ok  {"runId":1,"durationMs":144}
2026-12-22T12:43:44.478Z INFO  [r5724] [renderer] [boot] server.server-meta ok  {"runId":1,"durationMs":144}
2026-12-22T12:43:44.478Z INFO  [r5724] [renderer] [boot] config.load start  {"runId":1}
2026-12-22T12:43:44.478Z INFO  [m2788] [startup] boot-config at=+3063ms
2026-12-22T12:43:44.482Z INFO  [r5724] [renderer] [boot] config.load ok  {"runId":1,"durationMs":4}
2026-12-22T12:43:44.482Z INFO  [r5724] [renderer] [boot] sessions.first-page start  {"runId":1}
2026-12-22T12:43:44.482Z INFO  [r5724] [renderer] [boot] sessions.workspaces.list start  {"runId":1}
2026-12-22T12:43:44.482Z INFO  [r5724] [renderer] [boot] sessions.workspaces.home start  {"runId":1}
2026-12-22T12:43:44.483Z INFO  [m2788] [startup] boot-sessions at=+3067ms
2026-12-22T12:43:44.590Z INFO  [r5724] [renderer] [boot] sessions.workspaces.home ok  {"runId":1,"durationMs":106}
2026-12-22T12:43:44.590Z INFO  [r5724] [renderer] [boot] sessions.workspaces.list ok  {"runId":1,"durationMs":108}
2026-12-22T12:43:44.591Z INFO  [r5724] [renderer] [boot] sessions.initial start  {"runId":1}
2026-12-22T12:43:44.591Z INFO  [r5724] [renderer] [boot] sessions.first-page ok  {"runId":1,"durationMs":109}
2026-12-22T12:43:44.651Z INFO  [r5724] [renderer] [boot] sessions.initial ok  {"runId":1,"durationMs":61}
2026-12-22T12:43:44.659Z INFO  [m2788] [startup] boot-session at=+3244ms
2026-12-22T12:43:44.665Z INFO  [m2788] [startup] ui-ready at=+3249ms
```
