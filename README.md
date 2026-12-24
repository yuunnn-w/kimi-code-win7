# kimi-code-win7

[中文](README.zh-CN.md)

A **patch project** for [MoonshotAI/kimi-code](https://github.com/MoonshotAI/kimi-code): it turns
upstream's Kimi Code Desktop into a **community edition** (plan/quota/upgrade prompts, cloud announcement popups,
feedback upload, product telemetry, commercial auto-update, cloud remote control and the membership-revoked modal
closed — while account OAuth login and BYOK remain available) that runs on
**Windows 7 SP1 x64** with the compatibility layer **inside the installer**. The user installs one
thing; the app never asks for VxKex, a VC++ runtime, or "install X to get full functionality".

Upstream source is never committed here. What lives here is: one pin, one patch series, one overlay
of our own files, and the tooling that keeps all three honest as upstream moves daily.

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

License: **MITNC-1.0 (MIT + NO CLAUDE)** — MIT-style terms for everyone except
Anthropic, PBC, its affiliates, personnel acting for it, and its crawlers, training and
evaluation pipelines. It is deliberately a source-available license, not an OSI open-source one.

Scope matters for a patch project: this license covers only what lives here — `patches/`,
`overlay/`, `compat/`, `tools/`, `config/`, docs. Upstream
[MoonshotAI/kimi-code](https://github.com/MoonshotAI/kimi-code) keeps its own MIT license and is
never committed here; a built app contains both, and the reservation reaches only our additions.

Pinned upstream: `kimi-code-desktop@1.8.0-canary.20261222081704-f36086c`.

Installer shape on Windows 7: the NSIS installer defaults to **per-machine** installation with UAC administrator elevation (`C:\Program Files\KimiCodeCommunity`, separate from official `C:\Program Files\Kimi Code`). Both PowerShell 7 and Git are embedded into this one offline installer and selected by default. On the page after the install directory it shows two bundled options (checked by default on first install; on upgrades they default to what you last chose). Silent switches: `/KIMI_NO_PS72` / `/KIMI_NO_GIT` force skip, `/KIMI_WITH_PS72` / `/KIMI_WITH_GIT` force enable (`NO` wins if both are passed); optional `/KIMI_REINSTALL_PS72`, `/KIMI_REINSTALL_GIT`, `/KIMI_REINSTALL_BUNDLES` force same-version reinstall/repair (higher installed versions are still never downgraded):


- **PowerShell 7.2.24 LTS** (final 7.2 release, official MSI embedded offline and sha256-pinned): bundled inside the single main installer and checked by default. Installs into `C:\Program Files\PowerShell\7` and never modifies system PowerShell 2.0. Version rules: missing -> install, lower -> MSI in-place upgrade, **equal -> skip by default** (keeps existing install), higher -> keep (never downgrades). **Offline UCRT**: if system `ucrtbase.dll` is missing, the installer adds the MSI's `UNIVERSAL_C_RUNTIME_INSTALLED=1` override and extracts 16 x64 UCRT DLLs (from the sha256-pinned Microsoft KB2999226 `.msu`, via `expand.exe` only) **next to `pwsh.exe`**, never into `System32`. If system UCRT is already present, that local-UCRT mechanism is not enabled at all. Pass `/KIMI_REINSTALL_PS72` to force a same-version MSI repair/reinstall (`REINSTALL=ALL REINSTALLMODE=vamus`).

- **Git for Windows (Win7 build)** (module `modules/git-for-windows-win7/`, pinned to upstream latest, e.g. `v2.56.1.windows.2`): embedded inside the main installer (the only asset on each Release) and checked by default, installed into `C:\Program Files\Git` by default with `C:\Program Files\Git\cmd` added to system PATH (deduplicated). **The Git installer's own NSIS logic owns version handling** — the main installer delegates to the embedded Git installer rather than re-running version checks itself. Standalone and bundled runs share identical rules: missing -> install, lower -> upgrade, **equal -> skip by default** (`LastInstallAction=skipped-same`, files/processes/PATH untouched), higher -> keep (`kept-newer`, no downgrade). Pre-existing official Inno Git is replaced cleanly via its own uninstaller first. Reinstall mode: it stops only processes running from that Git directory (`ExecWait` PowerShell `Get-WmiObject`, never `nsExec` with Windows PowerShell 2.0 which fails in `nsExec` pipes), wipes the prior Git dir (safety-guarded) and extracts fresh files with zero stale leftovers. Pass `/KIMI_REINSTALL_GIT` or `/KIMI_REINSTALL_BUNDLES` to the main installer to force same-version reinstall; decisions are recorded in `HKLM\Software\GitForWindowsWin7` `LastInstallAction`.



Uninstalling the community app does **not** uninstall PowerShell 7 or Git (each keeps its own Windows "Programs and Features" entry and uninstaller). Bundling both brings the main installer to roughly 335 MB (varies slightly with bundled versions and compression) for a fully offline target install.



**Upgrading from a previous community release**: just run the new installer (GUI or `/S`) — no manual uninstall required. Earlier per-user installs (`%LOCALAPPDATA%\Programs\KimiCodeCommunity`) are automatically uninstalled and migrated to the per-machine install (`C:\Program Files\KimiCodeCommunity`, single `HKLM` uninstall entry). Running `KimiCodeCommunity.exe` processes are closed automatically by our `customCheckAppRunning` macro (native `tasklist`/`findstr`/`taskkill` only; never touches official `Kimi Code.exe`). If they cannot be closed, the installer exits with non-zero code `2` instead of electron-builder's default Win7 behavior where `taskkill` lacks `/F` and NSIS `Quit` exits `0` without replacing any files. Program files are replaced cleanly (old program directory removed first), while `~/.kimi-code-community` (`config.toml`, sessions, login) and `%APPDATA%\KimiCodeCommunity` (UI settings) are preserved. In-app auto-update is intentionally disabled so the commercial feed can never replace this community build with the official one.



**Version strings**: Windows "Programs and Features" `DisplayVersion` shows the exact upstream tag version (e.g. `1.8.0-canary.20261222081704-f36086c`). Internal `app.getVersion()` is the pin's base semver (`1.8.0`), deliberately avoiding upstream `isCanaryVersion()` branches that rename the app to `Kimi Code Canary`, append `.canary` to `windowsAppId()` (mismatching shortcut AUMID), disable screenshot shortcuts, and enable PR Preview downloads of unpatched upstream builds.


Win7 boundary honestly noted: on a machine with only WMF/PowerShell 2.0, `pwsh` 7.2 runs modern syntax and `ConvertTo-Json` fine, but its `Get-CimInstance` still fails (and PowerShell 7 removed `Get-WmiObject`). Interactive GUI terminals use PowerShell 7.2 once installed (`pwsh.exe` is upstream's first choice), while background process-list inspection keeps our `powershell.exe` `Get-WmiObject` fallback. Patch `10-win7/0003` also fixes upstream's uninstall lid-sleep restore mutex script for PowerShell 2.0 (otherwise uninstall stalled for 185 s on lock timeout; now ~2 s).

## Quick start

Requires: git, Node ≥ 22.13 (the tools have no dependencies); building the app needs pnpm 10.33;
compiling the compat kit needs MinGW-w64 or MSVC.

```sh
make sync PROXY=http://127.0.0.1:7890   # fetch the pin in upstream.json
make work                               # throwaway tree: pin + overlay + patches
make check                              # patch contract / overlay rules / series applies / inventories unchanged
make kit                                # build the built-in Win7 compat layer
make kit-smoke                          # run it (forwarding, wait semantics, clocks)
make build-dist                         # run the dist recipe from config/build.json
make gate                               # prove every shipped PE is Win7-clean
make win7-graph DIR=… ENTRY=KimiCodeCommunity.exe # walk the load chain the Win7 loader will walk
make win7-runcheck DIR=work/apps/desktop/dist-app/win-unpacked # start the images we rewrote:
                                        # an import table can resolve on paper and still call the wrong function
make win7-imports DIR=work/node_modules # scan the real native artifacts of the dependency tree
make win7-relink DIR=work/node_modules/electron/dist  # retarget imports a Win7 loader cannot resolve
make build-dist                         # kit → build → package → both gates
make release-notes VERSION=0.2.0        # release body carrying both version numbers
make bump-next                          # try the newest upstream tag without moving the pin
```

The community build shares no state with the official desktop: separate product name, executable,
AppUserModelID, `%APPDATA%` directory, engine home (`~/.kimi-code-community`), URL scheme and
uninstall entry. Nothing is migrated implicitly — copy your provider config once if you want it:

```
copy %USERPROFILE%\.kimi-code\config.toml %USERPROFILE%\.kimi-code-community\config.toml
```

## Layout

| Path | What it is |
| --- | --- |
| `upstream.json` | the pin (repository / tag / commit) — the only input the tools read |
| `patches/` | the only place upstream source is edited; ordered series + metadata contract |
| `overlay/` | files we **add**, mirrored 1:1 into the work tree (`companion/` namespace) |
| `config/` | declarative lists: audit signals, the Win7 API table, build recipes |
| `compat/` | our own Windows 7 fixups + api-set forwarders, generated from real import tables |
| `modules/` | independent adaptation modules (`git-for-windows-win7/`: pin config, `kit-extra.c`, standalone NSIS installer, README) |
| `tools/` | maintainer CLIs, dependency-free Node ESM (`git/{adapt,package,bump-pin}`, `vendor/ucrt`, `ci/git-upstream-gate`, …) |
| `docs/` | architecture, patch policy, sync runbook, decommercialization, Win7 design, ADRs |

Five mechanisms, strongest first — that ordering is the design: feature matrix → whole-module
replacement (build aliases + stubs) → overlay files → line-level patches → binary/dependency layer.

CI: `ci.yml` runs on pushes to `main`, PRs and `workflow_dispatch` (`series` always; `app` full build + gates on `[build-app]` in the commit message, `upstream: pin`, `workflow_dispatch`, or `bump/*` PRs; PRs never write release assets). `upstream-sync.yml` tracks **two upstream release tracks independently** (staggered every-20-min cron `7,27,47 * * * *` UTC to tolerate GitHub schedule drops, `workflow_dispatch` with optional `force=true`, `repository_dispatch`): the latest **stable** tag (`kimi-code-desktop@X.Y.Z`) and the latest **canary pre-release** tag (`kimi-code-desktop@X.Y.Z-canary.*`). Because canary version numbers/timestamps often outrank a newly released official version, tracks are never compared by version number against each other. Each track is built in parallel (`fail-fast: false`) straight from its newest tag via runner-local `upstream sync --ref ... --write` (never pushing pin changes back to `main`) only when that track release is missing/incomplete on our repo, or when not paused by its own last failed `track-<track>` build on an unchanged repo HEAD (new commit on our repo re-arms it). **Release retention**: our GitHub Releases keep **at most two releases — one latest build of upstream's newest stable track and one latest build of upstream's newest pre-release track**. They live at track release tags `win7-<upstreamVersion>` (Stable title `[Stable]`, `prerelease: false`; Canary title `[Canary]`, `prerelease: true`), each containing only the full Kimi installer (with PowerShell 7.2 and the Win7-adapted Git embedded inside it, not attached separately). After build and publish succeed, `release prune --mode tracks` (`tools/release/prune.mjs`, also run by `ci.yml` non-PR publishes and `git-upstream-sync.yml`) removes older same-track releases and legacy non-track `v*` releases, ordering within each track by upstream version/timestamp so a late-finishing older build never evicts the newest upstream build, and leaving git tags untouched, then verifies the result via the API. `git-upstream-sync.yml` runs only when Git for Windows publishes a newer tag (and skips when its last executed build failed on an unchanged repo HEAD). Preview or run retention locally with `DRY_RUN=1 make release-prune` or `make release-prune`.


## Status

**Current release: [v0.2.0](https://github.com/yuunnn-w/kimi-code-win7/releases/tag/v0.2.0)** (supersedes pre-release v0.1.0; GitHub Releases always lists the newest build). The compatibility layer ships inside the installer, so the
user installs one .exe and nothing else; the result is a separate application from the official
desktop — own name, executable, AppUserModelID, `userData`, `~/.kimi-code-community`, URL scheme
and uninstall entry (`docs/adr/0007-community-product-identity.md`).

On the build host the packaged tree passes the static gates (`win7 imports` 0 uncovered,
`win7 depends` 0 failing, `win7 graph` 0 unresolved along both the application image and the
bundled shell), `win7 runcheck`, which starts the images this project rewrites, and `package check`,
which reads the shipped artifact itself — `resources/app.asar` through our own asar reader, plus the
packed renderer — and asserts the UI document, the main entry and the compat DLL are there, the
commercial update feed is not, and the fingerprints of replaced modules did not survive.
`package install-check` goes one step further: it runs the installer silently into a scratch
directory, re-asserts against the tree it produced, and uninstalls. The deliverable is the `.exe`
a user double-clicks, not the directory electron-builder assembled.
`runcheck` cannot see a missing UI: on 2026-12-22 it passed for an installer whose archive held
4463 entries and no HTML, because upstream's packaging script (`dist:prebuilt-renderer`) only packs
a renderer it was given. That gap is why the recipe builds the renderer and why the content gate exists.
The last PE gate caught two defects every static check passed: a module-name string written into live
`.rdata`, and the kit staged only next to the main executable (`docs/win7-compat.md`).

On real Windows 7 SP1 x64 (6.1.7601, no VxKex, zero post-install file edits) the clean installer from this
recipe now works end to end. Measured on the community build:

- Gates on the package: `package-check` 668/668 on both `win-unpacked` and the tree produced by a silent
  `install-check`, `win7 imports` 0 unhandled and 0 UCRT importers, `win7 depends` 254 binaries with 0 failing,
  `win7 graph` 0 unresolved for both `KimiCodeCommunity.exe` and the bundled `bash.exe`, `win7 runcheck` 5/5,
  `check-bundle` 4/4.
- Shell and terminal: `probe.cmd shell` prints `SHELL_OK` (bash `5.3.20(2)` on the unmodified upstream msys2
  runtime `3.6.11-00eb8435`, `MSYS_NT-6.1-7601`) and `ALL_HELPER_TOOLS_OK`; a bash file write/read/delete
  roundtrip passes (`FILE_ROUNDTRIP_OK`). `probe.cmd terminal` reports `TERM_OK` (node-pty runs a real shell
  through winpty, exit 0) and `NATIVE_OK 3/8` (all Windows native addons load in the shipped runtime, exit 0).
  `kit-smoke` passes on Win7. `os.hostname()` returns the host name under `ELECTRON_RUN_AS_NODE=1`.
- GUI default launch (no `--user-data-dir` override, only `--enable-logging`, started in interactive session 1):
  7 `KimiCodeCommunity.exe` processes (main, crashpad, GPU, network utility, 3 renderers) stay alive for 45 s,
  `win7fixups.dll` is loaded in 7/7 processes, and external injector/verifier modules (`kexdll`, `verifier`,
  `kxcryp`) are 0. The main window (`Chrome_WidgetWin_1`, title `Kimi Code`) is `IsWindowVisible=1` and maximized.
  The main log reaches `window-created`, `embedded server listening`, `connected to`, all renderer boot checks
  (`auth.check`, `server.health`, `server.models`, `server.server-meta`, `config.load`, `sessions.*` `ok`) and
  `ui-ready at=+3077ms` on `electron=45.1.0 chrome=156.0.8078.49` — no `0xC0000005`, no renderer crash loop.
- Separation from official desktop: the community build writes only to `~/.kimi-code-community` and
  `%APPDATA%\KimiCodeCommunity` (AppUserModelID `dev.kimi-code-win7.community`). During the test the official
  `Kimi Code.exe` instance (itself running with VxKex on that machine) kept its 7 processes and its main log
  grew by 0 lines (`appendedLines=0`). Both global hotkeys that the official instance already owned were
  logged as `already taken` by the community instance, which kept running normally.

Evidence and boundaries: `reports/manual/win7-verdict.md`,
`reports/manual/win7-hostprobe-2026-12-22T11-33-06Z.md`, `reports/manual/win7-gui-clean-2026-12-22T11-36Z.md`,
`docs/win7-compat.md`, ADR-0005, ADR-0009 and ADR-0010. Honest limits: no model provider/BYOK credentials were
configured for the community profile, so a real LLM conversation turn was not run; in the GUI log `Windows Bash
selected bundled=false source=system` is upstream's `resolveWindowsBashEnv` preferring a working system Git Bash
(the bundled shell is proven separately by `probe.cmd shell`); the kit needs no VxKex and performs no injection.

CI: `ci.yml` runs the patch/kit/import checks on every push/PR here (`series`), and its `app` job builds the
installer with all package gates and publishes it to the release when triggered (`[build-app]`, pin bump, or
manual dispatch). `upstream-sync.yml` tracks the newest **stable** and newest **canary pre-release** upstream tags independently, publishing one Release per track and pruning to keep only those two track releases. Failures pause only the failing track while the repo has no new commits (`tools/ci/upstream-tracks-gate.mjs`).

previous run failed while this repository has no new commits (`tools/ci/upstream-gate.mjs`).

Commercial inventory (`config/edition-surface.json`): **9 `implemented`, 3 `unchanged` (intentionally kept), 0 `declared`**.
Newly closed with L1 aliases (plus patch `00-edition/0005` so hiding the modal never silently logs the user out):
`feedback-survey`, `remote-control`, `business-membership`. Intentionally kept (`unchanged`): `account-oauth`
(account OAuth login stays enabled alongside BYOK, `edition.json` `account.oauth=true`), `managed-catalog` and
`marketplace`. Bundle-level proof comes from `edition check-bundle` (all 12 alias rules must fire) and `package check`
(`config/package-assertions.json` asserts stub markers in `app.asar` and the absence of the replaced dialog class
names in the renderer).

Verified on real Windows 7 SP1 x64 (6.1.7601): default install upgraded pre-existing Inno Git 2.46.2 to `2.56.1.windows.2`
(cleanly removing its old uninstall entry), installed PowerShell 7.2.24 from scratch while system PowerShell stayed 2.0,
and low/high version-compare upgrade/skip worked as specified. Kimi Code on Win7 selected `C:\Program Files\Git\bin\bash.exe`
as its Bash runtime (`Windows Bash selected ...` in the main log). With `http://192.168.0.112:8080/v1` (`qwen3.8-flash-next-iq3_s`)
configured in the isolated community `config.toml`, a real conversation via the embedded server ran a Bash command that
produced `KIMI_WIN7_BASH_FILE_OK` both in the tool result and in an on-disk `bash-proof.txt` file (`reports/manual/win7-llm-sideeffect-verification-2026-12-23.json`).
Remaining honest boundaries: code signing is intentionally out of scope; on a machine whose system UCRT is physically absent
the local deployment path was verified on Win7 with the same NSIS macro (16/16 DLL hashes) rather than by removing system UCRT.

See `docs/architecture.md` for how it fits together and `patches/README.md` for what a patch must
look like. Contributing notes are in `CONTRIBUTING.md`.
