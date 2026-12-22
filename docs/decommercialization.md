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
| `desktop-announcement` | `apps/desktop/src/renderer/composables/useDesktopAnnouncement.ts`（上游 `f36086c` 新增：经 `getResourceConfigItem('desktop_announcement', …)` 拉云端运营公告与媒体 URL、`link` 按钮外链跳转、埋点事件，并经 `useStartupPopup` 启动弹窗） | 不拉取、不展示云端运营/商业推送弹窗，不发相关埋点 | L1 别名 → `companion/build/stubs/useDesktopAnnouncement.ts`（`current=null`、`evaluate()=false`，启动弹窗协调器跳过该候选） | 已生效（`check-stubs` 导出面 2/2、`check-bundle` 确认 App.vue 对该模块的引用被替换为 stub（`dist/edition-applied.json` 记录）；特性矩阵 `marketing.announcements=false`） |
| `telemetry` | `apps/desktop/src/main/diagnostics/telemetry.ts`（desktop 主进程）、`packages/kap-server/src/services/telemetry.ts`（内嵌 server 的第二条 cloud appender）、`main/diagnostics/crash-reporter.ts` |   关掉产品遥测上传；本地日志/诊断保留。 | L1 别名 ×2 |   **已生效（构建证明）**。两条 alias：desktop 的 `wireDesktopTelemetry` 返回 `null`（上游「用户关掉遥测」的同一形状，调用方无需改动，`startDesktopSystemMetrics` 也随之不启动）；kap-server 的 `initializeServerTelemetry` 返回 `{}`、`isServerTelemetryDisabled()` 由版本判定（它另一个消费者是 `services/sessionRating.ts` → `packages/product/src/session-rating`：`common/gates.ts` 直接返回 `telemetry-disabled`，`node/ledger.ts` 停止记账）。`telemetry.crash` 不需要机制：上游 `crash-reporter.ts` 本来就是 `uploadToServer:false`。证明链：`edition check-bundle` 5 条规则 0 条未触发（含这两条，reporter 指明请求方）→ `package check` 读 `resources/app.asar` 里 29 个 `out/*.cjs`，`telemetry wired (cloud appender)` 与 `startPeriodicFlush` 均不存在。历史教训（保留）：曾按 `@moonshot-ai/kimi-telemetry` 加 alias，stub-check 通过但 check-bundle 报 “nothing replaced”，因为那个包只被 CLI 用；只做第一别名也不够——同一次构建的 grep 暴露了 kap-server 那条上传路径。 |
| `feedback-survey` | `account/managed-feedback*.ts`、`renderer/components/feedback/` | 去掉反馈上传 | L0 + L1 | 待实现 |
| `auto-update-channel` | `apps/desktop/src/main/app/lifecycle.ts`（`initAutoUpdater` 调用点）、   `main/release/updater.ts`、生成的 `resources/app-update.yml`（实测：`provider: generic`、   `url: https://code.kimi.com/kimi-code/desktop/`、`channel: latest`） |   不从商业发布渠道自动更新。原因不是「少个功能」而是会被换掉：从那个渠道装上的是**官方版程序**，   社区包发布走本仓库的 GitHub Release。 | L0 `channels.autoUpdate=false` + L3（只在调用点判断，不在   `updater.ts` 里散开）；判断必须是 edition-aware：没有注入本版清单时保持上游行为   （`autoUpdateEnabled()@/companion/edition/index.ts`） |   已生效（补丁 `00-edition/0004-do-not-update-the-community-build-from-a-commercial-feed.patch`；   证据：`make build-app` 通过且 `edition check-bundle` 报告全部 alias 规则生效；   真机运行日志无更新源轮询，且打包产物不含 `app-update.yml`（`package-check` 断言）） |
| `remote-control` | `packages/remote-control`、`app-core/lib/rcDevices*.ts` | 云端远程控制设备功能关闭（本地会话不受影响） | L0 | 待实现 |
| `managed-catalog` | `account/{custom-registry,refreshProviderModels}.ts`、`app-core/lib/providerPresets.ts` | **保留**：这是模型目录能力，不是账户能力；BYOK 也用它 | watch | 不改动 |
| `marketplace` | `apps/kimi-code/src/utils/plugin-marketplace.ts` 等 | **保留**：插件/技能安装是功能，不是订阅 | watch | 不改动 |
| `commercial-branding` | `shared/identity.ts`、`main/app/deep-link.ts`、electron-builder 的 `productName`/`appId`/`nsis.guid`/`protocols`、主进程启动首行 | 与官方 desktop **完全分开**：产品名、可执行文件名、AppUserModelID、`userData`、引擎主目录（`KIMI_CODE_HOME`）、URL scheme、卸载条目 GUID；去掉定价链接 | L0 identity（裸 `__KIMI_EDITION__` 内联）+ L3（`00-edition/0003`）+ `companion/build` 生成的 `win7-bootstrap.cjs` 经 main `banner` 首行加载 | 构建产物断言已生效（`package-check` 的 `mustRequireFirstInArchive` 与 `mustContain` 证明 `main.cjs` 第一个本地 require 是 `win7-bootstrap.cjs` 且主进程/renderer 都内联了社区身份；真机「不写官方目录」以最新 `win7-hostprobe` 报告为准，见 ADR-0007/0009） |

## 一次「配置写了但运行时没生效」的教训（2026-12-22，详见 ADR-0009）

`editionDefines()` 与 `tsdown`/`vite` 的 `define` 接线一直是好的，`edition check-bundle` 与 `package-check` 的 L1 别名指纹检查
也一直是绿的 —— 但 L1 别名不依赖 `__KIMI_EDITION__`，而读 L0 的 `edition()` 当时写的是 `globalThis.__KIMI_EDITION__`。
rolldown/vite 的 `define` 只替换裸标识符，于是打包产物里 `edition()` 永远返回上游 `FALLBACK`：
`features` 是 `{}`，`identity()` 是上游 `kimi-code-desktop` / `~/.kimi-code` / 默认 userData，而且 `autoUpdateEnabled()`
因 `FALLBACK.id === 'unspecified'` 返回 `true` —— 表格里 `auto-update-channel` 曾写的「已生效（补丁 `00-edition/0004`）」
在当时**只有一半成立**：`publish: null` / 无 `app-update.yml` 有效，而补丁里的运行时 `autoUpdateEnabled()` 判断实际放行了上游逻辑。

修法与防再犯：`edition()` 改读裸 `__KIMI_EDITION__`（`typeof` 保护无 define 环境）；`package-check` 新增 `mustContain`
断言主进程非 bootstrap 代码与 renderer 代码里都真的内联了 `.kimi-code-community` 与 Win7 开关字符串。
真机上「不轮询商业更新渠道」仍需以应用实际启动并走完启动流程后的网络/日志观察为准（见下方真机验证记录），不靠纸面推断。

## 实现时的三条纪律

1. **优先整体替换模块**（L1），不要在上游组件里插 `v-if`：上游重写该组件内部时别名仍然有效。
2. **stub 必须与上游导出面一致**：`make stub-check` 比对导出名。app-core 通过 barrel 再导出这些模块，
   少一个名字会在很远的位置报错，所以这条是硬门禁。
3. **每条别名规则都必须证明自己生效了**：插件在打包时写出替换清单（`dist/edition-applied.json`：
   哪个上游模块、被哪条 import 请求、在哪个 build 里），`make check-bundle` 要求 `aliases.json` 里
   每条规则都出现在清单里。规则不再生效（上游挪了文件、改了引用方式、构建配置没加载插件）会在这里红，
   而不是让商业面悄悄回到产品里。字符串指纹式的检查试过，结论是不可靠：**作为发现手段**不可靠——
   `limit5h`、`www.kimi.ai` 这类串同样出现在 API schema 与站点配置里，命中的不是被替换的模块
   （今天的实测正是这样：`limit5h` 在主进程里仍然存在，来自我们没有替换的包）。
   但**作为回归断言**可用，前提是先在一次通过全部门禁的构建上测出该串确实消失、且它是被替换模块独有的
   （日志文本与属性名不会被 minify 改掉，例如 `telemetry wired (cloud appender)`、`startPeriodicFlush`）。
   这类断言放在 `config/package-assertions.json`，由 `make package-check` 读**发布物本身**（asar 与
   `resources/desktop-dist`），不是读构建目录。
4. **stub 用结构类型，不 import 上游类型**：上游的 `ManagedQuota` 形状变化不会让社区版编译失败。
5. **L0 值在代码里必须读裸标识符**：`globalThis.__KIMI_*__` 不会被 `define` 替换（见上一节）；改完 L0 接线后看 `package-check`
   的 `mustContain` 在发布物里的结果，不要只看 `tsdown.config.ts` 里有没有写 `...editionDefines()`。

## 剩下四面：落点测绘（**只是测绘，不是已完成**）

方法先固定：`node tools/cli.mjs audit --edition --report-only` 写 `reports/edition-surface.json`，
按 signal 把命中文件归因到目录。别把命中数抄进任何文档（同一次构建在不同机器上是 249/251 个 PE 这种量级的差别），
权威值永远是那份 JSON。这一步存在的理由：上次按包名 `@moonshot-ai/kimi-telemetry` 加别名，stub 面校验通过，
但真实构建里没有任何 import 走它——那个包只被 CLI 用。**先测绘，再动手。**

- `account-oauth`：`apps/desktop` 只有 5 处命中，全是 `client.getOAuthRegion()`，而那条已经被 `upgrade` 别名覆盖了。
  真正的 OAuth 会话在 `packages/account` 与 `agent-core-v2`：它是**登录与取 access token 的机制**，不是商业界面。
  所以 desktop 上没有可替换的「商业账号 UI」；要关的是订阅/套餐语义（已关）。如果本版连 Kimi 账号登录也要去掉，
  少的是「不用自己配 provider 就能用」这条能力——那是产品决定，不该由补丁替用户做。当前状态：declared。
- `business-membership`：命中集中在 `apps/vscode`、`apps/kimi-code`、`packages/account`；`apps/desktop` 只有 5 处，
  即 `components/BusinessMembershipRevokedDialog.vue` 与 App.vue 挂载它的地方。可做的机制是 L1 替换那个 .vue
  （保持 props/emits 面一致），它就不出现；**不动** `packages/account`——那是服务端错误语义（API 返回里就有），
  替换它等于伪造协议。当前状态：declared。
- `feedback-survey`：renderer 侧是一族组件（`components/feedback/{GlobalFeedbackDialog,TurnFeedback*,FeedbackGuideLink}.vue`、
  `composables/useDesktopFeedback.ts`、App.vue 里的菜单项）。可见性其实**已经由数据决定**：`hostsStore().supportsFeedback(host)`。
  真正的上传在 `packages/account/src/managed-feedback-upload.ts`，只被 `packages/account/src/index.ts` 的 barrel 引用。
  `main/server/feedback-proxy.ts` 只是 PAC 代理解析，不是开关（查过，别再试这条）。
  结论：只替换 leaf 模块会留下「按了没反应」的按钮；要做对，得让本地 host 不宣告这个能力。当前状态：declared。
- `remote-control`：入口是 `apps/desktop/src/renderer/lib/settingsTabs.ts`（纯数据模块：`SETTINGS_TABS` +
  `visibleSettingsTabs()`），这是干净的 L1 目标。relay 地址来自账号配置
  （`packages/remote-control/src/remote-control.ts` 里 `resolveRemoteControlRelayOrigin(process.env, auth.relayOrigin)`），
  没有该服务就不成立；默认是关的（`main/app/ui-state.ts`：`restoreEnabled: state.remoteControlRestoreEnabled === true`，
  缺省 false）。但只去掉入口会把 mobile 那组组件留在 bundle 里，不叫关完。当前状态：declared。

## 尚未做的判断（需要你确认）

- 品牌：产物仍叫 “Kimi Code”（只改数据目录与 AppUserModelID），还是改名？现在 `edition.json`
  里 `displayName: "Kimi Code"`、`productName: KimiCodeCommunity`，改名只需要动这一处。
- 上游内置的默认模型目录（models.dev / managed catalog）是否保留联网拉取。当前视为功能保留。
