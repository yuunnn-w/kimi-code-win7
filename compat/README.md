# compat/ — 内置 Windows 7 兼容层

随安装包分发的自有兼容层：`win7fixups.dll`（缺失 API 的实现）+ 由导入表扫描生成的
`api-ms-win-*.dll` 前转件。机制与理由见 `docs/adr/0003-own-compat-kit.md`。

```
compat/
├── src/win7fixups.c     全部实现（C，Win7 API level，静态 msvcrt 链接）
├── tests/               加载前转件 → 调用实现的最小冒烟程序
└── out/                 生成物（gitignore）：*.dll、*.def、manifest.json
```

## 构建

```
make kit          # MinGW-w64（或设置 KIMI_KIT_CC / 在 Developer Command Prompt 里用 MSVC）
make win7-imports DIR=compat/out    # 自检：兼容层自身不得缺任何 Win7 符号
```

`make kit` 会先扫描已构建产物（默认 `work/**/prebuilds`、`dist/win-unpacked`），
按**实际被导入的符号**生成前转件；同时校验 `config/win7-missing.json` 里声明由这里实现的
每个符号在源码里真的存在（表与代码不允许漂移）。

## 加一个符号的流程（必须三步齐全）

1. `config/win7-missing.json` 加一行：`name` / `host` / `since` / `strategy` / `kit` / `confidence` / `notes`；
2. `compat/src/win7fixups.c` 实现它（语义损失写在 `notes` 里，不藏在代码里）；
3. `docs/win7-compat.md` 加一小节说明它为什么在 Win7 上不存在、我们补的是什么。

补不了的能力用 `strategy: "fail-open"` 返回 `ERROR_NOT_SUPPORTED`，调用方按 `companion/win7`
的能力矩阵走内部门控路径，不提示用户。

## 注意

- 前转件的 `.def` 里没有 `LIBRARY` 行：文件名就是加载器要找的 DLL 名。
- 不要在这里链接 UCRT（`-static` + 只用 kernel32/user32/shlwapi/advapi32）。
- 发布产物需要 Authenticode 签名（未签名的陌生 DLL 是杀软误报的主要来源）。
