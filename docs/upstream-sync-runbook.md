# 同步上游（runbook）

上游 desktop 几乎每天出 canary tag。这个项目的日常只有一件事：**把 pin 往前移，并让工具告诉我们代价。**

## CI 双轨自动跟踪（当前生效）

仓库线上只保留**最新两份** GitHub Release，分别对应上游两条发布轨道各自的最新版本（不是按版本号大小或总发布时间挑两份——上游 canary 的基础版本/时间戳常常高于新出的正式版，混在一起排序会丢掉正式版或留两个预发布）：

| 轨道 | 匹配的上游 tag | 本仓库 Release tag 规则 | GitHub `prerelease` 标志 | Release 标题格式 |
| --- | --- | --- | --- | --- |
| 正式版 `stable` | `kimi-code-desktop@X.Y.Z`（严格三段纯数字版本，无后缀） | `win7-<上游版本>`（如 `win7-1.8.0`） | `false`（占 GitHub Latest 位） | `v<本仓库版本> (Kimi Code Desktop <上游版本>) [Stable]` |
| 预发布 `canary` | `kimi-code-desktop@X.Y.Z-canary.<时间戳>-<sha>` | `win7-<上游版本>` | `true` | 同上后缀 `[Canary]` |

规则与实现位置：

- **轨道配置**：`config/upstream-tracks.json`；纯分类/比较/Release tag 函数在 `tools/release/tracks.mjs`。分类只在各自轨道内部做，绝不跨轨道比版本号大小。
- **跟踪状态来源**：直接读 GitHub 上本仓库当前存在的非草稿 Release。某轨道目标最新 tag 对应的 `win7-...` Release 已存在、且带有 `state=uploaded` 的主安装包资产时，认为该轨道已是最新而跳过；若 Release 不存在或缺主安装包资产（比如发布中途失败、人工误删），下一轮门控会自动补建（自愈）。
- **失败暂停规则（沿用用户规则）**：每个轨道独立查上一次**真正执行过的** `track-<track>` job（忽略被 gate 跳过的 run，防止「跳过记 success → 隔小时重试」抖动）——若上一次 conclusion != success 且其 `head_sha` 等于当前仓库 HEAD（本仓库无新提交），只暂停该轨道（另一轨道不受影响）；本仓库有任何新提交后自动恢复。手动 `workflow_dispatch` 可勾选 `force=true` 强制重跑两条轨道的当前最新 tag。
- **触发频率**：`upstream-sync.yml` 每 20 分钟在 UTC 第 `7`、`27`、`47` 分跑 `gate`（避开 GitHub 定时器拥堵整点/半点/刻点；门控是 Ubuntu 十几秒级检查，轨道已最新时不构建，开销极小）。改成高频错峰是因为实测 2026-12-24 GitHub Actions 定时器曾连续约 7 小时未投递任何 `schedule` 事件（02:46 到 10:41 UTC 间零 cron 运行），单小时单点一旦漏投就会让预览版追新停滞数小时；每 20 分钟 3 个错峰点可降低单点漏投影响。仅在有轨道需要构建时展开矩阵 job（`max-parallel: 2`、`fail-fast: false`，一条轨道失败不取消另一轨道）；也支持 `workflow_dispatch` 与 `repository_dispatch`(`upstream-release`) 触发。
- **不来回改 main 的 pin**：`upstream.json` 仍是本仓库主开发 pin。轨道构建在临时 runner 上用 `node tools/cli.mjs upstream sync --ref "<tag>" --depth 2000 --write` 写 **runner 本地** `upstream.json`（`--depth 2000` 而非默认 `1`：3-way `git am` 回退需要历史 base blob，浅拉 1 个提交会导致有上下文漂移的补丁报 `does not apply`——此坑已在首轮 CI 实测抓出）（绝不 `git push` 回 `main`），随后 `work prepare` + 全量 `build dist` 全门禁。因此 `upstream.json` 不会被两条轨道每小时来回翻转而污染提交历史。
- **发布与按轨道清理**：构建全过后上传到 `matrix.release_tag`（`win7-...`），只挂主安装包（Git 与 PS 7.2 已内嵌）并刷新正文；随后运行 `node tools/cli.mjs release prune --mode tracks --tag "$TAG"`（`tools/release/prune.mjs`），只保留每个轨道最新一份、删掉旧同轨道 Release 和所有非轨道遗留 `v*` Release（草稿不动、git tag 保留不动），删后重新拉取 API 校验收敛。
- **其它 CI 也遵守同一轨道模型**：`ci.yml` 非 PR 的 `app` 发布、以及 `git-upstream-sync.yml` 发布，也都用 `node tools/cli.mjs release track-tag` 把产物发布到当前 `upstream.json` pin 所属轨道的 `win7-...` tag，并用 `--mode tracks` 清理——不会再冒出非轨道 `v*` Release 或自删刚发的 Release。
- **跨版本补丁/别名兼容**：同一套 `patches/series` 与 overlay 同时兼容正式版与预发布版；对「较新上游才出现的商业模块」用 `aliases.json` 里的 `optional: true` 规则（例如配额重置卡 `useQuotaResetCards` 与两个 `.vue`），插件、`check-stubs`、`check-bundle` 三处共享 `activeReplacementRules`：老 pin 没这文件就跳过，新 pin 有这文件就**必须替换成功**。

## 本地手动移动主 pin 的日常循环

```
make sync                    # 抓 upstream.json 里 pin 的 ref（走代理：make sync PROXY=http://127.0.0.1:7890）
make work && make check      # 当前 pin 下的完整自检
make bump-next               # 只验证：把 series 试到最新 tag，不落地
make bump-next APPLY=1       # 落地：移动 pin + 回写 patches/
make audit-baseline          # 只有当新商业面/新 Win7 风险被确认处理后，才更新基线
```

`bump` 的顺序是刻意的：**先按 series 顺序做真实的 `git am --3way` 试应用（在一次性临时 worktree 里，与 `work prepare` 完全同序），全部干净通过才移动 pin**。
如果某条补丁在顺序应用中失败，pin 不动，命令会直接列出失败补丁并返回非零退出码（本地 `bump` 不会落地；CI 轨道构建走另一套 runner 本地 pin 流程，失败按上述失败暂停规则处理）。
注意：`tools/patch/verify.mjs` 的 `make patch-verify` / `reports/patch-drift.json` 是「把每条补丁**单独**打在 base 上」的三态漂移参考（用于观察 context 漂移趋势），叠加修改同一文件的补丁单独测可能需要 3-way，因此 `bump` **不再用它阻断 pin 移动**；`bump --apply` 完成重 roll 后会刷新一份基于新 pin 的该报告供参考。

## 三态怎么读

| 状态 | 含义 | 处理 |
| --- | --- | --- |
| `exact` | 上游没碰这段上下文 | 什么都不做 |
| `3way`（drift） | 上游移动了位置/周围改了，能自动合 | `APPLY=1` 落地后 review 一遍 diff，让基线前移 |
| `conflict` | 需要人 | 按补丁里的 `Anchors:` 找到落点，在 work/ 里重做，`make reroll` |

实测（本机，2026-12-21，series 共 4 条）：

```
kimi-code-desktop@1.8.0-canary.20261221034113  → 4 exact
kimi-code-desktop@1.7.1                        → 4 exact
kimi-code-desktop@1.4.0                        → 4 need 3way, 0 conflict
```

跨了几个月、上游大量重构之后仍然是 0 冲突。这就是「落点选在扩展点而不是代码内部」的收益；
它不是免费的：每条补丁都必须回答「上游把这段搬走了会怎样」。

## 什么算「太多补丁」

`patch lint` 会按行数警告（>120 行）和拒绝（>400 行）。比数字更有用的信号是审计：

- 同一个信号出现 3 条以上 `00-edition` 补丁 → 说明这个能力应该改成 L0 特性或 L1 别名；
- 同一条补丁连续两次 bump 都 `conflict` → 落点选错了，去找上游的注册点（配置、factory、barrel），
  或者把它推成上游 PR（`Upstream: pending#…`）；
- `merged#…` 的补丁在下一个 pin 删除。series 应该随时间**变短**。

## 需要人工判断的时刻（不要自动化掉）

1. 上游新增了一个商业面（`make audit` 报红的新文件）：决定是 alias / flag / 不管（watch），并写进
   `docs/decommercialization.md` 的表。
2. 上游新增 native addon 或换了 msys2 版本：`win7 imports` / `audit --win7` 报红 → 先跑 `make gate`
   确认它是否真的破坏 Win7，再决定重链接还是 pin 旧版本。
3. 上游改动了守护对外契约的测试或快照：按上游 `AGENTS.md` 的要求，先在上游 issue 里确认，别在本地硬改。
