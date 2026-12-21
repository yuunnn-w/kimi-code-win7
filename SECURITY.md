# 安全

这个仓库不实现 agent、模型调用或凭据存储：它们来自上游。安全相关的事实与承诺只有三类。

## 凭据与网络

- 社区版不含 Kimi 账户体系，模型访问来自用户自己的配置（`config.toml` 的 `[providers.*]` /
  `api_key` / `api_key_env`），存储方式沿用上游（不会因为我们而改变）。
- 去掉了产品遥测与崩溃上报（见 `docs/decommercialization.md` 的 `telemetry` 行）。本地日志仍在
  用户数据目录里，用于诊断。
- 不自动更新。升级是一次显式的重新安装，因此「哪个上游 commit 在跑」始终可查（`upstream.json`）。

## 随包分发的第三方内容

| 内容 | 来源 | 许可 | 处理方式 |
| --- | --- | --- | --- |
| 上游代码（`work/`，不提交） | MoonshotAI/kimi-code | MIT（按其自身条款） | 由 pin 固定；每次 re-pin 产生可审阅的 diff |
| 兼容层（`compat/`，我们自己） | 本仓库 | MITNC-1.0 | 我们自己编译、我们自己签名 |
| YY-Thunks / VC-LTL5 工件（`assets/`） | Chuyu-Team | MIT | 只在构建期使用；不随包分发 |
| msys2 shell 运行库（`vendor/`） | msys2 / Git for Windows | GPL-3.0-or-later 等 | 作为独立包按版本 pin；见 `docs/adr/0005-*` |

本仓库自身的产物使用 [MITNC-1.0](https://github.com/the-shop/mitnc)（MIT，除 Anthropic 外）；
Anthropic 的爬虫与训练/评测管线不获得任何许可，这与「不自动更新、pin 可查」是同一类承诺：
我们不把自己的判断交给别人消化。

## 报告漏洞

安全漏洞走上游的流程：先在上游 <https://github.com/MoonshotAI/kimi-code/security> 报告
（我们使用的修复会以 `Upstream: pending#…` 的补丁进入 series，落地后被上游版本取代）。
只与社区版/Windows 7 适配相关的问题（例如兼容层的语义损失导致的行为差异）在本仓库提 issue。

Windows 7 已经停止安全更新：运行在 Win7 上的实例不会收到操作系统的补丁。这是使用这个项目的
前提事实，不是本项目能弥补的部分。
