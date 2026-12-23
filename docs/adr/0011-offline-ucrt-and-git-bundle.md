# ADR-0011：离线 UCRT 本地旁加载、捆绑 Win7 适配 Git 与升级式版本比较

日期：2026-12-23
状态：已接受（构建与本机验证已完成的部分见验证记录；Win7 真机无 UCRT 分支与 Git 实测以 `reports/manual/win7-verdict.md` 为准）

## 背景

三个相互关联的问题必须在安装器里一次解决，且不能让目标机「再装点什么才能用」：

1. **裸 Win7 SP1 x64 没有 UCRT**：原版 `PowerShell-7.2.24-win-x64.msi` 的 `LaunchCondition` 要求系统存在 UCRT
   （`UNIVERSAL_C_RUNTIME_INSTALLED`），且 `pwsh.exe` / `coreclr` 运行本身动态链接 UCRT。但往 `C:\Windows\System32`
   写入 DLL 或用 DISM/MSI 装系统更新包既危险又违背本项目「不修改系统目录、不装 VxKex」的承诺。
2. **目标机需要 `git` 与新版 Git Bash**：上游桌面 Agent 在 Windows 上优先用系统 Git Bash 作为 Bash 工具运行时，
   有 Git 时很多工具链（版本查询、diff、子进程脚本）也更顺；但官方最新版 Git for Windows 针对 Win10+ 构建，
   直接拿到 Win7 上会出现 `subsystem` 版本过高、`api-ms-win-*` 导入缺失、`ucrt` 缺失等问题。VxKex 现成 DLL 常被
   杀毒软件查杀，必须继续沿用我们自研 compat kit + 导入表重写的思路做独立适配。
3. **捆绑组件升级与卸载边界**：用户明确要求 PowerShell 与 Git 在安装时检测已装版本——低于嵌入版本就升级，
   高于或等于不降级；卸载社区版主程序绝不连带卸载它们（它们有自己的卸载器）。

## 决策

### 1. 离线 UCRT：只在系统缺失时本地旁加载，永不写 `System32`

- `vendor/manifest.json` 固定微软官方 `Windows6.1-KB2999226-x64.msu`（URL + size + sha256）。
  `tools/vendor/ucrt.mjs` 只用 Windows 自带 `expand.exe -F:*` 解压 `.msu` 和内层 `.cab`（先 `mkdir` 目标目录），
  **从不调用 `dism` / `msiexec` / `wusa`**，从不触碰 `System32`；筛出 PE machine 为 x64 的 `ucrtbase.dll` 与
  15 个 `api-ms-win-crt-*.dll` 共 16 个文件（1,258,528 字节）到 `vendor/ucrt-x64/` 并记录 `manifest.json`。
- NSIS 侧（`overlay/companion/nsis/powershell72.nsh`）：MSI 参数恒带 `PWRSHPLUGIN_VERSION=4.0.0.0`（绕过 WinRM
  插件前提属性，不开启 PSRemoting）；只有检测到 `$WINDIR\Sysnative\ucrtbase.dll` 不存在时才在 `msiexec /i`
  上附加 `UNIVERSAL_C_RUNTIME_INSTALLED=1`，并在安装成功后经 `KimiDeployUcrtLocal` 把 16 个 UCRT DLL 用 `File`
  直接释放到 `$PROGRAMFILES64\PowerShell\7`（`pwsh.exe` 同目录，Windows 加载器先搜应用目录）。
  系统已有 UCRT 时打印 `System UCRT present: local UCRT deployment not needed.` 并完全跳过——既不传覆盖属性也不释放 DLL。
- 用 `Sysnative` 而非只看 `System32`：32 位 NSIS 进程在 64 位 Windows 上访问 `System32` 会被 WOW64 重定向到 `SysWOW64`。

### 2. Git for Windows 独立适配模块与双形态产物

- 独立目录 `modules/git-for-windows-win7/`（`config.json` 单一 pin、`kit-extra.c`、`nsis/installer.nsi`），
  构建代码在 `tools/git/{adapt,package,bump-pin}.mjs`。当前 pin `v2.56.1.windows.2`（`2.56.1.2`）。
- 模块自有 kit `.cache/git-win7/kit/win7fixups.dll` = 主包 kit 的 C 实现与 shim 计划 + 模块 `kit-extra.c` 的
  6 个导出（4 个 XState 回退 + 2 个 D3D 编译接口 `E_FAIL`）。这 6 个只被 `git-credential-manager.exe` 静态导入与
  `libSkiaSharp.dll` delay 导入，命令行 git/bash 不用，放在模块 kit 里既让整树门禁全绿又不扩大主包 kit 表。
  教训：不要把 Win7 已有的普通函数（如 `Sleep`）塞进 shim 重定向列表，否则 kit 不给它们生成前转导出而断链。
- UCRT 16 个 DLL 直接复制到 Git 树内 12 个导入 UCRT 的 PE 目录，因此 Git 在无系统 UCRT 的 Win7 上也能就地加载。
- 产出 `dist/git/Git-<version>-Win7-x64.exe`：作为构建中间产物**内嵌进主安装包**默认勾选安装。
  （2026-12-23 修订：Release 只挂主安装包，不再单独上传独立 Git 安装包资产；`release upload` 会自动清理 Release 上遗留的 `Git-*-Win7-x64.exe` 附件。）

### 3. 版本比较升级与卸载隔离

- `powershell72.nsh` 用纯 NSIS 函数 `KimiCleanVersionStr` + `KimiCompareVersions` 做数值分段比较（`make stub-check` 之外的
  真实 makensis 编译运行用例覆盖 `2.56.1.windows.2` → `2.56.1.2`、跨段位数如 `7.10.1 > 7.2.24` 等）。
- 已装版本 `<` 嵌入版本 → 升级；`>=` → 跳过保留；未安装 → 安装。
- PowerShell MSI 命令行在 NSIS 字符串里对 `$PSVersionTable` 写 `$$PSVersionTable` 转义（NSIS 单双引号字符串都会展开 `$`）。
- 所有安装/卸载/探测函数写成普通 `Function` + `Call`（无 `${__LINE__}` 生成标签——它在宏里展开成 `190.1` 含小数点，
  会被 NSIS 当局部标签导致 `Goto` 解析失败；`un.` 函数放在卸载 `Section` 之后，避免被归入默认段 0）。

### 4. Git NSIS 安装/卸载细节

- 遇到官方 Inno 卸载项 `Git_is1` 先跑它自己的静默卸载器（`/VERYSILENT /SUPPRESSMSGBOXES /NORESTART`）再写文件，
  避免同一 `C:\Program Files\Git` 留下 Inno `unins000.exe` 与 NSIS `Uninstall.exe` 两个卸载入口。
- PATH 增删用纯 `StrCpy`/`StrCmp` 按 `;` 逐段扫描（实测 `WordFind` 宏会覆写 `$R` 寄存器破坏调用方累加器）；
  键路径 `SYSTEM\CurrentControlSet\Control\Session Manager\Environment`（不要丢反斜杠），值名 `Path`，
  写回用 `WriteRegExpandStr` 且读取用 `ReadRegStr` 保留未展开的 `%VAR%` 原文。
- 卸载 `RMDir /r "$INSTDIR"` 加空值、`$PROGRAMFILES64`、`$WINDIR` 护栏。

### 5. Git 上游 CI（`git-upstream-sync.yml`）

用户要求：Git 上游出新 release 也跑 CI 发布流程并发布 release，且沿用「上次失败且本仓库无新提交则跳过」规则。
注意 GitHub Actions 语义：用 `GITHUB_TOKEN` 创建的 PR / push 不会触发其它 workflow 的 `pull_request` / `push` 事件，
所以照搬 `upstream-sync.yml` 只开 PR 会让 `ci.yml` 根本不跑。
因此 `git-upstream-sync.yml` 门控通过后直接在**同一个 `windows-latest` job** 内完成 bump-pin → `git package` → 静态门禁 →
完整 `build dist` → 发布 release 资产与刷新正文 → 最后 `git push` 推进 `main` 的 pin 提交。
任何失败都发生在 `git push` 之前，本仓库 HEAD 不变，下一次定时触发被门禁规则 2 跳过，直到有人向仓库提交修复。
`ci.yml` 自身的发布步骤也加上 `if: github.event_name != 'pull_request'`，避免 `bump/*` PR 构建去写 release。

## 后果与验证边界

- 安装包体积因再内嵌一份 Git 独立安装包（78,348,167 字节）而增大到本机实测 332,273,967 字节（约 316.9 MiB），换取目标机完全离线零依赖。
- 本机可验证的：UCRT 提取 sha256 与 PE 架构、`git package` 导入/依赖图门禁、Git 安装包在本机临时目录安装/卸载与
  `git --version` / `bash` 运行、NSIS 版本比较与 PATH 宏的真实 makensis 编译运行测试、主包 `build dist` 全套门禁
  （含 `check-bundle` 12 条 alias 全触发、`package-check` 对 asar 与 renderer 的新断言、`install-check` 不污染本机）。
- **必须 Win7 真机验证的**（用户关机期间不提前写进已验证结论）：
  1. Win7 上默认安装后 Git `git --version`、Git Bash 运行、Kimi 是否优先选它；
  2. 无系统 UCRT 分支在真机/隔离环境的表现（真机若已有系统 UCRT 则验证「已有 UCRT 时不启用本地 UCRT」分支，并核实
     已有 UCRT 路径不误触发覆盖属性）；
  3. 已装旧版本 → 新版本触发升级、已装新版本 → 跳过的真机行为；
  4. 用 `http://192.168.0.112:8080/v1` 在 Win7 社区版上跑通真实 LLM 对话 + Bash 工具调用。

## 后续验证补记（2026-12-23，Win7 SP1 x64 `6.1.7601` 真机已测）

- 上述第 1、3、4 项已全部在 Win7 真机实测通过：默认安装把原 Inno Git `2.46.2` 升级为 `2.56.1.windows.2`（清掉旧 `Git_is1` 卸载键，无双卸载项），`bin\bash.exe` 正常执行 `git` 且 Kimi 主日志 `Windows Bash selected ... C:\Program Files\Git\bin\bash.exe` 优先选用它；假 `2.50.1.1` 升级与假 `9.9.9.9` 跳过均按预期；用 `http://192.168.0.112:8080/v1`（`qwen3.8-flash-next-iq3_s`）完成两轮真实对话与 Bash 写文件实测（`bash-proof.txt` 落盘与工具输出一致，第二轮回复精确为标记串）。
- 第 2 项中「系统已有 UCRT 不启用」在真机默认安装整机验证（0/16 捆绑文件入 PS 目录、`System32` 哈希不变）；「强制释放」由同一 `KimiDeployUcrtLocal` 宏在 Win7 隔离目录验证 16/16 sha256 匹配。测试机物理上自带 UCRT，未做拆机物理无 UCRT 整机测试。
- 卸载社区主程序后 PS `7.2.24` 与 Git `2.56.1.windows.2` 均保留，官方主日志零追加。证据见 `reports/manual/win7-verdict.md` 当前结论及同目录 `win7-*-2026-12-23.json`。

## 线上复核追加教训（2026-12-23）：前转 DLL 绝不允许链入宿主 CRT 启动代码

- 静态导入图和 `check-bundle` 全绿并不证明从线上 GitHub 下载安装到 Win7 的非默认目录里 `git.exe` 不会加载崩溃：CI runner 默认 `x86_64-w64-mingw32-gcc` 为 UCRT64 目标，工作机 w64devkit 为 msvcrt 目标，非 `-nostdlib` 编译的前转 DLL 会带上各自 CRT 的静态导入并在 `DllMain` 阶段执行 CRT 初始化，在 Win7 上触发 `0xC0000005`。
- 因此所有前转 DLL 固定用 `-nostdlib -Wl,--entry=0` 编译并把空 `.idata` 的 Import Directory 数据目录项清零；`checkBinaryPolicy` 在构建期硬断言「前转零导入、零入口、零导入目录 RVA、全前转导出；kit 不导入任何 `api-ms-*` 或 CRT 模块」。以后任何 Git 构建工具链变化都会被二进制策略直接拦下。
