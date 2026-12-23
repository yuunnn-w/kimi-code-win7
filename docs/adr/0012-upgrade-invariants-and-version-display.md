# ADR-0012：覆盖升级不变量与版本号双层呈现

日期：2026-12-23
状态：已接受（Win7 SP1 `6.1.7601` 真机与微型 makensis 探针验证）

## 背景

用户会反复运行新安装包升级已装的社区版。分析 electron-builder 26.15.3 的 NSIS 模板并在 Win7 真机实测后，发现了四个必须自己收口的问题：

1. **运行中升级假成功**：electron-builder 的 `CHECK_APP_RUNNING` 用 `Get-CimInstance` 判断 PowerShell 可用性；Win7 自带 PowerShell 2.0 没有该 cmdlet，落入 `tasklist`/`taskkill` 分支，而 `INSTALL_MODE_PER_ALL_USERS` 分支的 `taskkill` 漏拼 `$0`（`/F`）。实测 Win7 不带 `/F` 的 `taskkill` 杀不掉 `KimiCodeCommunity.exe`，循环失败后 `Quit` 以退出码 `0` 退出，安装器根本没进 `uninstallOldVersion`。
2. **`nsExec` 管道下 Windows PowerShell 2.0 无法启动**：微型 makensis 探针实测，`nsExec::Exec`/`ExecToStack` 调 `powershell.exe`（2.0）时，连 `Write-Output` 或 `Get-Location` 都报「对路径的访问被拒绝」并返回 `exit 1`（环境变量与 `$OUTDIR` 均正常，PowerShell 7 `pwsh.exe` 无此问题）。改用 `ExecWait` 调同一 PowerShell 2.0 则 `exit=0` 正常执行。
3. **32 位 NSIS `InstallDirRegKey` 视图陷阱**：NSIS 在 `.onInit` 的 `SetRegView 64` 之前以默认 32 位注册表视图读 `InstallDirRegKey`；且 `$CMDLINE`/`GetParameters` 中的 `/D=` 已被 NSIS 内核剥离并应用进 `$INSTDIR`。只写 64 位 `InstallLocation` 会导致无 `/D` 升级回退到默认 `C:\Program Files\Git`，自定义目录装两套、卸载器 `$INSTDIR` 错位。
4. **应用内版本号是静态旧值**：上游 `apps/desktop/package.json` 在 canary tag 的 git 树里是 `1.7.2`（上游 CI 才用 `canary-version.mjs --stamp` 盖版本），导致我们所有构建的 `DisplayVersion`、`app.getVersion()`、exe 文件版本一直显示 `1.7.2`。但若直接把含 `-canary.` 的版本写进 `package.json`，又会触发上游 `isCanaryVersion()` 的副作用（改名 `Kimi Code Canary`、`windowsAppId()` 多 `.canary` 后缀与快捷方式 AUMID 不一致、关闭截图快捷键、开启从未经 Win7 适配的上游下载 PR Preview 二进制）。

## 决策

### 1. 覆盖升级不变量

- **不手卸载也能升级**：沿用 electron-builder 的「先复制并执行旧卸载器（`/S /KEEP_APP_DATA ... --updated`）→ 清 `$INSTDIR` → 释放新文件」流程。早期 per-user（`HKCU`）旧版由 `installSection.nsh` 的 `uninstallOldVersion HKEY_CURRENT_USER` 自动卸载迁移到按机器安装。
- **数据边界**：`~/.kimi-code-community` 与 `%APPDATA%\KimiCodeCommunity` 在升级与正常卸载中都不删除；程序目录整体换新（测试预置垃圾文件验证 100% 清除）。合盖电源恢复在 `--updated` 下跳过。
- **运行中升级**：`powershell72.nsh` 在 `!ifndef BUILD_UNINSTALLER` 之外定义 `customCheckAppRunning`（安装器 Section 与卸载器 `un.checkAppRunning` 共用），只用原生 `tasklist`/`findstr`/`taskkill`（不带 `/F` 先尝试，再 `/F` 强制）处理精确映像名 `${APP_EXECUTABLE_FILENAME}`，绝不按路径或模糊名碰官方 `Kimi Code.exe`；关不掉或用户取消时 `SetErrorLevel 2` 再 `Quit`（退出码 `2`），绝不裸 `Quit`。
- **无应用内自动更新**：保持 `channels.autoUpdate: false` 与 `publish: null`（上游更新源指向官方商业版，自动更新会把社区版替换掉），用户从本仓库 GitHub Releases 获取新安装包覆盖升级。

### 2. 版本号双层呈现

- `electron-builder.config.cjs` 从 `upstream.json` `tracking.pin` 解析：
  - `extraMetadata.version = pin 基础 semver`（如 `1.8.0`）→ `app.getVersion()`、`identity().version`、安装器 `ProductVersion`、包内 `package.json` 版本均为该干净版本，不触发 `isCanaryVersion`。
  - `process.env.KIMI_UPSTREAM_DISPLAY_VERSION = 精确 tag 版本`（如 `1.8.0-canary.20261222081704-f36086c`），由 NSIS `customInstall`（在 `registryAddInstallInfo` 之后执行）覆写 `DisplayVersion`。宏体在 `installKimiPowerShell72` 内，因此即使两个捆绑复选框都没勾也会写入。

### 3. 捆绑组件升级与选择记忆

- `customInit` 默认 `"1"`，再从 `HKLM "${INSTALL_REGISTRY_KEY}"` 读上次 `KimiPs72Selected`/`KimiGitSelected` 覆盖默认值，再依次应用 `/KIMI_WITH_*` 和 `/KIMI_NO_*`（`NO` 最后判断优先级最高）。选择持久化在 `customInit` 读取后由 `installKimiPowerShell72` 写回（中间旧卸载器删 `${INSTALL_REGISTRY_KEY}` 不影响内存变量）。
- Git 升级（`KimiInstallGit`）从 `HKLM\Software\GitForWindowsWin7` `InstallLocation` 解析已装目录（不存在 `cmd\git.exe` 时回退默认 `$PROGRAMFILES64\Git`），版本比较通过则调用内嵌 Git 安装包 `/S /D=$R5` 原地升级。
- 独立 Git 安装包（`modules/git-for-windows-win7/nsis/installer.nsi`）：
  - 恢复原生 `InstallDirRegKey`，安装时把 `InstallLocation`/`Version` 写到 `SetRegView 64` 和 `SetRegView 32` 两个视图，卸载时两个视图都删键；`un.onInit` 再以 64 位视图 `InstallLocation` 兜底 `$INSTDIR`。
  - 用 `ExecWait` 调 Windows PowerShell 2.0（`-WindowStyle Hidden` + `Get-WmiObject` 按 `$INSTDIR` 规范化前缀匹配 `ExecutablePath`）结束本目录内进程，卸载 Section 同样处理。
  - 仅对确认为先前 Git 安装的目录（注册表 `InstallLocation` 相等或存在 `cmd\git.exe`）做清目录 `RMDir /r`，且加护栏（长度 > 3 且非 `Program Files`、`Windows`、`$PROFILE`），然后 `File /r` 全新释放。

## 后果与边界

- Win7 上运行中的社区版可以被自动关闭并覆盖升级；若进程被保护到连管理员 `taskkill /F` 都杀不掉，安装器返回退出码 `2` 并保留原安装，不再假报成功。
- Git 升级会重启（关闭）正在该 Git 目录下运行的进程；只匹配该目录前缀，其它目录的 Git/Bash 与系统进程不受影响（已在 Win7 隔离自定义目录验证无关 PowerShell 进程存活）。
- PowerShell MSI 升级仍由官方 MSI 自身负责；系统无 UCRT 时的本地旁加载机制保持不变。

> 修订（2026-12-23，`v0.2.1`）：第 3 节中 Git 版本比较、`KimiInstallGit` 传 `/D=$R5` 的做法已按用户要求修订——Git 的版本升级/相等跳过/重装决策移入 Git 安装器自身（见 `0013-git-version-decision-in-git-installer.md`），默认规则保持「相等跳过」，并新增可选 `/KIMI_REINSTALL*` 重装开关。安装/卸载双视图注册表、运行中进程关闭、`customCheckAppRunning` 与版本显示设计保持不变。
