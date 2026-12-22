# 0008 — Electron 在 Windows 7 上的一次运行期查找失败：证据边界与候选修复路径

状态：**未决定（open）**。这条 ADR 的作用是固定「已经排除的方向」和「证据的边界」，
不是宣布解决方案。它由真机测量与二进制取证支撑（原始记录：`reports/manual/win7-verdict.md`、
`reports/manual/win7-hostprobe-*.md`）。

## 背景

判据要求：应用能在真机 Windows 7 SP1 x64 上启动并写出日志。加载类问题（子系统下限、静态导入里
出现 Win7 没有的函数）已由既有的两层机制解决（ADR-0004 的阶梯、ADR-0003 的自带兼容层）。
真机上仍然挡住的是一个**不同类型**的缺口：运行期查找。

## 观测（可复现）

- 一次 node 模式脚本路径触发 `APPCRASH`：异常 `0x80000003`（STATUS_BREAKPOINT），故障模块是主二进制自身，
  RVA `0x2e795`。该地址的字节与上游原始 `electron.exe` 在**同一文件偏移完全相同** ⇒ 不是我们的 PE 改写造成的。
- 反汇编形状：加载模块（UTF-16 名 `bcryptprimitives.dll`）成功 → `GetProcAddress("ProcessPrng")` 返回 0 → `int3`。
- Win7 SP1 的 `System32\bcryptprimitives.dll` **存在**（298,288 字节）但只导出 6 个 `Get*Interface`，
  没有 `ProcessPrng`（该导出从 Windows 8 起才有）。KnownDLLs 不含 bcrypt*。
- 三种吸收尝试在真机都被否定：
  1. 应用目录放同名替身（`ProcessPrng` 前转到 `win7fixups.ProcessPrng`）；
  2. 同名替身改为**自己实现** `ProcessPrng`；
  3. 直接把二进制里的模块名（UTF-16）改成 `win7fixups.dll`（我们的 kit 确实导出真实的 `ProcessPrng`）。
- 证据方法的边界：对**正在发布的产物**，`ELECTRON_RUN_AS_NODE` 下不执行任何脚本（`-e`/脚本文件都 `exit 3`、无副作用），
  因此基于 node 模式的终端/插件探针**不能**作为 Win7 终端能力的证据。已在 `config/win7-run-probes.json`
  与 `docs/win7-compat.md` 把它们标为「仅构建主机有效」。

## 还缺的证据

按产品路径的 `[gui]` 取证（正常启动 + 独立 `--user-data-dir` + `--enable-logging` + WER LocalDumps）目前
**拿不到进程、也拿不到崩溃报告**：ssh 会话与计划任务都进不了可交互窗口站。也就是说需要那台机器上有一个
**已登录、有桌面的会话**。权限不是障碍（已验证该会话令牌含 `BUILTIN\Administrators` 且为 High IL，HKLM 可写）。

## 候选路径与代价（未选）

1. **上游源码补丁**：该查找失败时回退到 Win7 可用的随机源（`BCryptGenRandom` / advapi32 `RtlGenRandom`）。
   代价：需要上游接受或我们从源码构建 Electron（目标允许「必要时从上游源码构建」）。语义最正确。
2. **我们的 PE 层改写调用点**：把那次 `LoadLibrary` 的目标改到我们的实现所在模块。已试的一种写法无效；
   没有 dump 与调用参数之前不再猜。代价：对 250MB 二进制做定向改写，必须配可复现证据与门禁。
3. **系统级安装替身 DLL**：与「安装包自带一切、不要求任何系统级前置条件」的设计冲突 ⇒ **排除**。

## 决定

不猜。等可交互桌面会话 + WER dump（LocalDumps 已启用），再在 1 与 2 之间选。
若最终需要改上游源码，按补丁契约登记为 `patches/` 里的一条并注明 `Upstream: pending#<n>`。

### 实验纪律（自己踩到的）：一次 hostprobe 跑了一小时未结束 ⇒ 期间所有对照都被污染
- 结论：涉及真机的对照实验必须串行、跑完确认无残留进程；ADR-0008 的「观测事实」选取的是不依赖宿主状态的证据（WER 报告、二进制字节比对、反汇编）。
