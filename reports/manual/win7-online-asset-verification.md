# 线上 v0.1.0 实际资产 Windows 7 复核报告 — 2026-12-22

- Release：`v0.1.0`（`yuunnn-w/kimi-code-win7`），资产由 CI run **`51049611284`** 的 `app` job 在 headSha `8238a57` 全绿后通过 `release upload` 发布（`series` 与 `app` 两个 job 均为 `success`）。
- 资产名：`kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe`
- asset id：`921392078`，`updated_at`：`2026-12-22T12:03:48Z`，`state=uploaded`。
- 字节数：`size = 151215002`（GitHub API 报告值与实际下载文件字节数一致）。
- SHA-256：`20477cf00acb00451f5f681749fcbeeb1a50db84601459277c5472a058f73a99`（GitHub API `digest` 字段为 `sha256:20477cf00acb00451f5f681749fcbeeb1a50db84601459277c5472a058f73a99`，与下载文件本地计算的 sha256 **完全一致**）。
- 测试机器与方式：`azusa@192.168.0.107`（Windows 7 SP1 x64 `6.1.7601`）。通过 `hostprobe push` 将这份**从线上下载回来的安装包**作为唯一安装源 `D:\Code\kimi-code-win7\installer.exe` 推入目标机，清理社区旧状态后静默安装；测试过程**零手工替换任何已安装文件**（安装后的 `KimiCodeCommunity.exe` sha256 为 `b388507b307b10028adce30201ad5c1df003f388f1144b570cb6266c57ff3c94`），无 VxKex（全部 `PRECONDITIONS_OK`，外部注入模块计数为 0）。

## 1. A 组安装 / shell / kit / terminal（hostprobe）

完整原始报告：`reports/manual/win7-hostprobe-2026-12-22T12-05-11Z.md`（其报告头记录的安装包 sha256 即为上面的 `20477cf00acb00451f5f681749fcbeeb1a50db84601459277c5472a058f73a99`）。结果：

- `snapshot` → `install`：`installer_exit=0`，`OK exe: C:\Users\azusa\AppData\Local\Programs\KimiCodeCommunity\KimiCodeCommunity.exe`，`OK win7fixups.dll next to exe`；
- `shell`：`PRECONDITIONS_OK`、bash `5.3.20(2)-release`、`SHELL_OK`、`MSYS_NT-6.1-7601 3.6.11-00eb8435.x86_64`、`ALL_HELPER_TOOLS_OK`、`HELPER_TOOLS_EXIT=0`；
- `kit`：`PRECONDITIONS_OK`、`kit-smoke` 全项 PASS（含地址等待、时钟、ProcessPrng、栈边界、HSTRING/RoInitialize、GetHostNameW、GetProcessMitigationPolicy、DuplicateHandle 只读守卫、UpdateProcThreadAttribute、ProcessHandleTable 类 58），`kit_smoke_exit=0`；
- `terminal`：`PRECONDITIONS_OK`、`TERM_OK`（exit 0，winpty 0.4.4-dev 真起 shell）、`NATIVE_OK 6/12`（exit 0；CI runner 上由 MSVC 源码构建的 6 个 win32-x64 原生 addon 全部在发布运行时内加载成功）。

## 2. GUI 默认启动与官方分离核对（零参数覆盖）

- 启动参数：仅 `--enable-logging`（无 `--user-data-dir`、无 `KIMI_CODE_HOME` 覆盖），经计划任务在交互桌面 **Session 1** 启动，等待 **45 秒**后采样。
- 社区进程：**7** 个 `KimiCodeCommunity.exe` 进程全部在 Session 1 存活（PID：`3868`, `4044`, `1668`, `4288`, `3312`, `5156`, `3232`）。
- 模块加载：`win7fixups.dll` 在 **7/7** 进程加载；外部注入模块 `kexdll`=0、`verifier.dll`=0、`kxcryp`=0。
- 主窗口（Session 1 内 `EnumWindows` 实测）：`hwnd=917602 pid=3868 vis=1 iconic=0 rect=-11,0-1931,1035 cls=[Chrome_WidgetWin_1] title=[Kimi Code]` —— 标题 `Kimi Code`、`IsWindowVisible=1`、最大化。
- 主日志：包含 `degraded for Windows 6.1`（Win7 开关生效）、`window-created`、`embedded server listening`、`connected to`、`ui-ready`，无 `renderer gone reason=crashed`、无 `GPU process isn't usable`、无 `0xC0000005`。
- 官方隔离：官方 `Kimi Code.exe` 进程数保持 **7**，官方主日志 `appendOnly=true`、`appendedLines=0`、`leakedCommPidsInOfficial=[]`（社区日志/崩溃目录在 `~/.kimi-code-community`，userData 在 `%APPDATA%\KimiCodeCommunity`）。
- 已安装主程序 sha256（GUI 测试后实测）：`b388507b307b10028adce30201ad5c1df003f388f1144b570cb6266c57ff3c94`（未被测试脚本改写）。

## 3. 线上资产运行时社区主日志全文

```text
2026-12-22T12:06:47.749Z INFO  [m3868] [launch] version=1.7.1 channel=stable launch=368dc30a28dc os=win32 6.1.7601 (kernel 6.1.7601) arch=x64 electron=45.1.0 chrome=156.0.8078.49 cpus=20 cpu_model="12th Gen Intel(R) Core(TM) i7-12700" mem=65346MB log=~\.kimi-code-community\logs\kimi-code-desktop.log
2026-12-22T12:06:47.750Z INFO  [m3868] [win7-compat] degraded for Windows 6.1: {"platform":"win32","windowsVersion":{"major":6,"minor":1,"build":7601},"needsCompatKit":true,"features":{"conpty":false,"perMonitorDpiV2":false,"directComposition":false,"dwmCloak":false,"gpuCompositing":false},"switches":["--disable-gpu-compositing","--disable-direct-composition"],"degradation":{"terminal.conpty":"legacy","gpu.webgl":"canvas-2d","window.animations":"none","window.dwmShadow":"none"}}
2026-12-22T12:06:47.764Z INFO  [m3868] [crash] reporter started (local only) dir=~\.kimi-code-community\logs\desktop-crashes\stable
2026-12-22T12:06:48.168Z INFO  [m3868] [startup] app-ready at=+464ms
2026-12-22T12:06:48.171Z INFO  [m3868] [env] locale=zh-CN system_locale=zh-CN theme=light vibrancy=on hw_accel=on displays=1(1280x720@1.5x)
2026-12-22T12:06:48.243Z INFO  [m3868] [startup] window-created at=+538ms
2026-12-22T12:06:48.265Z INFO  [m3868] [nav] start url=data:(inline page) at=+560ms
2026-12-22T12:06:48.273Z INFO  [m3868] [startup] shell-env-ready at=+568ms waited=0ms
2026-12-22T12:06:48.273Z INFO  [m3868] [gpu] {"devices":[{"active":false,"vendorId":4318,"deviceId":9479,"deviceString":"NVIDIA GeForce RTX 3050","driverVersion":"30.0.14.7411"}]}
2026-12-22T12:06:48.280Z INFO  [m3868] [startup] server-start at=+576ms
2026-12-22T12:06:48.284Z INFO  [m3868] [gpu] features=direct_rendering_display_compositor:disabled_off_ok,gpu_compositing:disabled_software,raw_draw:disabled_off_ok,skia_graphite:unavailable_off,trees_in_viz:disabled_off,webnn:disabled_off
2026-12-22T12:06:48.322Z INFO  [m3868] [nav] finish at=+617ms renderer_pid=840
2026-12-22T12:06:48.359Z INFO  [m3868] [kimi-desktop diag] zoom factor=1 level=0 devicePixelRatio=1.5 url=data:(inline page)
2026-12-22T12:06:49.668Z INFO  [m3868] [kimi-desktop] embedded server listening on http://127.0.0.1:50779
2026-12-22T12:06:49.669Z INFO  [m3868] [startup] server-ready at=+1964ms took=1389ms
2026-12-22T12:06:49.669Z INFO  [m3868] [kimi-desktop] connected to http://127.0.0.1:50779
2026-12-22T12:06:49.672Z INFO  [m3868] [startup] load-url at=+1967ms url=app://renderer/index.html
2026-12-22T12:06:49.676Z INFO  [m3868] [nav] start url=app://renderer/index.html at=+1971ms
2026-12-22T12:06:49.683Z INFO  [m3868] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"
2026-12-22T12:06:49.704Z INFO  [m3868] [screenshot] native-window=328158 {"ok":true,"style":67108864,"transitionResult":0,"fullscreenResult":0,"monitor":{"x":0,"y":0,"width":1920,"height":1080}}
2026-12-22T12:06:49.777Z INFO  [m3868] [screenshot] overlay-painted display=1618285296 elapsed_ms=88 bounds={"x":0,"y":0,"width":1280,"height":720}
2026-12-22T12:06:49.929Z INFO  [m3868] [startup] boot-auth at=+2224ms
2026-12-22T12:06:49.985Z INFO  [r5156] [renderer] [boot] auth.check start  {"runId":1}
2026-12-22T12:06:50.018Z INFO  [m3868] [startup] ui-mounted at=+2313ms
2026-12-22T12:06:50.025Z WARN  [m3868] [kimi-desktop] global shortcut Shift+CommandOrControl+Space not registered (already taken)
2026-12-22T12:06:50.026Z WARN  [m3868] [kimi-desktop] global shortcut Shift+CommandOrControl+S not registered (already taken)
2026-12-22T12:06:50.110Z INFO  [m3868] [nav] finish at=+2405ms renderer_pid=5156
2026-12-22T12:06:50.110Z INFO  [m3868] [startup] load-url-done at=+2406ms took=438ms
2026-12-22T12:06:50.114Z INFO  [r5156] [renderer] [boot] auth.check ok  {"runId":1,"durationMs":126}
2026-12-22T12:06:50.117Z INFO  [r5156] [renderer] [boot] server.health start  {"runId":1}
2026-12-22T12:06:50.118Z INFO  [r5156] [renderer] [boot] server.server-meta start  {"runId":1}
2026-12-22T12:06:50.118Z INFO  [r5156] [renderer] [boot] server.models start  {"runId":1}
2026-12-22T12:06:50.119Z INFO  [m3868] [startup] boot-server at=+2414ms
2026-12-22T12:06:50.119Z INFO  [m3868] [kimi-desktop diag] zoom factor=1 level=0 devicePixelRatio=1.5 url=app://renderer/index.html
2026-12-22T12:06:50.223Z INFO  [r5156] [renderer] [boot] server.health ok  {"runId":1,"durationMs":106}
2026-12-22T12:06:50.224Z INFO  [r5156] [renderer] [boot] server.models ok  {"runId":1,"durationMs":106}
2026-12-22T12:06:50.419Z INFO  [r5156] [renderer] [boot] server.server-meta ok  {"runId":1,"durationMs":301}
2026-12-22T12:06:50.419Z INFO  [r5156] [renderer] [boot] config.load start  {"runId":1}
2026-12-22T12:06:50.419Z INFO  [m3868] [startup] boot-config at=+2715ms
2026-12-22T12:06:50.424Z INFO  [r5156] [renderer] [boot] config.load ok  {"runId":1,"durationMs":6}
2026-12-22T12:06:50.424Z INFO  [r5156] [renderer] [boot] sessions.first-page start  {"runId":1}
2026-12-22T12:06:50.425Z INFO  [r5156] [renderer] [boot] sessions.workspaces.list start  {"runId":1}
2026-12-22T12:06:50.425Z INFO  [r5156] [renderer] [boot] sessions.workspaces.home start  {"runId":1}
2026-12-22T12:06:50.425Z INFO  [m3868] [startup] boot-sessions at=+2720ms
2026-12-22T12:06:50.432Z INFO  [r5156] [renderer] [boot] sessions.workspaces.list ok  {"runId":1,"durationMs":7}
2026-12-22T12:06:50.432Z INFO  [r5156] [renderer] [boot] sessions.first-page ok  {"runId":1,"durationMs":8}
2026-12-22T12:06:50.432Z INFO  [r5156] [renderer] [boot] sessions.workspaces.home ok  {"runId":1,"durationMs":8}
2026-12-22T12:06:50.432Z INFO  [r5156] [renderer] [boot] sessions.initial start  {"runId":1}
2026-12-22T12:06:50.436Z INFO  [r5156] [renderer] [boot] sessions.initial ok  {"runId":1,"durationMs":4}
2026-12-22T12:06:50.442Z INFO  [m3868] [startup] boot-session at=+2737ms
2026-12-22T12:06:50.448Z INFO  [m3868] [startup] ui-ready at=+2743ms
```
