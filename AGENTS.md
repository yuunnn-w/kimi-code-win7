用用户的语言回复。

这个项目是「上游 + 补丁集」，不是 fork。改动前先确定它属于哪一层，优先级固定：
特性矩阵（`overlay/companion/edition/edition.json`）→ 整模块替换（`overlay/companion/build/aliases.json` + stub）
→ 叠加文件（`overlay/`）→ 行级补丁（`patches/`）→ 二进制/依赖层（`compat/`、`config/win7-missing.json`、workspace overrides）。

硬性规则：

- 不要在 `work/` 里长期停留：它是生成物，改完必须 `make reroll` 回写 `patches/`，然后 `make work` 重建验证。
- 新增文件走 `overlay/`，不要用补丁创建文件；补丁只改上游已有文件。
- 补丁 subject 必须是 `<topic>/<NNNN>: …`，并带 `Upstream:` / `Topic:` / `Verified:` trailer；提交不加共同作者署名。
- 不要为了让补丁变小而在上游组件里插条件渲染：那是 L1 别名（stub）的工作；stub 必须保持导出面一致（`make stub-check`）。
- 任何「Win7 缺什么」的结论都要同时落三处：`config/win7-missing.json`、`compat/` 实现、`docs/win7-compat.md`。
- 需要新依赖或新构建步骤时，改 `config/build.json`（数据），不要新增一次性脚本。
- 不要写「请安装 X 以获得完整功能」这类用户可见提示；缺原语就补兼容层，补不了就走内部降级。
- 上游 `AGENTS.md` 的规则对 `work/` 内的改动同样生效：涉及守护对外契约的测试、major changeset、CDN、路由，先取得上游维护者确认。

改完至少跑：`make check`（补丁契约 + series 可用 + 清单未变）；涉及兼容层时再跑 `make kit`、`make kit-smoke`、
`make win7-imports DIR=compat/out`。移动上游 pin 只通过 `make bump`，并且它失败时不要手改补丁文件。
