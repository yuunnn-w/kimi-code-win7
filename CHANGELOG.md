# Changelog

本项目的所有显著变更都记录在这里。格式参考 Keep a Changelog；`Upstream pin` 表示这一版针对的
上游 tag（`upstream.json` 是唯一事实来源）。

## [0.1.0] - 2026-12-21

上游 / Upstream: `kimi-code-desktop@1.8.0-canary.20261221034113-9d2c7ea` (commit `9d2c7eaff94cf2a22d519b87e862a2412cb59c0e`).
产物: `kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe` (NSIS, x64, 无系统级前置条件)。

### 新增

- 许可证改为 **MITNC-1.0（MIT + NO CLAUDE）**：对本仓库的产物排除 Anthropic 及其关联方/爬虫/
  训练与评测管线的使用权；上游代码仍按其自身 MIT 许可，范围在 `LICENSE`、`README`、`SECURITY.md` 写清。
- 补丁工程骨架：`upstream.json` pin、`patches/series`（4 条补丁）、`overlay/companion/**`、
  零依赖的 `tools/` CLI 与 `Makefile` 入口。
- 去商业化机制：特性矩阵（`companion/edition/edition.json`）+ 构建期整模块替换
  （`companion/build/aliases.json` + `stubs/{upgrade,planUsage}.ts`），
  对 `packages/app-core/src/lib/upgrade.ts`、`planUsage.ts` 已生效并做导出面校验。
- Windows 7 内置兼容层：`compat/src/win7fixups.c`（地址等待、时间、PathCch、DPI 近似、
  ProcessPrng、ConPTY 明确不支持等）+ 由真实导入表生成的 api-set 前转件；
  `tools/lib/pe.mjs` PE 读取器、`win7 imports`、`win7 depends`（YY.Depends.Analyzer）门禁。
- 维护性工具：`patch verify` 三态漂移分级、`audit`（11 个商业面 / 7 个 Win7 风险面信号 + baseline diff）、
  `overlay check`、`edition check-stubs`、`doctor`。
- 上游改动（补丁）：注册 companion 工作区包；给 tsdown/vite 两个入口挂版本插件；
  在主进程应用 Win7 降级计划；Windows 安装包形态（x64 + 随包兼容层）。

### 验证

- `sync → work → series → reroll → verify → audit → kit → kit-smoke` 全流程通过。
- 漂移分级：`1.8.0-canary` 与 `1.7.1` 下 4 条补丁全部 `exact`；`1.4.0`（更早几个月）下 `0 conflict`。
- 兼容层运行时冒烟通过（前转解析、`WaitOnAddress` 超时与唤醒语义、单调时钟）。

### 已知缺失

- 未在真实 Windows 7 上验证过 Electron 45（`docs/adr/0004-*` 定义了判定阶梯与后备路径）。
- 账户/OAuth 启动门禁、遥测 sink、反馈上传、企业成员、自动更新检查尚未去除。
- 内置 POSIX shell 的 Win7 下限未选定（`docs/adr/0005-*`）。
- 内置 POSIX shell 的 msys2 组合未在 Win7 上选定（导入表重写让 `msys-2.0.dll` 能加载，
  但整套运行库的运行时行为仍待真机确认）。
