# 去商业化

**产品定义**：Kimi Code Desktop 的完整 agent 能力 + 用户自己的模型凭据（BYOK，`config.toml` 的
`[providers.*]` / `api_key`），去掉所有与订阅账户相关的界面与网络行为。

判定标准只有一条：**一个功能是否因为「你有没有 Kimi 账户 / 你买的是哪档」而改变行为。**
改变 → 去掉或替换；不改变 → 保留（哪怕它在商业产品里也存在）。

清单由 `config/edition-surface.json` + `make audit` 生成。当前 pin（`9d2c7ea`）上的 totals 是
**11 个信号、373 个文件、1846 处命中**，但权威值在 `reports/edition-surface.json` 的 `totals` 字段里，不在这段话里：
这三个数会随我们自己补丁的增删移动（给 lifecycle 加一处判断就多一处命中），所以它们不是稳定标识。
稳定标识是**信号集合**：任何一次 re-pin 或补丁改动让这张表出现新信号或新文件，`make check` 会红。
下面的表就是这 11 个信号。

| 信号 | 上游位置（实测） | 决定 | 机制 | 状态 |
| --- | --- | --- | --- | --- |
| `upgrade-prompts` | `packages/app-core/src/lib/{upgrade,planUsage}.ts`、`apps/desktop/src/renderer/components/ForcedUpgradeDialog.vue`、`App.vue` 接线 | 去掉升级/定价入口与区域探测 | L1 别名 → `companion/build/stubs/upgrade.ts` | 已实现（别名 + stub 面校验通过） |
| `plan-usage-quota` | `app-core/lib/planUsage.ts`、`renderer/components/settings/PlanUsageCard.vue`、`UserMenu.vue` | 不显示套餐/配额/价格 | L1 别名 → `stubs/planUsage.ts`（17 个导出全覆盖） | 已实现 |
| `account-oauth` | `packages/account/*`、`app-core/lib/oauthLoginCards.ts`、`main/app/identity.ts`、`main/server/{connect,region}.ts` | 只允许 BYOK；无 OAuth 登录流程 | L0 特性 `account.oauth=false` + 必要处 L3 补丁 | 待实现（需要先确认启动门禁的最小落点） |
| `business-membership` | `account/business-membership.ts`、`renderer/components/BusinessMembershipRevokedDialog.vue` | 去掉企业成员状态与弹窗 | L0 + L1 | 待实现 |
| `telemetry` | `apps/desktop/src/main/diagnostics/telemetry*.ts`、`main/diagnostics/track.ts`（注意：`@moonshot-ai/kimi-telemetry` 这个包**只被 apps/kimi-code（CLI）用**） |   关掉产品遥测与崩溃上报（本地日志保留）。 | 先确定 desktop 的真实落点，再决定 L1（替换 sink）还是 L0 + L3 |   待实现。**已实测**：曾按 `@moonshot-ai/kimi-telemetry` 加 alias（stub 与 index 等面，stub-check 通过），但 `edition check-bundle` 报 “nothing replaced … (rule …)”，   即 desktop 的 bundle 里根本没有这条 import ⇒ 规则不会触发。已把那条死规则删掉（保留在历史里），   正确的落点是 desktop 自己的 `main/diagnostics`。这条也是 check-bundle 存在的理由：别名必须被证明生效。 |
| `feedback-survey` | `account/managed-feedback*.ts`、`renderer/components/feedback/` | 去掉反馈上传 | L0 + L1 | 待实现 |
| `auto-update-channel` | `apps/desktop/src/main/app/lifecycle.ts`（`initAutoUpdater` 调用点）、   `main/release/updater.ts`、生成的 `resources/app-update.yml`（实测：`provider: generic`、   `url: https://code.kimi.com/kimi-code/desktop/`、`channel: latest`） |   不从商业发布渠道自动更新。原因不是「少个功能」而是会被换掉：从那个渠道装上的是**官方版程序**，   社区包发布走本仓库的 GitHub Release。 | L0 `channels.autoUpdate=false` + L3（只在调用点判断，不在   `updater.ts` 里散开）；判断必须是 edition-aware：没有注入本版清单时保持上游行为   （`autoUpdateEnabled()@/companion/edition/index.ts`） |   已生效（补丁 `00-edition/0004-do-not-update-the-community-build-from-a-commercial-feed.patch`；   证据：`make build-app` 通过且 `edition check-bundle` 报告 2/2 条 alias 规则都生效；   运行时的「不会自动更新」要到真机复测才算观察过） |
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
