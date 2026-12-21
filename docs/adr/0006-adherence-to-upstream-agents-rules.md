# ADR-0006: 上游的贡献规则同样约束我们

状态：已采纳（2026-12-21）

上游 `AGENTS.md` 的规则（以已发布的契约核对行为变化；改动守护对外契约的测试、写 major changeset、
上传 CDN、修改路由之前先取得维护者确认；提交不加共同作者署名）对 `work/` 里的补丁同样有效。
我们是在别人的契约上做二次分发，不是在自己的仓库里随意改语义。

落到操作上：

1. `patch lint` 拒绝没有元数据的补丁；`Upstream:` trailer 让「这条是否已推上游」成为数据而不是记忆。
2. series 不修改上游的契约测试与快照（`tests/scenarios/`、`*.snap`、`packages/*/test/`）。
   确实需要时先在上游开 issue，把 `Upstream: pending#…` 写进补丁，落地后随上游版本删除。
3. 生成物（`work/`）里的提交使用固定身份（`tools/lib/upstream.mjs`），不泄漏维护者的 git 配置，
   也不加共同作者署名。
4. 商业面的去除是**行为变化**：每一项都必须能对上 `docs/decommercialization.md` 表里的一行，
   以及 `make audit` 的一个信号。没有对应的行，就不该有对应的改动。
