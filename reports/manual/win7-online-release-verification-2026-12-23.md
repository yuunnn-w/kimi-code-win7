# 线上 v0.1.0 资产下载复核与 Win7 真机验证记录（2026-12-23）

线上 release：https://github.com/yuunnn-w/kimi-code-win7/releases/tag/v0.1.0（标题：v0.1.0 (Kimi Code Desktop 1.8.0-canary.20261222081704-f36086c)）。

本次线上资产由 GitHub Actions `ci` run [`51216061790`](https://github.com/yuunnn-w/kimi-code-win7/actions/runs/51216061790) 发布（`series` 与 `app` 均 `success`，对应源码提交 `3872411`）。

## 下载与哈希核对

- 线上主安装包：`kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261222081704.f36086c-win-x64.exe`，大小 **334834128** 字节，sha256 **b46b88c9a655eb31a237266e7d7ca0a4379f4339908111c14285569d6a4bc6da**——下载后实测 sha256 与 GitHub API `digest`、`size` 完全一致。
- 线上独立 Git 安装包：`Git-2.56.1.2-Win7-x64.exe`，大小 **78314469** 字节，sha256 **11e7ca15a6d5c085216db99b9208a84a71c1e010f23bf7a8f6deef9054240a2b**——下载后实测 sha256 与 `digest`、`size` 完全一致。

## 线上包在 Win7 SP1 x64（6.1.7601）真机实测

- 安装前先卸载测试机上已有的 Git 并确认目录/卸载键/PATH 清除，保证线上主安装包的**捆绑 Git 安装真正执行**（不被版本相等跳过掩盖）；PowerShell 7.2.24 同版跳过。
- 线上主安装包默认 `/S`（无任何 `/KIMI_NO_*`）安装 `exit=0`；安装后 11/11 断言全过（PowerShell `7.2.24`、Git `git version 2.56.1.windows.2`、Git Bash 内 `git` 往返、PATH、无双卸载项、系统 PowerShell 仍 `2.0`、系统已有 UCRT 时本地 UCRT 未启用）——见 `win7-online-postinstall-2026-12-23.json`。
- 线上独立 Git 安装包装到自定义 `/D=` 目录：安装 `status=0`，无逗号目录，`cmd\git.exe` 与 `ucrt64\bin\git.exe` 均输出 `git version 2.56.1.windows.2`（exit 0），Git Bash 正常，卸载干净（`win7-online-git-isolated-result-2026-12-23.json`）。这验证了 `0xC0000005` 前转 CRT 启动问题在云端 CI 构建中已彻底消除。
- 线上包 GUI 启动到 **ui-ready at=+1468ms**，日志 Bash 选择为 `C:\Program Files\Git\bin\bash.exe`；用 `http://192.168.0.112:8080/v1`（`qwen3.8-flash-next-iq3_s`）完成两轮真实对话与 Bash 写文件实测：工具输出与磁盘文件均为精确 `KIMI_WIN7_BASH_FILE_OK\n`，第二轮助手回复精确为 `KIMI_WIN7_BASH_FILE_OK`（`win7-online-llm-verification-2026-12-23.json`）。
- 官方主日志字节数前后均为 `732,806`、`System32\ucrtbase.dll` sha256 未变（`win7-online-release-verify-summary-2026-12-23.json` `allOk=true`）。
- Release 正文一致性检查：{"hasMainAssetDigestMatchedEarlier":true,"hasMainNameInBody":true,"hasGitNameInBody":true,"upstreamPinInBody":true,"commercialSummary92":true,"noDeclaredRows":true,"gitBundleInBody":true,"verdictSectionPresent":true,"noOld4DeclaredText":true,"noOldFixedOnlineShaClaim":true} 全部为 true。
