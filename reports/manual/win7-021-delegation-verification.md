# 0.2.1 Git 决策委托与相等跳过规则验证（2026-12-23）

## 规则实现

- PowerShell 7.2 与 Win7 适配 Git 继续内嵌于同一个主安装包、默认勾选（升级沿用上次勾选）。
- Git 的安装、低版本升级、相等默认跳过、高版本保留不降级、可选 `/KIMI_REINSTALL` 重装**全部由 Git 安装器自身**（`modules/git-for-windows-win7/nsis/installer.nsi`）决定；主安装器 `KimiInstallGit` 只负责释放并运行内嵌 Git 安装包（选中时），删除主包侧重复的 `git --version` 比较与 `/D=` 计算。单独运行独立 Git 安装包与主包捆绑走同一套代码。
- 默认维持**相等跳过**（PS `KimiLastPs72Action=skipped-same`，Git `LastInstallAction=skipped-same`）；显式 `/KIMI_REINSTALL_PS72` / `/KIMI_REINSTALL_GIT` / `/KIMI_REINSTALL_BUNDLES` 触发同版本重装/修复（PS 用 MSI `REINSTALL=ALL REINSTALLMODE=vamus`）；高版本始终不降级。
- 相等跳过只在「目标 `$INSTDIR` 注册信息完整且 `Uninstall.exe` 存在」时执行；文件在但注册信息缺失/错位时自动 `reinstalled` 修复注册与文件，杜绝无卸载项孤儿安装。

## Win7 SP1 x64（`6.1.7601`）实测结果（全部通过）

### 1. 主安装包实测（同源本地包，完整打包与 Win7 门禁 `exit=0`）

- **T1 运行中默认覆盖升级**：带 7 个运行中社区进程跑 `/S` → 退出码 `0`、旧 PID 剩余 `0`、程序目录残留文件清除、`app.asar` 替换；PS `KimiLastPs72Action=skipped-same`、Git `LastInstallAction=skipped-same`、内嵌 Git 安装器退出码 `KimiLastGitInstallerExit=0`（证明主包确实调起了 Git 安装器且由 Git 自己决定相等跳过）；`pwsh.exe` 与 `git.exe` mtime 均不变（未重装），`config.toml` 与标记文件保留。升级后应用正常启动到 `ui-ready`。
- **T2 `/KIMI_REINSTALL_BUNDLES`**：退出码 `0`，PS `reinstalled`（MSI 退出码 `3010`）且仍为 `7.2.24`，Git `reinstalled` 且 `git version 2.56.1.windows.2`、Git Bash 正常，两个组件选择注册值保持 `1/1`。
- **T3 单独 `/KIMI_REINSTALL_PS72`**：退出码 `0`，PS `reinstalled`（MSI 退出码 `0`），而 Git 为 `skipped-same`——证明两条重装参数相互独立、互不干扰。
- 官方 `Kimi Code.exe` sha256、系统 `System32` UCRT sha256、`config.toml` 均不变；系统 `powershell.exe` 仍为 `2.0`，PATH 中 `Git\cmd` 恰好一次。

### 2. 独立 Git 安装包自身逻辑矩阵（7 组真实安装/升级/跳过/卸载测试，全 `ALL_PASS=true`）

- 带空格自定义目录全新装 `installed`；相等默认 `skipped-same`（预置标记保留、`git.exe` 与卸载器 mtime 不变、目录内运行中的 `sleep.exe` 进程原样存活、复用注册表自定义路径）。
- 相等加 `/KIMI_REINSTALL` → `reinstalled`（标记文件被清、文件全新）；低版本假 `2.50.1.1` → `upgraded` 到真实 `2.56.1.windows.2`。
- 删掉卸载注册表项后同版本再装 → `reinstalled` 自动修复注册（`InstallLocation` 与卸载项恢复）。
- 假高版本 `9.9.9.9` → 无论普通或带 `/KIMI_REINSTALL` 都是 `kept-newer` 且 sha256 不变（不降级）；最后自定义卸载清干净、系统 Git 自动修复恢复且 PATH 恰好一次。
- 全部结构化证据见 `reports/manual/win7-021-delegation-verification.json`。
