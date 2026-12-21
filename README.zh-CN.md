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

**v0.1.0 已发布**：安装包里内置兼容层；打包产物的静态导入表门禁全绿（`win7 imports` 251 个 PE → 0 缺口，
`win7 depends` 253 个二进制 → 0 failing），在构建主机上能启动。**没有**在真实 Windows 7 上验证过 ——
这是这个版本唯一真正未知的事，判定与后备路径写在 `docs/adr/0004-electron-floor-ladder.md`，
真机清单在 `tests/smoke/win7/checklist.md`。

CI：`ci.yml`（本仓库每次 push/PR 跑一遍完整检查与门禁）；`upstream-sync.yml`（只在上游发布了
更新版本时跑，并且上一次失败而本仓库至今没有新提交时跳过 —— 判断在 `tools/ci/upstream-gate.mjs`）。

已验证的部分（命令与数字见 `CHANGELOG.md`）：

- 工具链与打包链路：`sync → work → series(git am --3way) → check → kit → build dist → 两道门禁`，CI 绿。
- 三态漂移分级：对三个不同上游 tag（含几个月前的 `1.4.0`）series **0 冲突**。
- 兼容层：编译、导入表自检、运行时冒烟；前转件按真实导入表生成（包括 Win7 根本不存在的
  `bcryptprimitives.dll`），并对「直接从 kernel32/user32 请求」的缺口做导入表原地重写。
- 去商业化机制：特性矩阵 + 两条整模块替换；导出面一致性校验，以及「替换是否真的生效」的
  构建期证明（`make check-bundle`）。
- 清单与基线：11 个商业面信号、7 个 Win7 风险面信号；声称「已实现」必须带证据，否则 `make check` 失败。
- 对照真实 Windows 导出表校验 API 清单，纠正了 4 处关于版本下限的错误认知。

尚未做（按影响排序）：

1. 真机 Windows 7 SP1 x64 验证（静态导入表干净 ≠ 运行时行为正确）。
2. 其余商业面的接线：账户/OAuth 门禁、遥测 sink、反馈上传、企业成员、自动更新
   （逐项状态在 `docs/decommercialization.md`）。
3. 内置 POSIX shell 的 msys2 版本下限选定（`docs/adr/0005-bundled-shell-floor.md`）。
4. 产物代码签名（未签名的自有 DLL 是杀软误报的主要来源）。

社区版与官方 desktop **不共享任何状态**：产品名、可执行文件名、AppUserModelID、`%APPDATA%` 目录、
引擎主目录（`~/.kimi-code-community`）、URL scheme、卸载条目都独立。不做隐式迁移，需要自己的
provider 配置时复制一次即可：

```
copy %USERPROFILE%\.kimi-code\config.toml %USERPROFILE%\.kimi-code-community\config.toml
```

## 文档

- `docs/architecture.md` — 分层与目录契约、必须成立的不变量
- `patches/README.md` — 补丁契约（topic、trailer、大小限制、三态验证）
- `docs/decommercialization.md` — 去商业化的判定标准与逐面处置表
- `docs/win7-compat.md` — 兼容层设计、已验证/未验证、发布门禁
- `docs/upstream-sync-runbook.md` — 日常同步流程与「多少补丁算多」
- `docs/adr/` — 六个关键决策的记录（patch series、别名替换、自有兼容层、
  Electron 下限阶梯、内置 shell 下限、遵循上游贡献规则）

参与贡献与提交规范见 `CONTRIBUTING.md`。
