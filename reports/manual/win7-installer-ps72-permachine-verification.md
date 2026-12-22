# Windows 7 安装形态与 PowerShell 7.2.24 选项验证报告（2026-12-23）

- 安装包：`kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261222081704.f36086c-win-x64.exe`
  - size：`253,368,228` 字节（约 241.6 MiB；相比不含 PowerShell 的版本增加约 104 MB，来自内嵌的官方 PowerShell 7.2.24 MSI）。
  - sha256：`8c3d07d68b15ed220c0c9a8dd17bc49ac994aea033002967e82145b2f5ba8102`（由干净 `build dist` 一次完整 exit=0 产出，16 个补丁）。
- 内嵌 PowerShell 安装包：官方原版 `PowerShell-7.2.24-win-x64.msi`（7.2 LTS 最后一个维护版本，版本 `7.2.24`），size `105,902,080`，sha256 `9433f116d15d366d5900db68d76410683a3fce1492aeeb003f2ab9e6af89a7f9`（与官方 release `hashes.sha256` 核对一致）。
- 测试机器与方式：`azusa@192.168.0.107`（Windows 7 SP1 x64 `6.1.7601`，自带 PowerShell 2.0 / WMF 2.0）。测试前把环境重置为「无 PowerShell 7、无旧社区版安装」，验证安装包自身从零完成默认安装；全程无 VxKex、安装后零手工替换文件（已装 `KimiCodeCommunity.exe` 实测 sha256 `612aa701ae41636f7bb792f5bd6e2bbe3e852af92f7302f5cf386996c77bb039` 与构建目录 `win-unpacked` 完全一致）。

## 1. 默认安装选项与管理员权限安装路径（已通过）

- `electron-builder.config.cjs` `nsis.perMachine=true`（补丁 `20-build/0009`）→ 安装器 manifest 为 `RequestExecutionLevel admin`（双击时由 Windows UAC 申请管理员权限），默认安装目录为 `Program Files` 下的社区目录，与官方 `C:\Program Files\Kimi Code` 不同路径。
- `probe.cmd install`（不带任何跳过开关的默认 `/S` 安装）结果：
  - `installer_exit=0`；
  - `OK exe: C:\Program Files\KimiCodeCommunity\KimiCodeCommunity.exe`，`OK win7fixups.dll next to exe`；
  - **`PW72_VERSION=7.2.24`**、`ps72_probe_exit=0`（默认勾选的选项自动安装了 PowerShell 7.2.24 且能正常运行）；
  - **`SYSTEM_POWERSHELL_VERSION=2.0`**（系统自带 PowerShell 2.0 完全未被替换或修改）。
- 安装器在「程序和功能」里带安装范围参数 `/allusers`（注册表 `UninstallString` / `QuietUninstallString` 实测为 `... /allusers` 和 `... /allusers /S`）；HKLM 卸载键 `DisplayName = KimiCodeCommunity 1.7.2`。
- 选项 UI：向导在安装目录页之后显示 `customPageAfterChangeDir` 自定义页面，复选框 **默认勾选**（静默 `/S` 同样默认安装）；用户取消勾选则不装 PowerShell。测试参数 `/KIMI_NO_PS72` 仅供构建机 `package install-check` 隔离使用，不在 GUI 出现。

## 2. PowerShell 7.2.24 MSI 在裸 Win7 的安装方式与真机边界

- 原版 MSI 在裸 Win7（WMF 2.0）直接安装会触发 `LaunchCondition`（`Installed OR PWRSHPLUGIN_VERSION`）报 1603。该条件与 `EnablePSRemoting` 默认关闭的设计只服务于 WinRM 远程处理插件。安装器给原版 MSI 传：
  `msiexec /i <内嵌MSI> /qn /norestart USE_MU=0 ENABLE_MU=0 PWRSHPLUGIN_VERSION=4.0.0.0`
  不修改 MSI 文件字节，不启用 WinRM remoting，不装 WMF 4/5.1，不重启系统。
- 若目标机已存在 `$PROGRAMFILES64\PowerShell\7\pwsh.exe`（任何 7.x 版本），安装器**跳过 MSI 安装、不重复安装也不降级覆盖**（重装实测已验证此分支）。
- **如实记录的真机边界**：在这台只有 WMF 2.0 的 Win7 上，`pwsh.exe`（7.2.24）虽然能正常启动和运行现代语法/`ConvertTo-Json` 等，但 `Get-CimInstance` 仍报 `Microsoft.Management.Infrastructure.CimException`（`FAILED`），而 `Get-WmiObject` 在 PowerShell 7 中已被移除。因此：
  - 交互式 GUI 终端：上游 `resolveDefaultShell(win32)` 首选 `C:\Program Files\PowerShell\7\pwsh.exe`，安装后默认使用 PowerShell 7.2.24；
  - 主进程后台终端进程状态查询（`10-win7/0002`）：继续用系统 `powershell.exe` 的 `Get-WmiObject` 回退路径（已在同一台机器实测返回 91 个进程完整合法 JSON），不依赖 `pwsh` 里不可用的 CIM cmdlet。

## 3. 卸载边界与卸载锁 PS 2.0 修复（10-win7/0003）

- **卸载社区版不卸载 PowerShell 7**（用户明确要求）：我们的卸载逻辑完全没有触碰 PowerShell。PowerShell 7 由官方 MSI 安装，在 Windows「程序和功能」里拥有自己的独立卸载条目和卸载器。
- **实测卸载结果**（管理员权限执行卸载器 `/S`）：
  - `community_exe_removed_loop=1`（约 2 秒内删除社区主程序）；
  - `COMM_AFTER_UNINSTALL=ABSENT`（社区应用卸载干净）；
  - `PW72_AFTER_UNINSTALL=PRESENT`、`PW72_AFTER_UNINSTALL_VER=7.2.24`（PowerShell 7.2.24 完好保留）；
  - `SYSTEM_PS_VER=2.0`。
- **顺带定位并修复的上游卸载慢/卡 3 分钟缺陷**：上游卸载器在 `customUnInstall` 里 `ExecWait` 运行 `KimiCodeCommunity.exe --restore-lid-sleep-on-uninstall` 恢复电源设置，而 `windows-lid-state.ts` 的电源锁脚本用了 PowerShell 5.0 才有的 `[Threading.Mutex]::new(...)` 和 .NET 4 才公开的 `Mutex.Dispose()`。在 Win7 PowerShell 2.0 下这两句报错，导致每次卸载都卡在等锁直到 **185 秒**超时才报错退出（我们在修复前实测每次卸载等待超过 185 秒）。补丁 `10-win7/0003` 改为 PS 1.0/.NET 2.0 通用的 `New-Object System.Threading.Mutex` 和 `.Close()`（在真机 PowerShell 2.0 上验证秒回 `ready`、exit 0），并将电源状态文件目录由写死的 `%LOCALAPPDATA%\Kimi Code` 改为跟随 `app.getName()`（上游官方 `app.getName()` 就是 `Kimi Code` 行为不变，社区自动隔离到 `KimiCodeCommunity`，锁名 hash 也随之与官方分开）。

## 4. 重装、shell/kit/terminal 与 GUI 启动（最终包实测）

- A 组 hostprobe 报告：`reports/manual/win7-hostprobe-2026-12-22T16-14-20Z.md`（报告头安装包 sha256 为 `8c3d07d68b15ed220c0c9a8dd17bc49ac994aea033002967e82145b2f5ba8102`）：
  - 静默安装 `installer_exit=0`，`probe.cmd shell`（bash `5.3.20(2)`、`SHELL_OK`、`ALL_HELPER_TOOLS_OK`）、`kit-smoke`（`kit_smoke_exit=0`）、`terminal`（`TERM_OK`、`NATIVE_OK 3/8`）全部通过，`PRECONDITIONS_OK`（无 VxKex）。
- 卸载后再次默认 `/S` 重装：检测到已装 PowerShell 7 走跳过分支，`reinstall_exit=0`，重装后主 exe sha256 实测仍为 `612aa701ae41636f7bb792f5bd6e2bbe3e852af92f7302f5cf386996c77bb039`（零手工替换）。
- GUI 默认启动（仅 `--enable-logging` 在 Session 1 启动 45 秒后采样）：7 个 `KimiCodeCommunity.exe` 进程在 Session 1 全部存活（主 PID 644）；主窗口 `hwnd=328118 pid=644 vis=1 iconic=0 rect=-11,0-1931,1035 cls=[Chrome_WidgetWin_1] title=[Kimi Code]` 可见最大化；日志经 `window-created`、内嵌 server `listening`/`connected` 到达 **`ui-ready at=+3255ms`**；官方主日志 `732,806` 字节前后不变（官方 GUI 此前已正常 `quitting`，官方安装目录未动）。
- 在 `Program Files` 安装树上也测过 `os.hostname()`（`azusa-PC`，exit 0）与 bash 文件往返（`FILE_ROUNDTRIP_OK`，exit 0）。

## 5. 构建机门禁（同一次 `build dist`）

- `package-check` 668/668（`win-unpacked` 与 `install-check` 装出的树各 668）；`install-check` 静默安装时带 `/KIMI_NO_PS72` 不往构建机系统目录写 PowerShell（实测构建机未生成 `C:\Program Files\PowerShell\7`）；
- `win7 imports` 0 未覆盖/0 UCRT；`win7 depends` 254 二进制 0 failing；两条 `win7 graph` 0 unresolved；`win7 runcheck` 5/5；`check-bundle` 5/5。
- 本地 `make check` 7/7、`make stub-check` 5 rules、`node --test` 30/30。

## 6. 升级注意事项（给用户如实写明）

- 此前若装过**按用户（per-user）**安装的旧版社区版（路径 `%LOCALAPPDATA%\Programs\KimiCodeCommunity`），它的卸载注册项在 HKCU，而新版默认按机器（per-machine）写 HKLM。为避免两个安装目录并存，**升级到本形态前建议先卸载旧的按用户版本**，再运行新安装包。

## 7. 社区主日志全文（最终包 GUI）

```text
2026-12-22T16:19:24.491Z INFO  [m644] [launch] version=1.7.2 channel=stable launch=4bbef5b3c004 os=win32 6.1.7601 (kernel 6.1.7601) arch=x64 electron=45.1.0 chrome=156.0.8078.49 cpus=20 cpu_model="12th Gen Intel(R) Core(TM) i7-12700" mem=65346MB log=~\.kimi-code-community\logs\kimi-code-desktop.log
2026-12-22T16:19:24.491Z INFO  [m644] [win7-compat] degraded for Windows 6.1: {"platform":"win32","windowsVersion":{"major":6,"minor":1,"build":7601},"needsCompatKit":true,"features":{"conpty":false,"perMonitorDpiV2":false,"directComposition":false,"dwmCloak":false,"gpuCompositing":false},"switches":["--disable-gpu-compositing","--disable-direct-composition"],"degradation":{"terminal.conpty":"legacy","gpu.webgl":"canvas-2d","window.animations":"none","window.dwmShadow":"none"}}
2026-12-22T16:19:24.508Z INFO  [m644] [crash] reporter started (local only) dir=~\.kimi-code-community\logs\desktop-crashes\stable
2026-12-22T16:19:25.064Z INFO  [m644] [startup] app-ready at=+610ms
2026-12-22T16:19:25.065Z INFO  [m644] [env] locale=zh-CN system_locale=zh-CN theme=light vibrancy=on hw_accel=on displays=1(1280x720@1.5x)
2026-12-22T16:19:25.313Z INFO  [m644] [startup] window-created at=+859ms
2026-12-22T16:19:25.333Z INFO  [m644] [nav] start url=data:(inline page) at=+879ms
2026-12-22T16:19:25.350Z INFO  [m644] [startup] shell-env-ready at=+896ms waited=0ms
2026-12-22T16:19:25.351Z INFO  [m644] [gpu] {"devices":[{"active":false,"vendorId":4318,"deviceId":9479,"deviceString":"NVIDIA GeForce RTX 3050","driverVersion":"30.0.14.7411"}]}
2026-12-22T16:19:25.468Z INFO  [m644] [startup] server-start at=+1014ms
2026-12-22T16:19:25.534Z INFO  [m644] [gpu] features=direct_rendering_display_compositor:disabled_off_ok,gpu_compositing:disabled_software,raw_draw:disabled_off_ok,skia_graphite:unavailable_off,trees_in_viz:disabled_off,webnn:disabled_off
2026-12-22T16:19:25.564Z INFO  [m644] [nav] finish at=+1110ms renderer_pid=5480
2026-12-22T16:19:25.577Z INFO  [m644] [kimi-desktop diag] zoom factor=1 level=0 devicePixelRatio=1.5 url=data:(inline page)
2026-12-22T16:19:26.669Z INFO  [m644] [screenshot] native-window=3539688 {"ok":true,"style":67108864,"transitionResult":0,"fullscreenResult":0,"monitor":{"x":0,"y":0,"width":1920,"height":1080}}
2026-12-22T16:19:26.759Z INFO  [m644] [screenshot] overlay-painted display=1618285296 elapsed_ms=135 bounds={"x":0,"y":0,"width":1280,"height":720}
2026-12-22T16:19:26.897Z INFO  [m644] [kimi-desktop] embedded server listening on http://127.0.0.1:50874
2026-12-22T16:19:26.897Z INFO  [m644] [startup] server-ready at=+2443ms took=1429ms
2026-12-22T16:19:26.897Z INFO  [m644] [kimi-desktop] connected to http://127.0.0.1:50874
2026-12-22T16:19:26.899Z INFO  [m644] [startup] load-url at=+2445ms url=app://renderer/index.html
2026-12-22T16:19:26.903Z INFO  [m644] [nav] start url=app://renderer/index.html at=+2449ms
2026-12-22T16:19:26.911Z INFO  [m644] [kimi-desktop] Windows Bash selected bundled=false source=system path="C:\Program Files\Git\bin\bash.exe"
2026-12-22T16:19:27.177Z INFO  [m644] [startup] boot-auth at=+2723ms
2026-12-22T16:19:27.255Z INFO  [r2896] [renderer] [boot] auth.check start  {"runId":1}
2026-12-22T16:19:27.290Z INFO  [m644] [startup] ui-mounted at=+2837ms
2026-12-22T16:19:27.383Z INFO  [m644] [nav] finish at=+2929ms renderer_pid=2896
2026-12-22T16:19:27.384Z INFO  [m644] [startup] load-url-done at=+2930ms took=485ms
2026-12-22T16:19:27.388Z INFO  [r2896] [renderer] [boot] auth.check ok  {"runId":1,"durationMs":131}
2026-12-22T16:19:27.391Z INFO  [r2896] [renderer] [boot] server.health start  {"runId":1}
2026-12-22T16:19:27.392Z INFO  [r2896] [renderer] [boot] server.server-meta start  {"runId":1}
2026-12-22T16:19:27.392Z INFO  [r2896] [renderer] [boot] server.models start  {"runId":1}
2026-12-22T16:19:27.392Z INFO  [m644] [startup] boot-server at=+2938ms
2026-12-22T16:19:27.393Z INFO  [m644] [kimi-desktop diag] zoom factor=1 level=0 devicePixelRatio=1.5 url=app://renderer/index.html
2026-12-22T16:19:27.488Z INFO  [r2896] [renderer] [boot] server.health ok  {"runId":1,"durationMs":97}
2026-12-22T16:19:27.489Z INFO  [r2896] [renderer] [boot] server.models ok  {"runId":1,"durationMs":97}
2026-12-22T16:19:27.684Z INFO  [r2896] [renderer] [boot] server.server-meta ok  {"runId":1,"durationMs":293}
2026-12-22T16:19:27.685Z INFO  [r2896] [renderer] [boot] config.load start  {"runId":1}
2026-12-22T16:19:27.685Z INFO  [m644] [startup] boot-config at=+3231ms
2026-12-22T16:19:27.688Z INFO  [r2896] [renderer] [boot] config.load ok  {"runId":1,"durationMs":4}
2026-12-22T16:19:27.689Z INFO  [r2896] [renderer] [boot] sessions.first-page start  {"runId":1}
2026-12-22T16:19:27.689Z INFO  [r2896] [renderer] [boot] sessions.workspaces.list start  {"runId":1}
2026-12-22T16:19:27.689Z INFO  [r2896] [renderer] [boot] sessions.workspaces.home start  {"runId":1}
2026-12-22T16:19:27.689Z INFO  [m644] [startup] boot-sessions at=+3235ms
2026-12-22T16:19:27.694Z INFO  [r2896] [renderer] [boot] sessions.workspaces.home ok  {"runId":1,"durationMs":4}
2026-12-22T16:19:27.694Z INFO  [r2896] [renderer] [boot] sessions.workspaces.list ok  {"runId":1,"durationMs":5}
2026-12-22T16:19:27.695Z INFO  [r2896] [renderer] [boot] sessions.initial start  {"runId":1}
2026-12-22T16:19:27.695Z INFO  [r2896] [renderer] [boot] sessions.first-page ok  {"runId":1,"durationMs":6}
2026-12-22T16:19:27.698Z INFO  [r2896] [renderer] [boot] sessions.initial ok  {"runId":1,"durationMs":3}
2026-12-22T16:19:27.704Z INFO  [m644] [startup] boot-session at=+3250ms
2026-12-22T16:19:27.709Z INFO  [m644] [startup] ui-ready at=+3255ms
2026-12-22T16:20:25.117Z INFO  [m644] [health] uptime=1m main_rss=247MB main_heap=109MB ui_renderer=183MB ui_js_heap=20MB/4192MB renderers=3 renderers_total=349MB gpu=58MB free_mem=59722MB
```
