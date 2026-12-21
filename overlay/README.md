# overlay/ — 我们新增的文件

这里的目录结构**就是工作树的结构**：`overlay/companion/edition/index.ts` 会被放到
`work/companion/edition/index.ts`。没有映射表，因此不会有过期的映射表。

两条硬规则（`make overlay-check` 强制执行）：

1. **只新增**：如果某个路径在钉住的上游 commit 里已存在，报错——那个改动必须是 `patches/` 里的补丁。
2. **命名空间**：新增文件默认必须落在 `companion/` 下；确实需要放进上游目录时，
   在 `overlay/ALLOWED_PATHS.json` 里显式声明前缀（例：给上游构建脚本新增一个 helper）。

`overlay/**/README.md` 只给我们自己看，不会进工作树。

## companion/ 的包

| 包 | 上游名字 | 职责 |
| --- | --- | --- |
| `companion/edition` | `@kimi-win7/edition` | 声明式特性矩阵与产品标识；构建期读、运行期读内联值 |
| `companion/build` | `@kimi-win7/build-plugin` | 把矩阵变成 define，把商业模块换成 `stubs/`（被两个打包入口加载） |
| `companion/win7` | `@kimi-win7/win7-compat` | 能力探测 + 降级计划（`plan.json`），保证功能内部降级而不是提示用户 |

依赖方向：companion 可以 import 上游；上游只有 `apps/desktop`（外壳）通过补丁引用 companion，
上游的库包永远不 import companion。
