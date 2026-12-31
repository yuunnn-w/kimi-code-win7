# 去商业化

**产品定义**：Kimi Code Desktop 的完整 agent 能力 + 用户自己的模型凭据（BYOK，`config.toml` 的
`[providers.*]` / `api_key`）或用户主动选择的账号登录，去掉订阅/套餐/配额/升级推销、云端商业推送、
反馈上传和云远程控制隧道等商业面。兼容层与社区构建完全内置于安装包，与官方 desktop 完全分离。

判定标准只有一条：**一个功能是否因为「你买的是哪档订阅 / 商业运营策略」而限制或推销。**
改变 → 关闭或用 L1 stub 替换；不改变（属于通用 agent 能力或用户可自由选择的登录方式）→ 保留。

清单由 `config/edition-surface.json` + `make audit` 生成。当前 12 个信号（上游 pin 见
`config/upstream.json`），各信号命中的文件数与命中次数以 `reports/edition-surface.json` 的
`totals` 字段为准（它们会随上游与补丁移动，不是稳定标识）。稳定标识是**信号集合**：任何一次 re-pin
或补丁改动让这张表出现新信号或新文件，`make check` 会红并要求维护者先决策再 `--update-baseline`。

当前状态汇总：**9 项 `implemented`（已生效）、3 项 `unchanged`（有意保留）、0 项 `declared`（未接线）**。
`tools/audit/surface.mjs` 会校验每个 `implemented` 声明都有真实的 alias / patch / feature 机制背书，否则构建失败。

| 信号 | 上游位置（实测） | 决定 | 机制 | 状态 |
| --- | --- | --- | --- | --- |
| `upgrade-prompts` | `upgrade.ts`（`<=1.8.x`：`packages/app-core/src/lib/`；`1.9.0+` 内联进 `apps/desktop/src/renderer/core/lib/`）、`PlanUpgradeCard.vue`（`<=1.8.x`：`packages/app-components/src/settings/`；`23f733c+`：`apps/desktop/src/renderer/features/settings/`）、`App.vue` 接线 | 去掉升级/定价入口与区域探测；不显示「Free plan / Upgrade now」设置卡片 | L1 别名 → `stubs/upgrade.ts`（新旧路径两条 `optional` 规则）+ `stubs/PlanUpgradeCard.ts`（新旧路径两条 `optional` 规则，渲染空） | 已生效 |
| `plan-usage-quota` | `planUsage.ts`（路径同上两种布局）、`PlanUsageCard.vue`（全版本同一路径）、`UserMenu.vue` | 不显示套餐/配额/价格 | L1 别名 → `stubs/planUsage.ts`（新旧路径两条 `optional` 规则）+ `stubs/PlanUsageCard.ts`（非 `optional`，渲染空并保留 `reload()`/`isFreeAccountError` 惰性契约） | 已生效 |
| `account-oauth` | `packages/account/*`、`app-core/lib/oauthLoginCards.ts`、`main/server/{connect,region}.ts` | **保留账号 OAuth 登录能力**（用户可选；BYOK 无需登录，两条路都能用） | `edition.json` `features['account.oauth']=true`，不替换 account barrel | 保留（`unchanged` / `watch`） |
| `business-membership` | `renderer/components/BusinessMembershipRevokedDialog.vue`（挂载于 `App.vue`）、`app-client/stores/auth.ts`（`1.9.0+`：`renderer/client/stores/auth.ts`）的 `handleBusinessMembershipRevoked` | 精准屏蔽「商业会员资格被撤销」弹窗，**且防止静默强制注销**；保留账号 OAuth 登录；**不动** `packages/account` 的 OAuth/错误码语义 | L1 别名 → `stubs/BusinessMembershipRevokedDialog.ts`（不渲染）+ 纯 TS 小补丁 `00-edition/0005`（`feature('account.businessMembership')` 为 false 时 `handleBusinessMembershipRevoked` 直接返回、`onMainNotice` 不再走弹窗提前 return 而落入普通警告提示；函数入口守卫同时覆盖 1.9.0/1.10.0 新增的 `settleMainTurnEnd` 与辅助会话 hook 调用点；上游该函数会调用 `api.logout` 并 `resetAuth`，只隐藏弹窗会把用户静默登出）。依赖登记在 `00-edition/0001` 的根 `package.json` | 已生效（`check-bundle` + `package-check` 断言 renderer 无 `membership-revoked-dialog`） |
| `desktop-announcement` | `apps/desktop/src/renderer/composables/useDesktopAnnouncement.ts` | 不拉取、不展示云端运营/商业推送弹窗 | L1 别名 → `stubs/useDesktopAnnouncement.ts`（`current=null`、`evaluate()=false`） | 已生效（`check-bundle` 证明） |
| `telemetry` | `apps/desktop/src/main/diagnostics/telemetry.ts`、`packages/kap-server/src/services/telemetry.ts`、以及 `1b73a93+` 新增的 `apps/desktop/src/engine/telemetry.ts`（`wireEngineTelemetry`） | 关掉产品遥测上传；本地日志/诊断保留 | L1 别名（`engine/telemetry.ts` 为 `optional` 按文件存在激活）：返回 `null` / `{}` 上游关闭形状，`isServerTelemetryDisabled()` 联动关闭 `session-rating` 评分调研记账；双模块同时替换使 `createCloudAppender` 不进入主进程 bundle（含引擎重启与 utility 进程路径） | 已生效（`check-bundle` + `package-check` 断言 `telemetry wired (cloud appender)` 与 `startPeriodicFlush` 不在 asar 中） |
| `feedback-survey` | 反馈网络客户端（`<=1.8.x`：`packages/account/src/managed-feedback{,-upload}.ts`；`1.9.0+`：`packages/agent-core-v2/src/features/feedback/{feedbackClient,feedbackUploadClient}.ts`）、`renderer/components/feedback/GlobalFeedbackDialog.vue` | 关闭反馈正文/截图/会话附件上传与全局反馈弹窗 | L1 别名：每次构建激活当前布局的两个网络 leaf 模块（4 条 `optional` 路径规则）+ `GlobalFeedbackDialog.vue` 不渲染。所有请求函数直接返回上游错误分支形状 `{ kind: 'error', message }`（**不调用 `fetch()`**，同时覆盖 `kap-server` 与 `agent-core-v2` 的 feedbackService；presign 失败拿不到预签名 URL，附件字节上传被物理阻断） | 已生效（`check-stubs` 导出面一致 + `check-bundle` 逐条证明替换在构建中触发）。注：`survey-controller` 属于 CLI TUI（`apps/kimi-code`），不在桌面 bundle 内；会话评分调研已由 telemetry stub 的 `isServerTelemetryDisabled()` 门禁关闭 |
| `auto-update-channel` | `main/release/updater.ts`（`initAutoUpdater`/`requestUpdateCheck` 等）、`resources/app-update.yml` | 不从商业发布渠道自动更新（避免被替换为官方版程序） | **L1 整模块替换** `main/release/updater.ts` → `stubs/updater.ts`（非 optional，全版本导出面一致；`initAutoUpdater` 等全部惰性、不引入 `electron-updater`，不依赖 `lifecycle.ts` 行上下文）+ `20-build/0006`（`publish: null`） | 已生效（`check-stubs` + `check-bundle` 证明替换触发；无 `app-update.yml`，`package-check` 断言）。旧行补丁 `00-edition/0004` 已退役（上游在 `be117e0` 于 `initAutoUpdater` 旁新增无关 import 导致行上下文失效） |
| `remote-control` | `packages/remote-control/src/{manager,device-client}.ts`、`renderer/lib/settingsTabs.ts` | 关闭云端远程控制隧道、云 relay 设备 API 与设置页入口；本地会话与本地 kap-server 路由不受影响 | L1 别名 ×3：`manager.ts`（leaf，非 barrel）→ 恒定 `{ enabled:false, state:'off' }` 的 manager（从不创建 actor、从不连 `code-rc.kimi.com`）；`device-client.ts`（leaf）→ `listDevices()` 本地返回 `{ devices: [] }`、变更操作抛 `RemoteControlDeviceClientError`（由路由 `handleDeviceRoute` 捕获为干净错误包络，零网络）；`settingsTabs.ts` → `SETTINGS_TABS`、`visibleSettingsTabs`、`SETTINGS_NAV_GROUPS`、`visibleSettingsNavGroups` 全部去掉 `remoteControl` 项（保留 `SettingsTab` 联合类型；同时兼容 1.8.x 的平铺列表与 1.9.0-canary 起的分组导航，旧版 2 参数调用保持 `pluginsUnsupported` 语义）。`REMOTE_CONTROL_ACCESS_HEADER` 与本地锁检查函数保留原样 | 已生效（`check-stubs` + `check-bundle` 证明） |
| `managed-catalog` | `account/{custom-registry,refreshProviderModels}.ts`、`app-core/lib/providerPresets.ts` | **保留**：模型目录能力，BYOK 也用它 | watch | 保留（`unchanged`） |
| `marketplace` | `apps/kimi-code/src/utils/plugin-marketplace.ts` 等 | **保留**：插件/技能安装是通用功能，不是订阅 | watch | 保留（`unchanged`） |
| `commercial-branding` | `shared/identity.ts`、`main/app/deep-link.ts`、electron-builder `productName`/`appId`/`nsis.guid`/`protocols` | 与官方 desktop **完全分开**：`KimiCodeCommunity` 可执行文件名与安装目录、独立 AppUserModelID、`userData`、引擎主目录 `.kimi-code-community`、独立 URL scheme 与 NSIS GUID | L0 identity（裸 `__KIMI_EDITION__` 内联）+ 补丁 `00-edition/0003` + `win7-bootstrap.cjs`（main `banner` 首行加载） | 已生效（`package-check` 的 `mustRequireFirstInArchive` 与 `mustContain` 断言） |

## 一次「配置写了但运行时没生效」的教训（2026-12-22，详见 ADR-0009）

`editionDefines()` 与 `tsdown`/`vite` 的 `define` 接线一直是好的，`edition check-bundle` 与 `package-check` 的 L1 别名指纹检查
也一直是绿的 —— 但 L1 别名不依赖 `__KIMI_EDITION__`，而读 L0 的 `edition()` 当时写的是 `globalThis.__KIMI_EDITION__`。
rolldown/vite 的 `define` 只替换裸标识符，于是打包产物里 `edition()` 永远返回上游 `FALLBACK`：
`features` 是 `{}`，`identity()` 是上游 `kimi-code-desktop` / `~/.kimi-code` / 默认 userData，而且 `autoUpdateEnabled()`
因 `FALLBACK.id === 'unspecified'` 返回 `true`（当时 `00-edition/0004` 的行级更新门禁形同虚设，现已退役并改为 `updater.ts` L1 stub，详见上表）。

修法与防再犯：`edition()` 改读裸 `__KIMI_EDITION__`（`typeof` 保护无 define 环境）；`package-check` 新增 `mustContain`
断言主进程非 bootstrap 代码与 renderer 代码里都真的内联了 `.kimi-code-community` 与 Win7 开关字符串。

## 实现时的纪律

1. **优先整体替换模块**（L1），不要在上游组件里插 `v-if`：上游重写该组件内部时别名仍然有效。
2. **stub 必须与上游导出面一致**：`make stub-check` 比对导出名。注意它的正则只识别 `export function|const|...`
   和 `export { ... }`，**不展开 `export *`**：因此 `packages/remote-control/src/index.ts` 这类 `export *` barrel
   不要整文件替换（stub-check 会误判 0 个导出而通过、运行时却缺导出），要替换它的具体叶子模块
   （`manager.ts`、`device-client.ts`、`managed-feedback.ts`、`managed-feedback-upload.ts`）。
   两个 `.vue` 文件只有默认导出，stub 用 `export default defineComponent(...)` 并设 `inheritAttrs: false` 防止透传属性告警。
3. **每条别名规则都必须证明自己生效了**：`dist/edition-applied.json` 记录哪个上游模块被哪条 import 替换，
   `make check-bundle` 要求 `aliases.json` 里每条规则都在真实构建中触发过。别被「只被 CLI 引用的包」骗了
   （历史教训：`@moonshot-ai/kimi-telemetry` 与 `survey-controller` 都不在桌面 bundle 里）。
4. **stub 用结构类型，不 import 上游类型**：上游类型形状变化不会让社区版编译失败。
5. **L0 值在代码里必须读裸标识符**：`globalThis.__KIMI_*__` 不会被 `define` 替换。
6. **不伪造协议 schema**：`/api/v1/meta` 的 `capabilities.feedback` 在 `rest-meta.ts` 里是 `z.literal(true).optional()`，
   写 `false` 会触发服务端 zod 响应校验失败。反馈关闭放在真正的网络出口 leaf 模块与弹窗组件上，不动协议 schema。
