# kimi-code-win7

Kimi Code Desktop 的**补丁项目**：把上游 [MoonshotAI/kimi-code](https://github.com/MoonshotAI/kimi-code)
的桌面版变成 **社区版（去掉商业相关功能）**，并且能在 **Windows 7 SP1 x64** 上直接运行 ——
安装包里自带兼容层，不要求用户安装 VxKex、VC++ 运行库或任何东西，也不出现「装 X 才有完整功能」的提示。

上游代码不进入本仓库：这里保存的是「一个 pin + 一份补丁集 + 我们新增的文件 + 一组维护工具」。

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

许可证：**MITNC-1.0（MIT + NO CLAUDE）** —— 对所有人都是 MIT 式许可，**唯一例外是 Anthropic, PBC
及其关联实体、人员、爬虫与训练/评测管线**（见 [`LICENSE`](LICENSE)）。它是有意的 source-available
许可，不是 OSI 定义的开源许可，GitHub 会显示为 `Other`。

适用范围必须说清楚（补丁项目尤其重要）：本仓库只对自己的产物声明许可 ——
`patches/`、`overlay/`、`compat/`、`tools/`、`config/`、文档。上游
[MoonshotAI/kimi-code](https://github.com/MoonshotAI/kimi-code) 保持它自己的 MIT 许可，
其源码不在本仓库中提交；构建产物里两者并存，MITNC 的限制只作用于我们增补的那部分。

当前上游 pin：`kimi-code-desktop@1.8.0-canary.20261221034113-9d2c7ea`。

## 快速开始

前置：Git、Node ≥ 22.13（工具零依赖）、构建应用需要 pnpm 10.33、编译兼容层需要 MinGW-w64 或 MSVC。

```sh
make sync PROXY=http://127.0.0.1:7890   # 抓取 upstream.json 钉住的上游
make work                               # 生成一次性工作树：pin + overlay + patches
make check                              # 补丁契约 / overlay 规则 / series 可用 / 清单未变
make kit                                # 编译内置 Win7 兼容层
make kit-smoke                          # 运行兼容层的运行时冒烟测试
make build-dist                         # 走 config/build.json 的 dist 配方
make gate                               # 用 YY.Depends.Analyzer 检查产物是否 Win7-clean
make win7-imports DIR=work/node_modules  # 扫描依赖里真实的 native 产物
make win7-relink DIR=work/node_modules/electron/dist  # 重写预编译 PE 里无法解析的导入
make build-dist                       # 完整链路：kit → 构建 → 打包 → 两道门禁
make release-notes VERSION=0.1.0        # 生成带上游版本号与 commit 的发布说明
make vendor && make win7-symbols    # 取回真实导出表/分析器，校验 Win7 API 表
```

想把补丁试到更新的上游：

```sh
make bump-next                          # 只验证，不动 pin
make bump-next APPLY=1                  # 通过后移动 pin 并回写 patches/
```

## 它是怎么组织的

| 位置 | 是什么 | 为什么 |
| --- | --- | --- |
| `upstream.json` | 上游 pin（repository / tag / commit） | 所有工具的唯一入口，可 re-pin 到任意 tag |
| `patches/` | **唯一**改动上游源码的地方（`series` + 带元数据的 `.patch`） | 小、可验证、可晋升到上游 |
| `overlay/` | 我们新增的文件，落到工作树的 `companion/` 命名空间 | 新增永远比修改稳；上游不会碰到这个目录 |
| `config/` | 声明式清单：特性矩阵的镜像、审计信号、Win7 API 表、构建配方 | 让「上游加了什么」变成可比较的数据 |
| `compat/` | 内置 Win7 兼容层（C）：缺失 API 的实现 + 由导入表生成的 api-set 前转件 | 不注册、不注入、不 hook |
| `tools/` | 维护者 CLI（纯 Node ESM，无第三方依赖） | 生成 `work/`、验证 series、生成清单与门禁 |
| `docs/` | 架构、补丁策略、同步 runbook、去商业化清单、Win7 方案、ADR | 决策留在仓库里，不只留在聊天记录里 |

去商业化按五层机制实现，优先级从上到下递减（详见 `docs/architecture.md`）：
特性矩阵 → 整模块替换（构建别名 + stub）→ 叠加文件 → 行级补丁 → 二进制/依赖层。

## 当前状态

CI：`.github/workflows/ci.yml`（本仓库每次 push/PR）与
`.github/workflows/upstream-sync.yml`（只有上游发布新 release 时才跑；上一次失败且本仓库至今没有新提交则跳过，
判断逻辑在 `tools/ci/upstream-gate.mjs`）。

已实现并在本机验证过：

- 工具链全流程：`sync → work → series(git am --3way) → reroll → verify → audit → kit → kit-smoke → gate`。
- 打包链路真实跑通：`make build dist` 产出 NSIS x64 安装包（内含兼容层 DLL），
  `afterPack` 里完成导入表重写，`win7 imports`（251 个 PE）与 `win7 depends`（253 个二进制）两道门禁通过。
- 上游 workspace 真实安装通过（pnpm 10.33）：`companion/*` 被识别为工作区包，
  `apps/desktop` 能解析 `@kimi-win7/*`；`make build app` 在跑（见下方「尚未完成」）。
- 对已安装依赖的 native 产物做了导入表扫描，发现 `@electron-internal/extract-zip` 的 win32-x64 addon
  需要 `bcryptprimitives.dll`（Win7 连这个 DLL 都没有）与 synch api-set —— 兼容层已按扫描结果生成对应前转件。
- 三态漂移验证：对 `1.8.0-canary`、`1.7.1` 全部 `exact`；对 `1.4.0`（几个月前、上游大重构后）
  4 条补丁仍 **0 冲突**（4 条需 3-way 自动合）。
- PE 导入表分析器：对 `node.exe` 准确报出 `api-ms-win-core-synch-l1-2-0.dll` 的
  `WaitOnAddress`/`WakeByAddressSingle`/`WakeByAddressAll` 与 `kernel32!GetSystemTimePreciseAsFileTime`。
- 兼容层：`win7fixups.dll` + `api-ms-win-core-synch-l1-2-0.dll` 前转件编译通过；
  对产物自检 0 缺失符号、0 UCRT 导入；`kit-smoke` 运行时通过（前转解析、等待超时/唤醒语义、单调时钟）。
- 别名机制：`app-core/lib/{upgrade,planUsage}.ts` 被整体替换为社区版 stub，
  导出面校验通过（5/5、17/17）。
- 清单基线：11 个商业面信号、7 个 Win7 风险面信号已生成（`reports/`）。

已落地为补丁的 4 处上游改动：注册 companion 包、给两个打包入口挂上版本插件、
在主进程应用 Win7 降级计划、Windows 安装包形态（x64 + 内置兼容层）。

还需要做（按影响排序）：

1. **真机验证**：干净 Win7 SP1 x64 上构建并运行上游 desktop。最大的未知项是 Electron 45 能否只靠
   内置兼容层启动 —— 判定与后备路径写在 `docs/adr/0004-electron-floor-ladder.md`。
2. 账户/OAuth 启动门禁、遥测 sink、反馈上传、企业成员、自动更新检查的去除（见
   `docs/decommercialization.md` 的状态列）。
3. 内置 POSIX shell 的 Win7 下限选择（`docs/adr/0005-bundled-shell-floor.md`）。
4. 已知构建主机问题：VS 18 预览版下 node-gyp 重建 `node-pty` 会报 MSB8040（需要 Spectre 缓解库），
   上游 postinstall 会退回自带 prebuild；真机 Win7 上终端行为需要单独验证。

## 文档

- `docs/architecture.md` — 分层与目录契约、必须成立的不变量
- `patches/README.md` — 补丁契约（topic、trailer、大小限制、三态验证）
- `docs/decommercialization.md` — 去商业化的判定标准与逐面处置表
- `docs/win7-compat.md` — 兼容层设计、已验证/未验证、发布门禁
- `docs/upstream-sync-runbook.md` — 日常同步流程与「多少补丁算多」
- `docs/adr/` — 六个关键决策的记录（patch series、别名替换、自有兼容层、
  Electron 下限阶梯、内置 shell 下限、遵循上游贡献规则）

参与贡献与提交规范见 `CONTRIBUTING.md`。
