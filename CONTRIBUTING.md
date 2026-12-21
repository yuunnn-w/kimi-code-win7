# 参与贡献

先读 `docs/architecture.md`（分层与不变量）和 `patches/README.md`（补丁契约）。大多数问题不是代码问题，
而是「这个改动应该落在哪一层」的问题。

## 环境

- Git、Node ≥ 22.13（`tools/` 无第三方依赖）；`.nvmrc` 与上游一致（24.16.0），因为它同时用于构建应用。
- 构建应用：pnpm 10.33（上游 workspace 的 packageManager）。
- 编译兼容层：MinGW-w64（`gcc`）或 Visual Studio Build Tools（在 Developer Command Prompt 里运行）。
- 需要网络的操作走代理：`make sync PROXY=http://127.0.0.1:7890`。

## 开发循环

```sh
make doctor            # 先看看缺什么
make sync && make work && make check
```

改上游行为：在 `work/` 里编辑 → `git -C work commit`（subject 用 `<topic>/<NNNN>: …`）→ `make reroll`
→ `make work && make check`。补丁文件是产物，不要手改。

加我们自己的代码：放进 `overlay/`（默认只能在 `companion/` 下）。

处理 Win7 缺口：`config/win7-missing.json` + `compat/src/win7fixups.c` + `docs/win7-compat.md` 三处一起改，
然后 `make kit && make kit-smoke && make win7-imports DIR=compat/out`。

## 提交前

```sh
make check                       # 补丁契约 / overlay 规则 / series 可用 / stub 面 / API 表 / 清单未变
make test                        # 工具自身的测试（node --test）
make kit && make kit-smoke       # 改了 config/win7-missing.json 或 compat/ 时必跑
make win7-relink DIR=work/apps/desktop/dist-app/win-unpacked   # 改了打包相关时
make lockfile-save               # 依赖图变了（加了 workspace 包或 override）之后固化一次
node tools/cli.mjs audit --edition --update-baseline   # 只有当你确实处理了新出现的面
```

CI 会执行同一套步骤（`ci.yml`），所以本地绿而 CI 红通常意味着工具链差异 —— 兼容层的
self-check 就是为了把这种差异暴露成构建失败而不是用户端的启动失败（确实发生过一次：
另一种 MinGW 构建下 `win7fixups.dll` 引入了 `api-ms-win-crt-*`）。

PR 描述里请写清楚：这条改动为什么不能放在更上层（L0/L1/L2）的机制里。series 里的补丁数量应当随时间减少，
不是增加。把通用修复推上游时，在补丁 trailer 里写 `Upstream: pending#<编号>`。

## 变更记录

每个发布在 `CHANGELOG.md` 里写一段：上游 pin（tag + commit）、series 的增删、
Win7 兼容层新增的符号、以及**已知不工作的部分**（例如未验证的真机项）。
