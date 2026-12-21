# 去商业化

**产品定义**：Kimi Code Desktop 的完整 agent 能力 + 用户自己的模型凭据（BYOK，`config.toml` 的
`[providers.*]` / `api_key`），去掉所有与订阅账户相关的界面与网络行为。

判定标准只有一条：**一个功能是否因为「你有没有 Kimi 账户 / 你买的是哪档」而改变行为。**
改变 → 去掉或替换；不改变 → 保留（哪怕它在商业产品里也存在）。

清单由 `config/edition-surface.json` + `make audit` 生成，当前对上游 `9d2c7ea` 的实测结果：
11 个信号、372 个文件、1841 处命中（`reports/edition-surface.json`）。下面的表就是这 11 个信号，
**任何一次 re-pin 让这张表出现新文件，`make check` 会红**。

| 信号 | 上游位置（实测） | 决定 | 机制 | 状态 |
| --- | --- | --- | --- | --- |
| `upgrade-prompts` | `packages/app-core/src/lib/{upgrade,planUsage}.ts`、`apps/desktop/src/renderer/components/ForcedUpgradeDialog.vue`、`App.vue` 接线 | 去掉升级/定价入口与区域探测 | L1 别名 → `companion/build/stubs/upgrade.ts` | 已实现（别名 + stub 面校验通过） |
| `plan-usage-quota` | `app-core/lib/planUsage.ts`、`renderer/components/settings/PlanUsageCard.vue`、`UserMenu.vue` | 不显示套餐/配额/价格 | L1 别名 → `stubs/planUsage.ts`（17 个导出全覆盖） | 已实现 |
| `account-oauth` | `packages/account/*`、`app-core/lib/oauthLoginCards.ts`、`main/app/identity.ts`、`main/server/{connect,region}.ts` | 只允许 BYOK；无 OAuth 登录流程 | L0 特性 `account.oauth=false` + 必要处 L3 补丁 | 待实现（需要先确认启动门禁的最小落点） |
| `business-membership` | `account/business-membership.ts`、`renderer/components/BusinessMembershipRevokedDialog.vue` | 去掉企业成员状态与弹窗 | L0 + L1 | 待实现 |
| `telemetry` | `packages/telemetry/*`、`main/diagnostics/telemetry*.ts`、`track.ts` | 关闭产品遥测与崩溃上报（本地日志保留） | L0 `telemetry.*=false` + L1 替换 sink 为 no-op | 待实现 |
| `feedback-survey` | `account/managed-feedback*.ts`、`renderer/components/feedback/` | 去掉反馈上传 | L0 + L1 | 待实现 |
| `auto-update-channel` | `apps/desktop/src/main/app/lifecycle.ts:322`（无条件 `initAutoUpdater`，只排除 Preview）、`main/release/updater.ts`、生成的 `resources/app-update.yml` |   **实测后果**：社区包里 `app-update.yml` 是 `url: https://code.kimi.com/kimi-code/desktop/`、`channel: latest`，而 lifecycle 无条件启动自动更新   ⇒ 社区版会从官方渠道下载并装上更新，把自己换成**另一个产品**（不是少个功能）。决定：不从商业渠道自动更新（安装渠道由本仓库的 release 提供）。   机制：L0 `channels.autoUpdate=false` + L3（在调用点判断）。陷阱：`companion/edition` 的 FALLBACK 里 `autoUpdate:false`，   直接用 `autoUpdateEnabled()` 会让**纯上游构建**也关掉自动更新；需要「只有注入了本版清单才改变行为」的判断。   状态：未实现（缺陷与落点已实测写清，是本清单里对使用影响最直接的一条） |
| `remote-control` | `packages/remote-control`、`app-core/lib/rcDevices*.ts` | 云端远程控制设备功能关闭（本地会话不受影响） | L0 | 待实现 |
| `managed-catalog` | `account/{custom-registry,refreshProviderModels}.ts`、`app-core/lib/providerPresets.ts` | **保留**：这是模型目录能力，不是账户能力；BYOK 也用它 | watch | 不改动 |
| `marketplace` | `apps/kimi-code/src/utils/plugin-marketplace.ts` 等 | **保留**：插件/技能安装是功能，不是订阅 | watch | 不改动 |
| `commercial-branding` | `shared/identity.ts`、`main/app/deep-link.ts`、`main/app/index.ts`、electron-builder 的 `productName`/`appId`/`nsis.guid`/`protocols` | 与官方 desktop **完全分开**：产品名、可执行文件名、AppUserModelID、`userData`、引擎主目录（`KIMI_CODE_HOME`）、URL scheme、卸载条目 GUID；去掉定价链接 | L0 identity + L3（`00-edition/0003`） | 已生效（决策与接缝见 `docs/adr/0007-community-product-identity.md`；真机对比由 `tests/smoke/win7/probe.cmd` 的 `fingerprint` 步骤验证） |

## 实现时的三条纪律

1. **优先整体替换模块**（L1），不要在上游组件里插 `v-if`：上游重写该组件内部时别名仍然有效。
2. **stub 必须与上游导出面一致**：`make stub-check` 比对导出名。app-core 通过 barrel 再导出这些模块，
   少一个名字会在很远的位置报错，所以这条是硬门禁。
3. **每条别名规则都必须证明自己生效了**：插件在打包时写出替换清单（`dist/edition-applied.json`：
   哪个上游模块、被哪条 import 请求、在哪个 build 里），`make check-bundle` 要求 `aliases.json` 里
   每条规则都出现在清单里。规则不再生效（上游挪了文件、改了引用方式、构建配置没加载插件）会在这里红，
   而不是让商业面悄悄回到产品里。字符串指纹式的检查试过，结论是不可靠：`limit5h`、`www.kimi.ai`
   这类串同样出现在 API schema 与站点配置里，命中的不是被替换的模块。
4. **stub 用结构类型，不 import 上游类型**：上游的 `ManagedQuota` 形状变化不会让社区版编译失败。

## 尚未做的判断（需要你确认）

- 品牌：产物仍叫 “Kimi Code”（只改数据目录与 AppUserModelID），还是改名？现在 `edition.json`
  里 `displayName: "Kimi Code"`、`productName: KimiCodeCommunity`，改名只需要动这一处。
- 上游内置的默认模型目录（models.dev / managed catalog）是否保留联网拉取。当前视为功能保留。
