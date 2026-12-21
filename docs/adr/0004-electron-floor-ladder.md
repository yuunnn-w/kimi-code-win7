# ADR-0004: Electron 版本下限的判定阶梯

状态：第 1 档已在真机上试到极限（2026-12-21）。结论与证据见 `reports/manual/win7-verdict.md`：
安装包、兼容层、前转件与导入重写全部成立，但 Electron 45（Chromium 14x）在 Windows 7 上
`0xC0000005` 崩溃在 Chromium 原生启动路径里。下一步进入第 3 档（`electron@22`，最后官方支持 Win7 的运行时）。

## 背景

上游钉在 `electron@45`（Chromium 14x、Node 22/24 级别）。Electron 官方从 23 起不再支持 Win7。
「内置兼容层能不能让 Electron 45 在 Win7 上可用」是本方案唯一的大不确定项：
Chromium 不只是缺几个 API，还可能依赖 Win8+ 的合成/输入行为。

## 决策：按这个顺序判定，第一个可行的就是发布形态

1. **Electron 45 + 内置兼容层 + 降级计划**（当前实现）。
   判定：`make gate` 全绿 → 真 Win7 VM 能启动并完成 smoke。失败时记录「缺哪个符号 / 哪条行为」，
   补进 `config/win7-missing.json` 与 `compat/`（符号类问题这条路径能解决）。
2. **同版本 Electron + 我们重编译的少数关键 DLL**：只对确实无法通过前转件满足的模块做重编译，
   仍然保持上游版本号（ABI 不变，风险局限在个别 DLL）。
3. **降级到最后一个官方支持 Win7 的 Electron（22 / Chromium 108）**：作为独立 target
   （`config/build.json` 增加一条配方 + `20-build` 补丁），不替换默认 target。
   代价必须写清楚：renderer 的 CSS/JS 特性面会倒退（上游用了较新的 Web 特性），
   需要一条 `10-win7` 补丁族来兜底，功能完整度风险高于前两条。

不允许的做法：为了让第 3 条「先跑起来」而把商业功能或 agent 功能裁掉 —— 功能完整是需求，不是变量。

## 需要记录的证据（每台测试机）

`win7 imports` 报告、`YY.Depends.Analyzer` 报告、启动失败的最后一条日志、
GPU 后端与驱动版本。放在 `reports/manual/`（不提交二进制，只提交文本结论）。

## 触发条件

- 第 1 条失败且缺的是**行为**（不是符号）→ 进入第 2 条评估；
- 第 2 条需要重编译的模块超过 Chromium 核心（`electron.dll`/`chrome_*.dll`）→ 进入第 3 条；
- 任何一次上游 bump 让 `electron` 大版本上升 → 重新走一遍判定（这是真正的回归风险点）。
