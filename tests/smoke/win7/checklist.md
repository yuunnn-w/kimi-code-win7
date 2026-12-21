# Windows 7 真机冒烟清单

在**干净**的 Windows 7 SP1 x64（不装 VxKex、不装 VC++ 运行库、不装 Git for Windows）上执行。
逐项写结果到 `reports/manual/win7-smoke-<build>.md`，失败项必须同时给出：现象、最后一条日志、
`win7 imports` / `YY.Depends.Analyzer` 对相应二进制的输出。

## 启动

1. 安装 NSIS 包到默认目录（`%LOCALAPPDATA%`），无管理员权限。
2. 双击启动，主窗口出现，无「找不到过程入口点」「缺少 api-ms-win-*.dll」类错误。
3. 任务管理器里 GPU / renderer / utility 子进程都存在（说明前转件在子进程里也解析成功）。
4. `win7fixups.dll` 与各 `api-ms-win-*.dll` 已加载（Process Explorer 模块列表）。

## 功能

5. BYOK 配置一个 provider（`config.toml`），能发消息并收到流式回复。
6. 打开一个真实项目目录：读文件、写文件、`grep`/`glob` 工具可用。
7. shell 工具：内置 POSIX shell 能跑 `bash -lc 'echo ok && ls | head'`。
8. 集成终端：能开、能输入、能 resize（走的是 legacy 路径，不是 ConPTY）。
9. 截图/取色功能可用（Win7 的 GDI/DXGI 路径）。
10. 长会话：历史超过约 2000 条消息时滚动不空白（GPU 合成关闭后的表现）。
11. 界面在 96/120/144 DPI（系统级）下不糊、不裁切（`GetDpiForWindow` 回退的效果）。
12. 退出后重进：会话与设置仍在；用户数据目录没有超过 200 字符的路径。

## 不应出现的东西

13. 任何「请安装 …」提示；任何升级/定价入口；任何账户登录墙。
14. 网络请求里不应出现遥测/崩溃上报端点（抓包或看日志）。
15. 事件查看器里没有该程序的 SxS / side-by-side 配置错误。

## 失败时

- 缺符号 → 加 `config/win7-missing.json` + `compat/` 实现 + `docs/win7-compat.md` 段落；
- 行为不对（不是缺符号）→ 走 `docs/adr/0004-electron-floor-ladder.md` 的下一档；
- shell 起不来 → 换 msys2 组合（`docs/adr/0005-bundled-shell-floor.md`），不要要求用户装 Git。
