# Git for Windows Win7 适配模块

本模块在不修改主包 `compat/`、`config/win7-missing.json` 的前提下，把上游最新版 **Git for Windows**
适配到 Windows 7 SP1 x64（`6.1`），产出可独立安装的 NSIS 安装包，同时作为主 Kimi Code 社区版安装包的
**默认勾选捆绑组件**合并进去。

## 目录内容

| 文件 | 作用 |
| --- | --- |
| `config.json` | Git pin（`tag` / `version` / `assetName` / `url` / `size` / `sha256`）与目标 floor、入口镜像列表的唯一事实来源 |
| `kit-extra.c` | 仅 Git 模块 kit 需要的补充导出：4 个 XState 函数（Win7 无 AVX/XState API 时安全回退）与 `D3DCompile` / `D3D12SerializeRootSignature`（返回 `E_FAIL` 并置输出 `NULL`） |
| `nsis/installer.nsi` | 独立 Git 安装包脚本（`tools/git/package.mjs` 调用 makensis 编译） |

实现代码放在仓库 `tools/` 下，保持本目录纯数据与模块源码：

- `tools/git/adapt.mjs`（`node tools/cli.mjs git adapt`）：下载并校验 PortableGit、调用 `ensureUcrt()` 提取
  KB2999226 的 16 个 x64 UCRT DLL、解压到 `.cache/git-win7/tree`、把 UCRT DLL 旁加载到 12 个导入 UCRT 的目录、
  将 `etc/gitconfig` 的 `helper = helper-selector` 改为 `helper =`（避免 Win7 上弹凭据 GUI 选择器）、PE subsystem
  降至 `6.1`、导入表重定向到模块自有 kit `.cache/git-win7/kit/win7fixups.dll`、生成并编译 api-set 前转 DLL
  （符号在 kit 导出则前转到 `win7fixups.dll`，否则直接前转到 Win7 系统宿主 DLL）、把 kit 与前转件铺进引用目录，
  最后跑硬门禁：`win7 imports` **0 unhandled**、`win7 graph` **6 条入口链全部 0 unresolved**（不带主包的豁免表），
  写 `reports/git-win7.json`。
- `tools/git/package.mjs`（`node tools/cli.mjs git package`）：先跑 `adaptGit()`，再用 electron-builder 同款
  `app-builder-lib` 的 `getMakeNsisPath()`（同一 makensis 二进制与 `NSISDIR` 环境，自动带缓存下载）以 `-WX` 编译
  `nsis/installer.nsi`，输出 `dist/git/Git-<version>-Win7-x64.exe` 和 `dist/git-installer.json`。
- `tools/git/bump-pin.mjs`（`node tools/cli.mjs git bump-pin --tag vX.Y.Z.windows.N`）：读取上游 GitHub release
  资产，优先取官方 `digest`（`sha256:...`），缺失时下载文件实测 sha256 并核对 size，原子写回 `config.json`。

## 独立安装包行为（`nsis/installer.nsi`）



- **自带版本升级/相等跳过/重装决策（单一事实来源）**：本脚本自己探测已装版本（在目标 `$INSTDIR`、64 位注册表 `InstallLocation` 或默认 `$PROGRAMFILES64\Git` 找 `cmd\git.exe`，用 `nsExec` 跑原生 `git.exe --version` 并用内置 `KimiCleanVersionStr`/`KimiCompareVersions` 与 `${APP_VERSION}` 比较），自己决定处理模式，并把结果写入 `HKLM\Software\GitForWindowsWin7` 的 `LastInstallAction`：

  - `installed`：未检测到已装 Git → 全新安装。

  - `replaced-inno`：检测到旧官方 Inno Git（`Git_is1`）→ 先调其自身卸载器静默卸载再装本 Win7 版。

  - `upgraded`：已装版本低于 `${APP_VERSION}` → 原地干净升级（停 `$INSTDIR` 内进程 → 清旧目录 → 释放新文件 → 更新注册表/PATH）。

  - `skipped-same`：**已装版本等于 `${APP_VERSION}` 默认跳过（相等跳过保持不变）**——不写文件、不动 PATH、不结束进程、不改卸载项，仅写 `LastInstallAction`。

  - `kept-newer`：已装版本高于 `${APP_VERSION}` → 保留高版本不降级，同样跳过安装段。

  - `reinstalled`：传了 `/KIMI_REINSTALL` 且已装版本与内嵌相等（或已装 `git.exe` 探测失败损坏）→ 主动干净重装/修复；相等跳过与重装分支都不降级高于内嵌的版本。

- 静默参数：`/S` 静默安装；`/KIMI_NO_PATH` 不写 PATH；`/KIMI_REINSTALL` 强制同版本重装；`/D=路径` 指定安装目录（NSIS 原生优先级最高）。


- **管理员权限按机器安装**：`RequestExecutionLevel admin`，默认目录 `$PROGRAMFILES64\Git`（即 `C:\Program Files\Git`），支持 `/S` 静默安装与 `/D=路径` 自定义目录（NSIS 原生 `/D=` 优先级最高）。目录复用使用 `InstallDirRegKey` 并**同步写 32/64 位两个 `HKLM` 视图的 `HKLM\Software\GitForWindowsWin7`（`InstallLocation`、`Version`）**，卸载时同样删除两个视图中的键——因为 32 位 NSIS 在 `.onInit` 的 `SetRegView 64` 之前以 32 位视图读 `InstallDirRegKey`，只写 64 位会读不到而错回默认目录。

  （即 `C:\Program Files\Git`），支持 `/S` 静默安装与 `/D=路径` 自定义目录。
- **默认注册 Git for Windows 独立卸载项** `HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall\Git_for_Windows_Win7`
  （含 `DisplayVersion`、`QuietUninstallString`），并写 `HKLM\Software\GitForWindowsWin7`（`InstallLocation`、`Version`）。
- **先停本目录内占用进程**：安装 Section 与卸载 Section 开头都用 `ExecWait`（**不是 `nsExec`**——Win7 PowerShell 2.0 在 `nsExec` 管道句柄下启动即报「对路径的访问被拒绝」）调系统 `powershell.exe`（PS 2.0 兼容 `Get-WmiObject Win32_Process`），仅结束 `ExecutablePath` 位于 `$INSTDIR\` 下的进程，绝不杀其它目录的 Git/Bash 进程或其它软件。

- **已有旧官方 Inno 版 Git（`Git_is1`）时**：先运行其自带卸载器 `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART` 静默卸载（不会留下双卸载项）；随后对先前装过 Git 的目录（本模块 `InstallLocation` 匹配或存在 `cmd\git.exe`）执行带安全护栏（`$INSTDIR` 长度 > 3 且非 `Program Files`/`Windows`/`$PROFILE`）的清目录 `RMDir /r` 再 `File /r` 全新释放——**干净原地升级，不残留新版本已删除的旧文件**，用户的 `~/.gitconfig`（在用户主目录而非 `$INSTDIR`）不受影响。

  静默卸载，再写入本目录，绝不留下两个卸载项指向同一目录的烂摊子；本模块自身的旧版则原地覆盖升级。
- **系统 PATH**：默认把 `$INSTDIR\cmd` 追加到系统 `Path`（`HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment`，
  `REG_EXPAND_SZ` 原样保留 `%SystemRoot%` 等变量），用纯 `StrCpy`/`StrCmp` 逐 token 扫描去重，发 `WM_SETTINGCHANGE`
  广播。`/KIMI_NO_PATH` 可跳过 PATH 写入（供构建机测试不污染自身 PATH）。
- **卸载**：先停 `$INSTDIR` 下运行进程，再删除 `$INSTDIR`（护栏排除长度 ≤ 3 的根目录、`Program Files`、`Windows` 和 `$PROFILE`）、移除 `Path` 中等于 `$INSTDIR\cmd` 的段、删除两个视图下本模块的注册表键与卸载项键。**不触碰其它软件或用户 `~/.gitconfig`**。

  删除本模块自己的两个注册表键。**不触碰其它软件或用户 `~/.gitconfig`**。

## 为什么 Kimi Code 会优先用它

上游 `windows-bash-runtime.ts` 的 `resolveWindowsBashEnv` 顺序为：
`KIMI_SHELL_PATH` 显式覆盖 → `locateWindowsGitBash` 找系统 Git Bash（经 `checkSystemBash` 探针检查）→ 包内自带 `windows-bash` fallback。
安装到标准目录 `C:\Program Files\Git` 后，`locateWindowsGitBash` 无论通过 PATH 里的 `Git\cmd\git.exe` 推导还是通过固定目录
`C:\Program Files\Git` 都能定位到 `C:\Program Files\Git\bin\bash.exe`（我们的 Win7 适配 Git Bash）。只要上游探针通过，
Kimi Code 的 Bash 工具就会优先使用它，同时机器上也有了完整的 `git` 命令；若探针不过，上游自然回退到包内已验证的内置 bash。

## 主安装包中的捆绑策略


- 安装向导在安装目录页之后显示两个**默认勾选**的复选框（升级时默认沿用上次勾选并持久化到注册表）：PowerShell 7.2.24 与 Git for Windows（版本号来自 `config.json`）。

- 安装时读取已装 `git.exe --version` 与嵌入版本比较（`KimiCleanVersionStr` 提取数字与点、`KimiCompareVersions` 逐段数值比较）：
  主安装器不再自己解析 `git --version` 决定跳过与否，而是直接把内嵌 Git 安装包以 `/S` 运行（若用户传了 `/KIMI_REINSTALL_GIT` 或 `/KIMI_REINSTALL_BUNDLES` 则附加 `/KIMI_REINSTALL`），**完全交给上面 Git 安装包自己的逻辑**处理安装、低版本升级、相等默认跳过、保留高版本与可选重装。PowerShell 7.2.24 规则同理（默认相等跳过，`/KIMI_REINSTALL_PS72` 走 MSI `REINSTALL=ALL REINSTALLMODE=vamus` 修复重装，动作记入应用注册表键 `KimiLastPs72Action`）。


- 静默参数：`/KIMI_NO_PS72`、`/KIMI_NO_GIT` 强制跳过；`/KIMI_WITH_PS72`、`/KIMI_WITH_GIT` 强制启用；可选 `/KIMI_REINSTALL_PS72`、`/KIMI_REINSTALL_GIT`、`/KIMI_REINSTALL_BUNDLES` 强制同版本重装/修复（`NO` 优先级最高）。


- 卸载社区版主程序**绝不卸载** PowerShell 7 或 Git（它们各有自己的 Windows 卸载项与卸载器）。

## 上游更新与 CI

`.github/workflows/git-upstream-sync.yml` 每小时第 `47` 分钟（以及手动 `workflow_dispatch`）运行：

1. `tools/ci/git-upstream-gate.mjs` 用 `git ls-remote` 查 `v*.windows.*` 标签并与 `config.json` 的 `tag` 做四元组数值比较；
   有新 tag 才候选运行。若 `git-upstream-sync.yml` 上一次已完成运行 `conclusion != success` 且其 `head_sha` 等于当前
   本仓库 HEAD（本仓库无新提交），则跳过。
   统计「上一次结果」时，门禁会忽略 `build-and-release` job 为 `skipped` 的 run（否则 GitHub 会把整轮跳过 run 记成 `success`，
   导致失败后每小时出现「跳过当成功 → 重跑失败」交替，`pickRelevantPriorRun` 专门处理这一点，有单测覆盖）。
2. 门控通过后，在 `windows-latest` 上运行 `git bump-pin` → `git package`（先快速验证 Git 适配）→ `check` 与 `node --test`
   → 完整 `build dist`（含全部 Win7/内容/别名打包门禁）。
3. **只有全部构建门禁通过**后，才运行 `release upload` 更新内嵌了 Git 的 Kimi 主安装包（不单独上传 Git 安装包到 Release）、
   `release prepare` + `gh release edit` 刷新 release 正文，最后 `git push origin HEAD:main` 提交 `upstream: git pin …`。
   因为 `build dist` 失败发生在任何 push 之前，仓库不会产生新提交，下一次定时运行会被规则 2 自动跳过，直到有人提交修复。
