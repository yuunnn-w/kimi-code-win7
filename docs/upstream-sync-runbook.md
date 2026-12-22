# 同步上游（runbook）

上游 desktop 几乎每天出 canary tag。这个项目的日常只有一件事：**把 pin 往前移，并让工具告诉我们代价。**

## 日常循环

```
make sync                    # 抓 upstream.json 里 pin 的 ref（走代理：make sync PROXY=http://127.0.0.1:7890）
make work && make check      # 当前 pin 下的完整自检
make bump-next               # 只验证：把 series 试到最新 tag，不落地
make bump-next APPLY=1       # 落地：移动 pin + 回写 patches/
make audit-baseline          # 只有当新商业面/新 Win7 风险被确认处理后，才更新基线
```

`bump` 的顺序是刻意的：**先按 series 顺序做真实的 `git am --3way` 试应用（在一次性临时 worktree 里，与 `work prepare` 完全同序），全部干净通过才移动 pin**。
如果某条补丁在顺序应用中失败，pin 不动，命令会直接列出失败补丁并返回非零退出码（上游同步工作流据此报错，不会开 bump PR）。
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
