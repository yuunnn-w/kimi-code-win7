# ADR-0003: 内置兼容层自己实现，不用 VxKex，也不用 YY-Thunks 拦预编译产物

状态：已采纳（2026-12-21）

## 背景

用户要求：安装包在干净 Win7 上直接可用，**不要求安装任何东西**，也不出现「装 X 才有完整功能」。
VxKex NEXT 的思路（给旧系统补 API）可用，但它的机制和分发形态不合适：

- 通过 IFEO `Debugger` 注入 loader，并 hook 全局 API；系统级改动，需要管理员；
- 第三方签名 + 未知来源 DLL 注入，杀软经常把这类程序判成可疑（用户已实测 VxKex 本体常被误报，
  整个程序可能被删掉）；
- 我们无法控制它的更新与签名。

YY-Thunks 是**链接期**注入 `.obj` 桩：只能修我们自己编译的 PE 的导入表，改不了上游预编译的
`electron.exe` / Chromium DLL —— 而后者才是主要缺口（指南 §6.8 同样指出预编译 DLL 不会被拦截）。

## 决策

自己实现一套只依赖「应用目录里的 PE 事实」的兼容层（`compat/`）：

1. `win7fixups.dll`：用 C 实现缺失原语（`WaitOnAddress`/`WakeByAddress*`、
   `GetSystemTimePreciseAsFileTime`、`QueryInterruptTimePrecise`、`CreateFile2`、`PathCch*W`、
   DPI 近似、`ProcessPrng`→`RtlGenRandom` 等），以及**明确不支持**的原语返回
   `ERROR_NOT_SUPPORTED`（ConPTY 一族），让调用方走降级而不是崩。
2. `api-ms-win-core-*.dll` 前转件：导出表只含转发行，没有代码；由**扫描结果**生成，
   上游/依赖要什么就补什么（`tools/win7/imports.mjs --emit-def` + `tools/kit/build.mjs`）。
3. 我们自己编译的 native 产物用 MinGW `-static`（或 MSVC + VC-LTL5），使导入表不出现 `api-ms-win-crt-*`。

不需要注册表、不需要注入、不需要 hook：加载器在 api-set 解析失败后回退到普通搜索顺序，
第一站就是 exe 所在目录。所有 Electron 子进程的 exe 都在同一目录，因此自动覆盖。

## 后果

- 兼容性范围由 `config/win7-missing.json` 明确列出，可审计；新增符号必须同时有实现与文档行；
- 语义损失被写进表里（例如 `GetSystemTimePreciseAsFileTime` 在 Win7 只有 ~10-16ms 粒度），
  而不是被藏起来；
- 我们承担 DLL 的签名与维护（发布时要 Authenticode 签名，进一步降低杀软误报）；
- 仍需要真机验证 Electron 45 是否只需这些前转件就能在 Win7 上跑（ADR-0004 定义失败时的路径）。

## 已验证

`make kit` 编译通过；对产物运行自身扫描：0 缺失符号、0 UCRT 导入。对
`node.exe` 的扫描准确抓出了 `api-ms-win-core-synch-l1-2-0.dll` 里的三个地址等待函数与
`kernel32!GetSystemTimePreciseAsFileTime`，说明机制对准的是真实缺口。
