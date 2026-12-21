# 补丁契约（patches/）

这个目录是本仓库唯一允许改动上游源码的地方。上游 desktop 几乎每天出 canary，
所以规则的重点不是「怎么写补丁」，而是「上游变了之后补丁怎么还能落下来」。

## 顺序与命名

- `series` 是唯一的顺序来源；一行一个补丁路径，`!` 开头表示保留但不应用。
- 文件名：`<topic>/<NNNN>-<kebab-slug>.patch`，编号在每个 topic 内自增，不复用已删除的编号。
- Subject 必须是 `<topic>/<NNNN>: <祈使句>`，`tools/patch/reroll.mjs` 会据此校验并回写文件名。

Topic 集合（与 `tools/lib/patchset.mjs` 一致）：

| topic | 用途 |
| --- | --- |
| `00-edition` | 去除商业面（账户、套餐、配额、升级、反馈、遥测、自动更新） |
| `10-win7` | 让程序在 Windows 7 上运行并正确降级 |
| `20-build` | 打包、原生工具链、安装包 |
| `30-runtime` | 与版本/平台都无关的行为改动 |
| `90-hold` | 只为溯源保留的临时 workaround（默认禁用） |

## 每个补丁必须带的 trailer

```
Upstream: not-required | proposed | pending#1234 | merged#1234 | declined | reverted
Topic: 00-edition
Risk: low | medium | high
Verified: 2026-12-21 9d2c7ea
Anchors: apps/desktop/src/main/app/index.ts#app.setName
```

- `Upstream:` 是**晋升通道**：一个通用修复的理想终态是 `merged#…`，然后这条补丁从 series 里删掉。
- `Verified:` 说明这条补丁在哪次 re-pin 里被人工/工具确认过；`make bump` 会自动更新。
- `Anchors:` 用「函数名/配置键」而不是行号描述落点，冲突时人一眼能看懂要找什么。

## 硬性约束（`make check` 会拦）

1. 补丁不得创建 `companion/` 下的文件——新增文件属于 `overlay/`。
2. 单条补丁改动超过 ~120 行会被标记为需要拆分；超过 400 行不允许进入 series。
3. 不得改 `pnpm-lock.yaml`；依赖变化通过 workspace 的 `overrides` / `patchedDependencies` 表达。
4. 不得修改上游守护对外契约的测试与快照（上游 `AGENTS.md` 的要求），确实需要时走 `Upstream: pending#…` 并先取得上游维护者确认。
5. 提交不带共同作者署名（同上），生成物里的提交身份固定（`docs/adr/0006-adherence-to-upstream-agents-rules.md`）。

## 生成方式

补丁是**产物**，不是手写文件。正确流程：

```
make work                 # 生成 work/（pin + overlay + series）
# 在 work/ 里改代码
git -C work add -A && git -C work commit   # subject 用 <topic>/<NNNN>: …
make reroll               # 回写 patches/
make work && make check   # 重新从干净状态验证
```

三条会踩到的坑（都是实际踩过的）：

- **先登记再生成**：`make reroll` 写的补丁数量必须等于 `patches/series` 的条目数。要新增一条补丁，先把文件名写进
  `patches/series`（放末尾或按锚点需要的位置），再 reroll——否则它只会报错并拒绝写出。
- **`git -C work commit` 需要 `--no-verify`**：上游的 husky 预提交钩子跑 `scripts/check-comments.mjs`（禁止 JS/TS 注释），
  会把我们必要的说明判为违规；而正常应用补丁走 `git am`，不触发钩子。也就是说这条不对称只影响手工提交。
- **别把没回写的改动留在 `work/` 里**：`work prepare` / `make work` 会重建 `work/`，未变成补丁文件的提交会丢。
  顺序必须是：改 → 在 work/ 里 commit → reroll（或 `git -C work format-patch -1 HEAD` 写出该条文件）→ 再 `make work`。

## 三态验证

`make patch-verify`（`bump` 会先跑它）对每条补丁单独试用于候选 ref，并分类：

- `exact` — 上下文未变；
- `3way` — 上游移动了位置，`git am --3way` 能自动合（安全，reroll 后基线前移）；
- `conflict` — 需要人处理；出现即**不移动 pin**，报告写入 `reports/patch-drift.json`。
