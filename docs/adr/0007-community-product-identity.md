# ADR-0007: 社区版必须是独立产品，不与官方 desktop 共享状态

状态：已采纳（2026-12-21）

## 背景

补丁分布如果沿用上游的产品标识，就会和官方 Kimi Code Desktop 共用：

- `productName` 与可执行文件名 → Electron 的 `userData`（`%APPDATA%`）目录相同；
- AppUserModelID → 任务栏分组、通知归属相同；
- 引擎主目录 `~/.kimi-code`（`config.toml`、会话、日志、MCP 状态）相同；
- 安装包在注册表里的卸载条目与 `kimi-code://` 协议处理程序相同。

结果不是「互不干扰的两个产品」，而是同一份状态被两个安装交替改写：装社区版会改动官方版的状态，
卸载任意一个都可能删掉另一个需要的东西。用户要求：**完全分开**。

## 决策

所有身份值集中在 `companion/edition/edition.json` 的 `identity` 块，一条补丁
（`00-edition/0003`）把上游读取身份的四处的接缝接过去：

| 表面 | 用的接缝 | 社区值 |
| --- | --- | --- |
| 产品名 / 可执行文件 | electron-builder `productName`、`app.setName()` | `KimiCodeCommunity` |
| AppUserModelID | `shared/identity.ts` 的 `DESKTOP_WINDOWS_APP_ID` → `app.setAppUserModelId` | `dev.kimi-code-win7.community` |
| `userData` | Electron `app.setPath('userData', …)`（在 `win7-bootstrap.cjs` 内） | `%APPDATA%\KimiCodeCommunity` |
| 引擎主目录 | 上游自带的 `KIMI_CODE_HOME` 环境变量接缝 | `~/.kimi-code-community` |
| URL scheme | `shared/identity.ts` → `deep-link.ts`、electron-builder `protocols` | `kimi-code-community://` |
| 卸载条目 | electron-builder `nsis.guid` | 独立 GUID |

顺序要求与修正（2026-12-22 实测更正）：早期版本把 `app.setName`/`KIMI_CODE_HOME`/`app.setPath('userData')` 写在
`app/index.ts` 的 import 之后，以为那就是「进程里的第一条语句」。实测打包出的 `main.cjs`：rolldown 的 CJS 输出把
`require("./ui-state-*.cjs")` 提升到第 67 个字符，而模块语句体在第 39,721 个字符 —— `ui-state` → `controller` 顶层代码
在身份设置前就跑了起来，真机上社区版因此往官方 `~/.kimi-code` 写日志、用默认 userData，并在顶层 `os.hostname()` 处 rejection。

现在的落点：`companion/build` 从 `edition.json` 与 `plan.json` 生成自包含的 `out/win7-bootstrap.cjs`（设置 `KIMI_CODE_HOME`、
`app.setName`、`app.setPath('userData')`、`app.setAppUserModelId`，并应用 Win7 命令行开关），由 `tsdown` 的 main `banner`
输出 `require("./win7-bootstrap.cjs");` 作为 `main.cjs` 最顶端的第一条语句。`package-check` 的
`mustRequireFirstInArchive` 断言 `main.cjs` 在 `app.asar` 里的第一个本地 `require` 就是它。`shared/identity.ts` 与
`deep-link.ts` 仍直接读 `identity()`（前提是 `edition/index.ts` 读裸 `__KIMI_EDITION__` 使 define 真正内联，见 ADR-0009）。

## 明确不做：隐式迁移

社区版**不会**自动读取或复制 `~/.kimi-code` 里的 `config.toml`、会话或设置。隐式继承等于把两个
产品又缝合回去，而且会让「哪个文件是谁写的」无法回答。需要 BYOK 配置的用户自己复制一次：

```
copy %USERPROFILE%\.kimi-code\config.toml %USERPROFILE%\.kimi-code-community\config.toml
```

## 无 edition 定义时行为不变

`companion/edition` 的 fallback 就是上游原本的常量，所以未定义 `__KIMI_EDITION__` 的上下文
（上游测试、不带插件的开发构建）行为与上游一致；这条补丁只在社区构建里改变身份。

## 验证方式

真机探针 `tests/smoke/win7/probe.cmd` 的 `fingerprint` 步骤：安装前后对比
`~/.kimi-code`、`%APPDATA%\kimi-code-app`（官方）与 `~/.kimi-code-community`、
`%APPDATA%\KimiCodeCommunity`（社区）的存在性与最后写入时间，报告写在 `reports/manual/`。
