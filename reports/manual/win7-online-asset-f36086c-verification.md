# 线上 v0.1.0 实际资产复核报告（上游 pin 1.8.0-canary.20261222081704-f36086c）

- CI：run **`51061235206`**（commit `4f68165`），`series` 与 `app` 两个 job 均 **`success`**，`app` 通过 `release upload` 发布该构建到 `v0.1.0`。旧 pin 名称的历史资产已移除，`v0.1.0` 上只保留这一个 Windows 安装包。
- 线上资产：`kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261222081704.f36086c-win-x64.exe`，asset id `921651289`，`state=uploaded`，`updated_at=2026-12-22T13:00:23Z`。
- 大小：`151230650` 字节；SHA-256：`9e81320cc906e8973049ba79a510a9ad2ae94e468c8582935d3ca14a733ad621`。GitHub API 的 `size` 与 `digest`（`sha256:9e81320cc906e8973049ba79a510a9ad2ae94e468c8582935d3ca14a733ad621`）和从 GitHub 实际下载回来的文件逐项一致。
- Win7 实测方式：把这份下载回来的线上安装包传到目标机作为唯一安装源静默安装（`installer_exit=0`），全程无 VxKex、安装后零手工替换文件（安装后 `KimiCodeCommunity.exe` 实测 sha256 `96b62389d711397c76440fe87491a44a37d39c0828ca2a79f46576d0ea426f30`，GUI 测试后复核未变）。

## A 组安装 / shell / kit / terminal

完整原始报告：`reports/manual/win7-hostprobe-2026-12-22T13-03-01Z.md`（报告头安装包 sha256 即 `9e81320cc906e8973049ba79a510a9ad2ae94e468c8582935d3ca14a733ad621`）。
- `installer_exit=0`，`win7fixups.dll` 随包安装；
- bash `5.3.20(2)-release`、`SHELL_OK`、`ALL_HELPER_TOOLS_OK`（均 exit 0）；
- `kit-smoke` 全项 PASS，`kit_smoke_exit=0`；
- `TERM_OK`（winpty）exit 0，`NATIVE_OK 6/12`（CI 构建的 6 个 win32-x64 原生 addon 全部在发布运行时加载成功）exit 0。

## GUI 默认启动与分离

- 仅 `--enable-logging`（无 userData 或 home 覆盖），Session 1 启动 45 秒后：7 个社区进程存活，`win7fixups.dll` 在 **7/7** 进程加载，`kexdll`/`verifier`/`kxcryp` 均为 **0**。
- 主窗口（Session 1 `EnumWindows`）：`hwnd=328108 pid=4116 vis=1 iconic=0 rect=-11,0-1931,1035 cls=[Chrome_WidgetWin_1] title=[Kimi Code]`（可见、最大化）。
- 主日志：`[win7-compat] degraded for Windows 6.1` 开关生效、`embedded server listening on http://127.0.0.1:50814`、`ui-ready at=+2680ms`，无崩溃标记。
- 官方目录：社区只写 `~/.kimi-code-community` 与 `%APPDATA%\KimiCodeCommunity`；官方主日志测试前后均为 `732,806` 字节（0 行追加、无社区 PID 泄漏）。官方 GUI 进程在测试前已于 20:19:18 正常 `quitting`（见当前结论说明），官方安装文件未动。

## 线上资产运行时社区主日志全文

```text
2026-12-22T13:03:51.559Z INFO  [m4116] [launch] version=1.7.2 channel=stable launch=50862ce17445 os=win32 6.1.7601 (kernel 6.1.7601) arch=x64 electron=45.1.0 chrome=156.0.8078.49 cpus=20 cpu_model="12th Gen Intel(R) Core(TM) i7-12700" mem=65346MB log=~\.kimi-code-community\logs\kimi-code-desktop.log
2026-12-22T13:03:51.560Z INFO  [m4116] [win7-compat] degraded for Windows 6.1: {"platform":"win32","windowsVersion":{"major":6,"minor":1,"build":7601},"needsCompatKit":true,"features":{"conpty":false,"perMonitorDpiV2":false,"directComposition":false,"dwmCloak":false,"gpuCompositing":false},"switches":["--disable-gpu-compositing","--disable-direct-composition"],"degradation":{"terminal.conpty":"legacy","gpu.webgl":"canvas-2d","window.animations":"none","window.dwmShadow":"none"}}
2026-12-22T13:03:51.573Z INFO  [m4116] [crash] reporter started (local only) dir=~\.kimi-code-community\logs\desktop-crashes\stable
2026-12-22T13:03:51.998Z INFO  [m4116] [startup] app-ready at=+477ms
2026-12-22T13:03:51.999Z INFO  [m4116] [env] locale=zh-CN system_locale=zh-CN theme=light vibrancy=on hw_accel=on displays=1(1280x720@1.5x)
2026-12-22T13:03:52.151Z INFO  [m4116] [startup] window-created at=+630ms
2026-12-22T13:03:52.175Z INFO  [m4116] [nav] start url=data:(inline page) at=+654ms
2026-12-22T13:03:52.182Z INFO  [m4116] [startup] shell-env-ready at=+662ms waited=0ms
2026-12-22T13:03:52.183Z INFO  [m4116] [gpu] {"devices":[{"active":false,"vendorId":4318,"deviceId":9479,"deviceString":"NVIDIA GeForce RTX 3050","driverVersion":"30.0.14.7411"}]}
2026-12-22T13:03:52.192Z INFO  [m4116] [startup] server-start at=+671ms
2026-12-22T13:03:52.196Z INFO  [m4116] [gpu] features=direct_rendering_display_compositor:disabled_off_ok,gpu_compositing:disabled_software,raw_draw:disabled_off_ok,skia_graphite:unavailable_off,trees_in_viz:disabled_off,webnn:disabled_off
2026-12-22T13:03:52.228Z INFO  [m4116] [nav] finish at=+707ms renderer_pid=6108
2026-12-22T13:03:52.230Z INFO  [m4116] [kimi-desktop diag] zoom factor=1 level=0 devicePixelRatio=1.5 url=data:(inline page)
2026-12-22T13:03:53.404Z INFO  [m4116] [kimi-desktop] embedded server listening on http://127.0.0.1:50814
2026-12-22T13:03:53.405Z INFO  [m4116] [startup] server-ready at=+1884ms took=1213ms
2026-12-22T13:03:53.405Z INFO  [m4116] [kimi-desktop] connected to http://127.0.0.1:50814
2026-12-22T13:03:53.408Z INFO  [m4116] [startup] load-url at=+1887ms url=app://renderer/index.html
2026-12-22T13:03:53.414Z INFO  [m4116] [nav] start url=app://renderer/index.html at=+1893ms
2026-12-22T13:03:53.423Z INFO  [m4116] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"
2026-12-22T13:03:53.588Z INFO  [m4116] [screenshot] native-window=393752 {"ok":true,"style":67108864,"transitionResult":0,"fullscreenResult":0,"monitor":{"x":0,"y":0,"width":1920,"height":1080}}
2026-12-22T13:03:53.665Z INFO  [m4116] [startup] boot-auth at=+2144ms
2026-12-22T13:03:53.704Z INFO  [m4116] [screenshot] overlay-painted display=1618285296 elapsed_ms=128 bounds={"x":0,"y":0,"width":1280,"height":720}
2026-12-22T13:03:53.723Z INFO  [r5640] [renderer] [boot] auth.check start  {"runId":1}
2026-12-22T13:03:53.758Z INFO  [m4116] [startup] ui-mounted at=+2238ms
2026-12-22T13:03:53.854Z INFO  [m4116] [nav] finish at=+2333ms renderer_pid=5640
2026-12-22T13:03:53.854Z INFO  [m4116] [startup] load-url-done at=+2334ms took=446ms
2026-12-22T13:03:53.858Z INFO  [r5640] [renderer] [boot] auth.check ok  {"runId":1,"durationMs":132}
2026-12-22T13:03:53.861Z INFO  [r5640] [renderer] [boot] server.health start  {"runId":1}
2026-12-22T13:03:53.861Z INFO  [r5640] [renderer] [boot] server.server-meta start  {"runId":1}
2026-12-22T13:03:53.861Z INFO  [r5640] [renderer] [boot] server.models start  {"runId":1}
2026-12-22T13:03:53.861Z INFO  [m4116] [startup] boot-server at=+2341ms
2026-12-22T13:03:53.864Z INFO  [m4116] [kimi-desktop diag] zoom factor=1 level=0 devicePixelRatio=1.5 url=app://renderer/index.html
2026-12-22T13:03:54.071Z INFO  [r5640] [renderer] [boot] server.models ok  {"runId":1,"durationMs":210}
2026-12-22T13:03:54.071Z INFO  [r5640] [renderer] [boot] server.health ok  {"runId":1,"durationMs":210}
2026-12-22T13:03:54.071Z INFO  [r5640] [renderer] [boot] server.server-meta ok  {"runId":1,"durationMs":210}
2026-12-22T13:03:54.072Z INFO  [r5640] [renderer] [boot] config.load start  {"runId":1}
2026-12-22T13:03:54.072Z INFO  [m4116] [startup] boot-config at=+2551ms
2026-12-22T13:03:54.174Z INFO  [r5640] [renderer] [boot] config.load ok  {"runId":1,"durationMs":103}
2026-12-22T13:03:54.174Z INFO  [r5640] [renderer] [boot] sessions.first-page start  {"runId":1}
2026-12-22T13:03:54.175Z INFO  [r5640] [renderer] [boot] sessions.workspaces.list start  {"runId":1}
2026-12-22T13:03:54.175Z INFO  [r5640] [renderer] [boot] sessions.workspaces.home start  {"runId":1}
2026-12-22T13:03:54.175Z INFO  [m4116] [startup] boot-sessions at=+2654ms
2026-12-22T13:03:54.184Z INFO  [r5640] [renderer] [boot] sessions.first-page ok  {"runId":1,"durationMs":10}
2026-12-22T13:03:54.184Z INFO  [r5640] [renderer] [boot] sessions.workspaces.home ok  {"runId":1,"durationMs":10}
2026-12-22T13:03:54.185Z INFO  [r5640] [renderer] [boot] sessions.workspaces.list ok  {"runId":1,"durationMs":11}
2026-12-22T13:03:54.185Z INFO  [r5640] [renderer] [boot] sessions.initial start  {"runId":1}
2026-12-22T13:03:54.189Z INFO  [r5640] [renderer] [boot] sessions.initial ok  {"runId":1,"durationMs":4}
2026-12-22T13:03:54.195Z INFO  [m4116] [startup] boot-session at=+2674ms
2026-12-22T13:03:54.201Z INFO  [m4116] [startup] ui-ready at=+2680ms
```
