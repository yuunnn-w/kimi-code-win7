# 架构：一个补丁项目应该怎么分层

上游是 <https://github.com/MoonshotAI/kimi-code>。本仓库不 fork 上游、不提交上游代码，
只描述「上游 + 我们 = 可用的 Windows 7 社区版」。设计目标只有一个：**上游每天出 canary，
这套改动在半年后仍然能落下来。**

## 目录契约

```
upstream.json      主工作树默认上游 pin（repository + ref + commit）；CI 双轨构建在 runner 本地改写它而不回推 main
patches/           唯一允许改动上游源码的地方（series 顺序 + 元数据契约）
overlay/           我们新增的文件；目录结构与工作树一一对应，只新增不覆盖
  companion/**     项目自有代码，落到工作树的 companion/ 命名空间
tools/             维护者 CLI（纯 Node ESM，零依赖）：
                     upstream/{sync,bump} work/patch/* overlay/check edition/check-stubs
                     audit/surface win7/{imports,depends,symbols} kit/{build,install,smoke}
                     build/run vendor/{fetch,ucrt} ci/{upstream-gate,upstream-tracks-gate,git-upstream-gate,git-tag}
                     git/{adapt,package,bump-pin} release/{prepare,upload,prune,tracks} doctor check
modules/           独立的第三方适配模块（当前为 modules/git-for-windows-win7/：自带 pin、补充 C 实现与独立 NSIS 脚本）
config/            工具读取的声明式清单（审计信号、Win7 API 表、构建配方、upstream-tracks.json 双轨配置）
compat/            内置 Win7 兼容层的 C 源码与构建脚本（产物在 compat/out，不提交）
assets/            提交进仓库的第三方小体积兼容工件（MIT，可再分发）
vendor/            下载得到的较大工件 + manifest.json（sha256 固定）
reports/           工具生成的清单与漂移报告；baseline/ 是提交的对比基线
docs/              设计、策略、runbook、ADR
tests/             工具自身的测试（node --test）+ 真机冒烟清单（tests/smoke/win7/）
work/ .cache/ dist/  生成物，全部 gitignore；work/ 是一次性的
Makefile           稳定动词；所有实现都在 tools/
```

## 五层机制，从最稳到最脆

| 层 | 机制 | 位置 | 什么时候用 |
| --- | --- | --- | --- |
| L0 | 声明式特性矩阵（`__KIMI_EDITION__` define，代码里读裸标识符） | `overlay/companion/edition/edition.json`（进程身份/KIMI_CODE_HOME 由 `companion/build` 生成的 `win7-bootstrap.cjs` 经 main `banner` 首行加载） | 隐藏/替换一个界面入口、产品身份与特性开关 |
| L1 | 构建期整模块替换（别名；`optional: true` 规则仅在目标文件存在的新上游 pin 上生效） | `overlay/companion/build/{index.mjs,aliases.json,stubs/}` | 上游一个模块整体属于商业功能；跨正式/预发布版本某模块时有时无时用 optional 规则 |
| L2 | 叠加文件 | `overlay/**` | 我们自己的代码、配置、脚本 |
| L3 | 行级补丁 | `patches/` | 上游的注册点/配置点（workspace、build config、打包） |
| L4 | 二进制与依赖层 | `compat/`（前转件+实现）、`tools/win7/relink.mjs`（同名模块内换导入名）、`tools/win7/shimimports.mjs`（把静态与 delay-load import descriptor 改归属到 kit）、`tools/win7/procprng.mjs` 与 `tools/win7/lookup.mjs`（运行期 `GetProcAddress` 动态查找改指向 kit）、`vendor/`、workspace `overrides` | 预编译 PE、native addon、第三方库、运行期动态符号解析 |

排序就是优先级：**能用 L0/L1 就不用 L3**。L3 每条都有存在成本（漂移、审阅、回归），
而 L1 的一条别名规则在上游重写模块内部之后仍然有效。

## 数据流

```
upstream.json ──▶ .cache/upstream.git ──▶ work/（pin）
                                             │
                       overlay/ ────────────▶├─▶ commit "companion: add overlay packages"
                       patches/series ──────▶└─▶ git am --3way，一条补丁一个 commit
                                             │
config/build.json ──▶ tools/build/run.mjs ──▶ 上游自己的 pnpm/vite/tsdown/electron-builder
modules/git-for-windows-win7/config.json ──▶ tools/git/{adapt,package} ──▶ dist/git/Git-*.exe ──▶ 主 NSIS 内嵌（默认勾选）
                                                                                └──▶ GitHub Release 独立资产（CI 上传）
compat/ ───────────────────────────────────▶ compat/out/*.dll ─▶ 打包时 extraFiles 到 exe 同目录
reports/ ◀── tools/audit + tools/win7（清单与门禁）
```

## 必须保持成立的不变量

由工具强制执行，不靠口头约定：

1. **overlay 只新增**：`overlay/` 里的任何路径若在 pin 处已存在，`make overlay-check` 失败——它应该变成补丁。
2. **补丁不创建 companion/ 下的文件**：新增属于 L2，`patch lint` 拦截。
3. **依赖方向**：`companion/**` 可以 import 上游；上游只有 `apps/desktop`（外壳）通过补丁引用 companion；
   上游的库包（`packages/*`）永远不 import companion——商业面是通过别名替换的，不是通过改它们。
4. **别名必须保持导出面一致**：`make stub-check` 比对上游模块与 stub 的导出名（app-core 用 barrel 再导出，
   少一个名字会在离根因很远的地方报错）。
5. **别名目标必须存在**：`overlay-check` 会校验 `aliases.json` 每条规则的 target 文件真的由 overlay 提供。
6. **每条补丁必须带元数据**：`Upstream:` / `Topic:` / `Verified:`，没有元数据的补丁不允许进入 series。
7. **Win7 表 ↔ C 源码 ↔ 文档三方一致**：`config/win7-missing.json` 声明由 `compat/` 实现的符号，
   `kit build` 会检查它真的在 `compat/src/win7fixups.c` 里；产物导入表再被 `win7 imports` 自检一次。
8. **配方必须能独立成立**：`work prepare` 会重排整棵 `work/`（node_modules 随之消失），上游的打包脚本又叫
   `dist:prebuilt-renderer`——它只把「已经在的 renderer」装进去。因此 `app`/`dist`/`package` 配方第一步
   `{"uses": "install"}`、打包前一步 `npm run build:renderer`。少了后者：打包成功、PE 门禁全绿、进程能启动并写日志，
   装出来的应用却没有窗口（2026-12-22 真实发生过，是 `edition check-bundle` 报两条规则未触发才暴露的）。
9. **对发布物的断言读发布物本身**：`package check` 用自己的 asar 读取器打开 `resources/app.asar`，断言 UI 文档、
   主进程入口、两处兼容层 DLL 都在，商业更新渠道文件不在，并在打包好的字节里搜索被替换模块的指纹（`startPeriodicFlush` 等）。
10. **bundler 的 `define` 与 CJS 提升规则由产物断言守住**：`define` 只替换裸标识符（`__KIMI_EDITION__`），不替换 `globalThis.__KIMI_EDITION__`；
   rolldown 的 CJS 输出把 chunk `require()` 提升到模块语句之前。因此 `package-check` 断言 `main.cjs` 的第一个本地 require 是
   `./win7-bootstrap.cjs`（`mustRequireFirstInArchive`）、主进程与 renderer 代码里真的内联了社区身份与 Win7 开关（`mustContain`）。
11. **静态导入图闭合不等于运行期动态查找成功**：`win7 graph`（含 delay-load 与转发）只证明导入表可满足；`ProcessPrng` 与
   `ws2_32!GetHostNameW` 都是运行期 `GetModuleHandleW`/`LoadLibraryW` + `GetProcAddress` 查找，不进任何导入表。这类缺口由
   `procprng`/`lookup` 在 afterPack 改写命中站点的模块参数指向 kit，并由 `package-check`（`mustTargetKitProcessPrng`、`mustRouteLookup`）在发布物上复核。
   `package install-check` 更进一步：**静默跑一次真正的安装包**，再对装出来的目录树跑同一套断言（并核对装出来的可执行文件
   与构建出来的字节大小一致），最后卸载。理由与第 8 条同源——交付物是那个 .exe，不是 `win-unpacked/`。
   `reports/` 与构建目录只证明「我们要求过」，不证明「发出去的是这个」。断言清单在 `config/package-assertions.json`（数据）。

## 明确不要做的事

- 不 fork 上游、不把上游代码提交进本仓库（MIT 允许，但会把 diff 变成 merge）。
- 不在 `work/` 里长期编辑，也不手改 `patches/*.patch`：补丁是产物（`make reroll` 回写）。
- 不在上游源码里加 `if (win7)`：平台判断集中在 `companion/win7`，落点用能力而不是版本号散开。
- 不写「请安装 X 以获得完整功能」：缺什么原语就自己补（`compat/`）或走内部门控降级（`plan.json`）。
- **不为了兼容性降版本**：版本决定 agent 面对的语言/API 面，模型是在新版本的使用上训练的。
  差异由外侧吸收（PE 修补、兼容层、能力门控），吸收不了就从上游源码构建 —— 见 `docs/adr/0005-bundled-shell-floor.md`。
- 不把补丁当长期归宿：通用修复应推上游（`Upstream: pending#…` → `merged#…` → 删除补丁）。

## 进行中的状态

`HANDOFF.md` 是当前进度与未完成项的记录（含精确落点与踩过的坑）。
它是工作笔记，不是承诺：里面的每一项状态都必须能由 `make check`、`make win7-*` 或真机探针复现。
