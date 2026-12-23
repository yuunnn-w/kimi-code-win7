# Win7 覆盖升级与版本显示真机验证（2026-12-23）

测试机：`azusa-pc`（Windows 7 SP1 x64，`6.1.7601`，PowerShell `2.0` 系统自带）。测试包为本机 `build dist` 全门禁 `exit=0` 产出的 NSIS 安装包（sha256 `becc6afbd1a04fff6ff91e54850a67d002dc0d558256deacbb10ffb30b22f349`，332,275,553 字节；已确认上传 Win7 副本与本地构建 sha256 完全一致，包内 `app.asar` 内 `package.json` `version` 为 `1.8.0`）。

## 结论：全部功能断言通过（`allFunctionalAssertionsVerified: true`）

- **运行中真实覆盖升级**：升级前安装线上 `v0.1.0`（`DisplayVersion=1.7.2`，`app.asar` sha256 `543edd36…`），通过计划任务在 Session 1 启动真实 `KimiCodeCommunity.exe`（**7 个运行中进程**）。带着运行中进程直接执行新安装包 `/S`：退出码 **`0`**；旧 7 个 PID **全部退出（剩余 0）**；预置在程序目录的残留标记文件被清除；新 `app.asar` sha256 精确等于本地 `win-unpacked` 的 `c075c03a…`（程序目录确实换新，非跳过安装）。
- **版本号双层生效**：升级后注册表 `DisplayName` 为 `KimiCodeCommunity 1.8.0`、`DisplayVersion` 为精确上游 tag **`1.8.0-canary.20261222081704-f36086c`**，`KimiCodeCommunity.exe` 文件 `FileVersion=1.8.0`、`ProductVersion=1.8.0.0`。再次启动后日志 `[launch] version=1.8.0 ... log=~\.kimi-code-community\logs\kimi-code-desktop.log`（`app.getVersion()` = `1.8.0`），到达 `ui-ready at=+1505ms`、截图 overlay 正常绘制，Bash 工具仍优先选 `C:\Program Files\Git\bin\bash.exe`；`%APPDATA%` 下只有 `KimiCodeCommunity` 活动目录，无 `Kimi Code Canary` 目录。
- **用户数据保留**：`~/.kimi-code-community/config.toml` sha256 升级前后完全一致（`ced91eaf…`），`~/.kimi-code-community` 与 `%APPDATA%\KimiCodeCommunity` 预置标记文件全部保留；升级后只有一个 `HKLM` 卸载项（`/allusers`），无 `HKCU` 残留卸载项。
- **进程关闭精确不误伤（宏探针实测）**：用编译后的 `customCheckAppRunning` 宏测试器对运行中的 `KimiCodeCommunity.exe`（PING 改名）执行，目标进程被关闭、退出码 `0`、Section 正常走完；**同机同时运行的同名诱饵 `Kimi Code.exe`（PING 改名）进程原样存活**。无目标进程时同样正常继续且退出码 `0`。
- **捆绑选择持久化与优先级**：真实安装器 `/S /KIMI_NO_PS72 /KIMI_NO_GIT` 后注册表 `KimiPs72Selected=0`、`KimiGitSelected=0` 且 `DisplayVersion` 仍精确写入；`/S /KIMI_WITH_PS72 /KIMI_WITH_GIT` 后恢复为 `1`/`1`。`customInit` 独立宏测试器 6 组用例（全新默认、记忆跳过、记忆部分跳过、`WITH` 覆盖记忆 0、`NO` 优先于 `WITH`、混合）全部通过。
- **主安装器 `KimiInstallGit` 原地升级自定义目录（路径含空格）**：在 `D:\Code\kimi-code-win7\custom git dir\Git` 放置打印 `git version 2.50.1.1` 的假 `cmd\git.exe` 并将 `HKLM\Software\GitForWindowsWin7` `InstallLocation` 指向该目录，跑主安装包 `/S /KIMI_NO_PS72`：主安装器识别低版本并传 `/D=` 调用内嵌 Git 安装包，原地升级成真 `git version 2.56.1.windows.2`，同时 `C:\Program Files\Git\cmd\git.exe` sha256 **完全未变**。随后用自定义目录自带卸载器卸载（目录清干净），并用独立 Git 包恢复系统 Git（`git` 与 Git Bash 正常、PATH 中 `C:\Program Files\Git\cmd` 恰好 1 次、无自定义测试目录残留）。
- **独立 Git 安装包隔离干净升级/卸载**：在自定义目录安装 → 不盖 `/D` 升级（走双视图 `InstallLocation` 复用自定义目录）→ 盖 `/D` 升级 → 运行进程占用下卸载 → 恢复系统 Git 全链路 `ALL_PASS=true`：旧残留文件清除、仅 `$INSTDIR` 内的 `sleep.exe` 被杀、外部系统 `powershell.exe` 进程存活、卸载干净不碰系统 Git。
- **官方版与系统完整性**：官方 `C:\Program Files\Kimi Code\Kimi Code.exe` sha256 前后均为 `b7e16881…`；`C:\Users\azusa\.kimi-code` 文件数前后均为 `1030` 未变；PowerShell 7 仍为 `7.2.24`、系统 `powershell.exe` 仍为 `2.0`。

原始结构化记录与宏探针矩阵见同目录 `win7-upgrade-verification-2026-12-23.json`。
