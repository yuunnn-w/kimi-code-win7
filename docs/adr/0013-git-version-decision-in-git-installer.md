# ADR-0013：Git 版本处理收归 Git 安装器自身并保持相等跳过

日期：2026-12-23
状态：已接受（替代 ADR-0012 第 3 节中主包 `KimiInstallGit` 自行比较版本与传 `/D=` 的部分）

## 背景

在 `0.2.0` 中，Git 的版本升级/跳过逻辑放在主安装器的 `powershell72.nsh` `KimiInstallGit` 里：主包先自己跑 `git --version` 比较，再决定要不要调内嵌 Git 安装包以及传什么 `/D=`。这带来两个不一致：

1. 单独运行 Git 安装包时（内嵌于主包或本地单独编译产出；自 2026-12-23 起 Release 只挂主安装包），走的是 `installer.nsi` 里「直接覆盖」逻辑；通过主包捆绑安装时走的是 `powershell72.nsh` 的另一套版本比较逻辑，两处行为会分叉。
2. 主安装器把「相等跳过」的责任放在了外层包装里，而不是组件安装包自己负责。

用户明确要求：Git 安装包继续内嵌进最终安装包、和 PowerShell 一样默认捆绑安装；版本升级或重装的处理**用 Git 安装包自己的逻辑**；并补充「如果已经是相等跳过就维持这个逻辑」。

## 决策

1. **完整安装包与默认捆绑不变**：PowerShell 7.2.24 MSI 与 Win7 适配 Git 安装包继续内嵌在同一个主安装包内、首次默认勾选（升级沿用上次选择，可取消或用 `/KIMI_NO_*` / `/KIMI_WITH_*` 控制）。
2. **Git 安装器是唯一决策者**：`modules/git-for-windows-win7/nsis/installer.nsi` 内部完成已装目录解析、`git.exe --version` 探测与版本比较（纯 NSIS `KimiCleanVersionStr`/`KimiCompareVersions`），决定：
   - `installed`：无已装 Git → 全新安装；
   - `replaced-inno`：存在旧官方 Inno `Git_is1` → 卸载 Inno 再装本 Win7 版；
   - `upgraded`：已装低于内嵌 `${APP_VERSION}` → 原地干净升级；
   - `skipped-same`：**已装等于内嵌版本默认跳过（维持相等跳过）**，跳过安装段与 PATH 段，不写文件、不动进程、不改卸载项；
   - `kept-newer`：已装高于内嵌版本 → 保留高版本不降级，同样跳过安装段；
   - `reinstalled`：传 `/KIMI_REINSTALL` 且已装不高于内嵌版本（含相等），或已装 `git.exe` 探测失败损坏 → 执行干净重装。
   决策结果写入 `HKLM\Software\GitForWindowsWin7` 的 `LastInstallAction`。
3. **主安装器只做委托**：`powershell72.nsh` 的 `KimiInstallGit` 只检查 `$KimiGitSelected` 是否选中（默认选中），释放内嵌 Git 安装包并 `ExecWait` 执行 `/S`（可选附加 `/KIMI_REINSTALL`），删除临时副本；删除主包里重复的 `git --version` 探测、`KimiCompareVersions` 调用和 `InstallLocation`/`/D=` 计算。目录解析完全由 Git 安装器已有的 `InstallDirRegKey`（32/64 位视图镜像）和原生 `/D=` 处理。
4. **PowerShell 保持相等默认跳过，并提供显式重装开关**：`KimiInstallPs72` 默认仍是「未装安装、低升级、相等跳过（`skipped-same`）、高保留（`kept-newer`）」，动作写 `${INSTALL_REGISTRY_KEY}` 的 `KimiLastPs72Action` 与 `KimiLastPs72MsiExit`。新增可选 `/KIMI_REINSTALL_PS72`、`/KIMI_REINSTALL_GIT`、`/KIMI_REINSTALL_BUNDLES`（这些开关同时把对应组件设为选中，`/KIMI_NO_*` 仍最高优先级）；重装模式下 PowerShell 走 MSI `/i ... REINSTALL=ALL REINSTALLMODE=vamus`，Git 走内部 `/KIMI_REINSTALL`。高版本已装时即使传重装参数也不降级覆盖（保护用户更高版本）。
5. **发布版本**：项目版本升至 `0.2.1`，走独立 `v0.2.1` Release 发布，不覆盖已归档的 `v0.2.0`。

## 后果

- 单独运行独立 Git 安装包与主安装包捆绑安装的行为完全一致，升级逻辑只有一份。
- 常规重复安装/升级不会无谓重装同版本的 Git 或 PowerShell（相等直接跳过，快且不扰动使用中的组件）；需要修复时用显式开关即可重装。
- 每次处理结果都能在注册表直接读取核验，便于真机自动化与排障。
