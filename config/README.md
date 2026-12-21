# config/ — 工具读取的声明式清单

| 文件 | 谁读它 | 作用 |
| --- | --- | --- |
| `edition-surface.json` | `tools/audit/surface.mjs --edition` | 商业面信号（正则 + 处置方式 alias/flag/patch/watch）。`make check` 用它对比 baseline，上游新增商业面就报红 |
| `win7-surface.json` | `tools/audit/surface.mjs --win7` | Win7 风险面信号（Win8+ API、native 产物、shell 运行库、GPU、版本探测方式） |
| `win7-missing.json` | `tools/win7/imports.mjs`、`tools/kit/*` | Win7 缺少的 API/api-set：由谁提供（`win7fixups` / `apiset` / 无）、策略（forward/fallback/emulate/fail-open/present）、置信度 |
| `build.json` | `tools/build/run.mjs` | 构建配方（install / app / dist / kit）。加 target 是加数据，不是加脚本 |

规则：

- 这里只放**数据**。任何 `if` 逻辑都属于 `tools/` 或 `overlay/companion/`。
- `win7-missing.json` 的每一行都要能在文档里找到对应段落（`docs/win7-compat.md`）；
  `confidence: assumed` 的行在真机确认前不能当作发布依据。
- 信号清单是活的：每一次真实故障定位之后，把抓不住它的那个模式加进去。这是防止项目变成屎山的主要手段。
