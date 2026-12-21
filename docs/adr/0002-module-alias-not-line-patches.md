# ADR-0002: 去商业化优先做「整模块替换」，不做行级修改

状态：已采纳（2026-12-21）

## 背景

商业面散落在 `packages/account`、`packages/app-core/src/lib/*`、`apps/desktop/src/renderer/components/*`
（实测 11 个信号 / 372 个文件 / 1841 处命中）。逐处插条件渲染会产生上百行上游 diff。

## 决策

在两个打包入口（tsdown → main/preload，vite → renderer）挂一个构建插件，用 **解析后的绝对路径**
匹配 `aliases.json` 里的上游模块，把它们整体替换成 `companion/build/stubs/*`；
其余入口用 L0 特性矩阵（`__KIMI_EDITION__`）隐藏。行级补丁只用来「挂上插件」这一处。

按解析路径匹配而不是按 import 写法匹配，是因为上游同一个模块既有
`@moonshot-ai/app-core/lib`（barrel 再导出）又有 `./lib/upgrade`（相对）两种引用。

## 为什么不在上游组件里加 if

- 上游重写组件内部实现时，行级补丁必然冲突；整模块替换不受影响；
- 条件渲染会留在代码里，变成「商业逻辑 + 社区分支」互相纠缠，最难读的那一类代码；
- 替换点集中在一处 JSON，`make audit` 能列出「还有哪些商业面没被覆盖」。

## 代价与配套约束

- stub 必须保持导出面一致 → `tools/edition/check-stubs.mjs`（已验证 upgrade 5/5、planUsage 17/17）；
- stub 只描述「没有这个功能」的行为，不复制业务逻辑，否则会漂移；
- 类型上刻意使用结构类型，不 import 上游类型：上游改类型不会让社区版编译失败；
- 有些面（登录门禁、遥测 sink）目前没有干净的模块边界，只能退回 L0+L3，已在
  `docs/decommercialization.md` 标记为待实现。
