# assets/ — 提交进仓库的第三方兼容工件

只放**小体积、许可明确、构建期使用**的文件，这样 clone 之后可以离线构建兼容层。
运行时不依赖这里的任何东西：随包分发的是 `compat/out/` 里我们自己编译的 DLL。

```
assets/                      只放确实需要提交的小工件（当前为空）
vendor/yy-thunks/            make vendor 取回并解压（不提交，sha256 固定）：
  ├── objs/x64/YY_Thunks_for_Win7.obj     链接期补 Win8+ API（MSVC 路径）
  ├── YY.Depends.Analyzer.exe             发布门禁工具
  └── Config/x64/{6.0,6.1,6.2,6.3,10.0}.txt   历史 Windows 导出表，供 win7-symbols 校验
assets/vc-ltl/<arch>/*.lib   VC-LTL5 导入库（尚未固定来源：见 vendor/manifest.json 的 unresolved）
```

`make vendor` 下载并校验（sha256 写在 `vendor/manifest.json`）。

许可：VC-LTL5 与 YY-Thunks 均为 MIT（Chuyu-Team / @mingkuang），可自由再分发。
规则：单个工件超过 ~1 MB、或来源许可不确定，就留在 `vendor/`（不提交），不要塞进 `assets/`——
当前 YY-Thunks 整包 58 MB，所以全部在 `vendor/`。

MinGW 路径（`make kit` 默认）不需要这些文件：`-static` 直接产出没有 UCRT 导入的 DLL。
VC-LTL5 + YY-Thunks 只在必须用 MSVC 重链接上游 native  addon 时使用，方法见仓库外的参考文档
`../Rust-Win7-兼容性指南.md` §4.2（注意 `/NODEFAULTLIB:kernel32.lib` 的重新加载顺序，
否则链接器会解析到 kernel32 的导入桩而不是桩函数）。
