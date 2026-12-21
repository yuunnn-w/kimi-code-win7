# ADR-0001: 用补丁 series，而不是维护一个 fork

状态：已采纳（2026-12-21）

## 背景

需要长期跟随一个每天发布、单体仓库、代码量很大的上游（`MoonshotAI/kimi-code`）。
两种常见做法：维护自己的 fork（merge 上游），或者维护「上游 pin + 补丁集」（Gentoo/Nix/Qt 风格）。

## 决策

采用 **pin + 可重放补丁 series**：`upstream.json` 钉一个 tag，`patches/series` 用
`git am --3way` 重放，`work/` 是一次性产物。上游代码永远不进本仓库的 git 历史。

## 为什么不是 fork

- fork 把「我们的改动」溶解进 merge 历史，无法回答「相对这个 tag 我们改了什么」；
- re-pin 到任意 tag（回滚、验证某个上游修复是否够用）在 fork 模型里是一次危险 merge；
- 补丁文件本身就是文档：每条带 `Upstream:`（是否已推上游）与 `Anchors:`，series 应当随时间变短；
- 三态验证（exact / 3way / conflict）能给出「这次同步的代价」这个可度量指标，fork 模型没有。

## 代价

- 需要工具链（`tools/`），且必须严格执行补丁契约，否则 series 会退化成不可读的 diff 堆；
- 上游必须提供可挂载的扩展点（实测有：`pnpm-workspace.yaml`、`tsdown.config.ts`、
  `vite.renderer.config.ts` 的 plugins/define、`electron-builder.config.cjs`），
  这些正好是 L3 补丁允许碰的地方；
- 工作树是生成的，改代码要在 `work/` 里做然后 `make reroll`。

## 验证

跨 1.7.1 / 1.4.0 两个较远的 tag：4 条补丁 0 冲突（见 `docs/upstream-sync-runbook.md`）。
