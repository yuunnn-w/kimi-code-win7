# kimi-code-win7

[中文](README.zh-CN.md)

A **patch project** for [MoonshotAI/kimi-code](https://github.com/MoonshotAI/kimi-code): it turns
upstream's Kimi Code Desktop into a **community edition** (no commercial surfaces — account, plans,
quota, upgrade prompts, feedback upload, product telemetry, auto-update) that runs on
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

Pinned upstream: `kimi-code-desktop@1.8.0-canary.20261221034113-9d2c7ea`.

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
make release-notes VERSION=0.1.0        # release body carrying both version numbers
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
| `tools/` | maintainer CLIs, dependency-free Node ESM |
| `docs/` | architecture, patch policy, sync runbook, decommercialization, Win7 design, ADRs |

Five mechanisms, strongest first — that ordering is the design: feature matrix → whole-module
replacement (build aliases + stubs) → overlay files → line-level patches → binary/dependency layer.

CI: `ci.yml` runs on our own pushes/PRs; `upstream-sync.yml` runs only when upstream publishes a
newer release, and skips when the previous run failed and this repo has no new commits since
(`tools/ci/upstream-gate.mjs`).

## Status

**v0.1.0 is published (pre-release).** The compatibility layer ships inside the installer, so the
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

On real Windows 7 SP1 x64 we have measured: the NSIS installer installs silently; the compat layer
works there (an api-set forwarder resolves by path, and the address-wait and monotonic-clock
semantics are correct); the bundled shell’s helper binaries run. `bash.exe` itself did not — it
asks for three Win8+ primitives, and that gap is now closed inside the shipped binary rather than
by downgrading the runtime (`docs/adr/0005-bundled-shell-floor.md`). The application crashed on
that hardware with an access violation in a build whose import tables had been moved, which cannot
be read as an Electron verdict; re-measuring it is the next step
(`docs/adr/0004-electron-floor-ladder.md`, `reports/manual/win7-verdict.md`).

CI: `ci.yml` runs the full checks on every push/PR here. `upstream-sync.yml` runs only when upstream
published a newer release, and skips when the previous run failed while this repository has no new
commits (`tools/ci/upstream-gate.mjs`).

Verified (commands and numbers in `CHANGELOG.md`): the whole pipeline end to end; three-state drift
classification with 0 conflicts against three different upstream tags, including one months older;
the compat kit compiling, self-checking and passing a runtime smoke test, with forwarders generated
from real import tables (including a DLL Windows 7 does not have at all) and in-place import
retargeting; the edition mechanism with export-surface checks and build-time proof that each alias
rule actually fired; inventories where any "implemented" claim must carry evidence.

Open, by impact: the real-machine re-test of the bundled shell, of the application and of its UI (the
three things no build-host gate can settle — and the app must be re-tested with a build that actually
contains the renderer); wiring the remaining commercial surfaces — `account-oauth`, `business-membership`,
`feedback-survey`, `remote-control`, each with its measured landing points in
`docs/decommercialization.md` — they are recorded as declared, not done
(`plan-usage-quota`, `upgrade-prompts`, `commercial-branding`, `auto-update-channel` and `telemetry`
are implemented and carry evidence); and code signing.

Known build-host issue: rebuilding `node-pty` with a VS 18 preview fails with MSB8040
(Spectre-mitigated libraries); upstream's postinstall falls back to its shipped prebuild, and
terminal behaviour on real Windows 7 still needs its own verification.

See `docs/architecture.md` for how it fits together and `patches/README.md` for what a patch must
look like. Contributing notes are in `CONTRIBUTING.md`.
