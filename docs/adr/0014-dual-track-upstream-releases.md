# ADR-0014：双轨上游发布与「各轨道最新一份」的 Release 保留

日期：2026-12-23
状态：已接受

## 背景

上游 Kimi Code Desktop 同时发布两类 tag（本仓库实测 `git ls-remote`）：

- **正式版**：`kimi-code-desktop@1.8.0`（严格 `X.Y.Z`）；
- **预发布 canary**：`kimi-code-desktop@1.8.0-canary.20261223053650-fba9543` 等。

用户指出：预发布版本号/时间线常常高于正式版，并且**新正式版发布时，其版本号通常低于当前最新的预发布版本**。因此：

1. 单一 `pin` 加「比当前 pin 新才跑」的版本比较，会把版本号不占优的新正式版漏掉，或只跟 canary。
2. Release 保留若按「发布时间最新两份」或「版本号最大两份」排序，在两条轨道交替发布时会留下两份预发布、丢掉正式版，或只剩一份（原先把所有构建都覆盖到同一个 `v<package.json version>` Release tag 上，根本没有两份 Release 并存）。
3. 旧 `upstream-sync.yml` 只自动开 `bump/*` PR 且不自动合并；`GITHUB_TOKEN` 创建的 PR 又不会触发 `ci.yml` 的 `pull_request` 事件，闭环卡在人工合并。

## 决策

### 1. 两条轨道各自找最新，绝不跨轨道比大小

- 轨道配置在 `config/upstream-tracks.json`：`stable` 匹配严格 `X.Y.Z` 无后缀 tag，`canary` 匹配含 `-canary.` 的预发布 tag（分类与比较纯函数在 `tools/release/tracks.mjs`）。
- 在各自轨道内部用数值 base + canary 时间戳比较取最新 tag；两个轨道永远独立，不拿 canary 的版本号压正式版。

### 2. 跟踪状态以 GitHub Release 实况为准（自描述、自愈）

- 每条轨道对应的 GitHub Release tag 为 `win7-<上游版本字符串>`（如 `win7-1.8.0` 和 `win7-1.8.0-canary.20261223053650-fba9543`）；标题分别为 `v<本仓库版本> (Kimi Code Desktop <上游版本>) [Stable]`（`prerelease: false`）与 `... [Canary]`（`prerelease: true`）。tag 字符串本身就标明轨道与上游版本，不需要额外数据库或把临时状态写进 `upstream.json`。
- 门控（`tools/ci/upstream-tracks-gate.mjs`）判定某轨道需要构建的条件：该轨道最新 tag 对应的 `win7-...` Release 尚未作为非草稿 Release 存在，或存在但其中没有 `state=uploaded` 的主安装包资产（发布中途失败或人工删除后的自愈）。

### 3. 失败暂停按轨道独立执行

- 保留用户规则「上次失败且至今本仓库没有新提交就不跑」，精确到每条轨道：查 `upstream-sync.yml` 最近完成 run 中名为 `track-<id>` 的实际执行 job（跳过 `conclusion == skipped` 的 job/run，避免「跳过记 success」假重置——与 `git-upstream-gate` 同一经验），若 `conclusion != 'success'` 且 `run.head_sha == 当前 HEAD`，只跳过该轨道；另一轨道照常。
- 手动 `workflow_dispatch` 提供 `force=true` 布尔输入允许人工强制重跑（覆盖失败暂停与已发布跳过）。
- gate 脚本自身网络/API 异常时让 `gate` job 失败、`matrix=[]` 不启动构建，不计入 `track-*` 构建失败历史（临时网络抖动不应锁死轨道）。

### 4. runner 本地 pin，不回推改 `main` 的 `upstream.json`

- `upstream.json` 的 `tracking.pin` 继续作为主工作树与开发 `work/` 的 pin。
- 轨道矩阵 job 在各自临时 runner 上执行 `node tools/cli.mjs upstream sync --ref "${{ matrix.tag }}" --write` 只写本地 `upstream.json`（commit 与 pin 指向该轨道目标 tag），再 `work prepare` 与完整 `build dist`。
- 因为不 `git push` 回 `main`，避免了「stable 构建改一次 pin、canary 构建又改回」造成的每小时提交抖动；且 `buildVersions()`、`electron-builder.config.cjs`、`release prepare` 本来就读 `upstream.json`，产物文件名、`DisplayVersion` 和正文上游版本全部自动一致，无需给工具链新增一堆 override 参数。
- 不做逐上游 pin 的补丁 `reroll` 提交：实测同一套 19 条补丁在上游 `1.8.0`（commit `5ee2c92`）与最新 canary（commit `fba9543`）上都能 19/19 顺序 `git am --3way` 干净应用；补丁上下文统一保持在主 pin 上更可维护。

### 5. 所有发布路径统一发轨道 Release，清理统一用轨道模式

- 轨道 Release 只挂主安装包资产（Git 与 PowerShell 7.2 均已内嵌其中），不再单独上传独立 Git 安装包。
- `release prune --mode tracks`（纯函数 `selectTrackReleasesToPrune`）只保留每个轨道最新一份非草稿 Release；轨道内新旧**按上游 tag 的版本号/canary 时间戳比较**，而不是按 `published_at` 或任务完成先后（避免旧上游构建晚完成反而顶掉最新上游版本）；其它非轨道 `v*` 遗留 Release 一并删除；草稿不动、git tag 保留不动。删除基于快照 ID 列表（快照后新创建的 Release 不在删除列表中），并容忍并发 404，因此两个矩阵 job 并发清理是安全的，最终收敛到 `{最新 Stable, 最新 Canary}` 两份。
- `ci.yml`（非 PR `[build-app]` / `upstream: pin` / 手动构建）与 `git-upstream-sync.yml` 也统一用 `release track-tag`（当前 `upstream.json` pin 对应轨道 tag）上传并用 `--mode tracks` 清理，杜绝再产生会被立刻清掉的非轨道 `v*` Release 或误删自身。
- `upload.mjs` 的 `ensureRelease` 支持 `--tag` 并把 `prerelease` 纳入 PATCH 同步，保证已有轨道 Release 的 `prerelease` 标志始终正确。

### 6. 跨版本商业模块用 `optional: true` L1 规则

- 上游在 `1.8.0` / 新 canary 引入配额重置卡模块（`planUsage.ts` 5 个新导出、`useQuotaResetCards.ts`、两个 `.vue`），而当前主 pin `f36086c` 没有这些文件；无条件新增别名会让 `check-stubs` 在老 pin 报「文件不存在」，不补导出则在新 pin 报「stub 缺导出」。
- `aliases.json` 支持 `optional: true`：插件、`check-stubs`、`check-bundle` 三处统一通过 `activeReplacementRules` 过滤（判断 `rule.upstreamPath` 是否存在于 `work/` 树）。老 pin 上 12 条规则生效、3 条 optional 跳过；新 pin 上 15 条全部生效且 `check-bundle` 要求 15/15 实际替换触发。
- `stubs/planUsage.ts` 额外补齐 5 个惰性 helper 导出（`check-stubs` 允许额外导出），3 个新 stub 完全零网络请求、不渲染，并在 `package-assertions.json` 用 `noStringsIn` 检查配额重置卡独有 CSS 标识 `qr-sec-count` 不出现在渲染产物中（该标识只存在于被替换的 `.vue` 文件里，老 pin 本来就无此字符串）。

## 后果

- 上游正式版出新版或 canary 出新版时，只触发对应轨道的重建与发布，保留页面上始终是「上游最新正式版构建 + 上游最新预发布构建」两份。
- 不需要人工合并 `bump` PR，不会因两条轨道版本号交叉而漏跟正式版。
- 同一套补丁与 stub 在多个上游版本上同时成立；上游以后再把配额重置卡模块删掉时，optional 规则自动回退而不破坏老 pin 构建。
