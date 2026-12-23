// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// `make release-notes VERSION=0.2.0` — assemble the release body from data this repo already
// keeps, instead of hand-writing notes that drift away from what shipped. A release of a patch
// project is identified by a pair: our version and the upstream version + commit.
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { exists, fail, log, readJson, readText, resolveRepo } from '../lib/fsx.mjs';
import { shortSha } from '../lib/git.mjs';
import { COMPAT_DIR, DIST_DIR, REPORTS_DIR } from '../lib/paths.mjs';
import path from 'node:path';
import { readActiveSeries, parsePatch } from '../lib/patchset.mjs';
import { readUpstream } from '../lib/upstream.mjs';
import { trackOfUpstreamTag, readTracksConfig } from './tracks.mjs';

export function upstreamVersionOf(pin) {
  return pin.replace(/^kimi-code(-desktop)?@/, '');
}

// Releases carry only the main installer (which already embeds Git and PowerShell 7.2).
export function isMainInstallerName(name, fragment = '') {
  return /^kimi-code-win7-.+-win-x64\.exe$/.test(name) && (!fragment || name.includes(fragment));
}

export async function gather(version, releaseTag = null) {
  const doc = await readUpstream();
  const rootPkg = await readJson(resolveRepo('package.json'));
  const series = await readActiveSeries();
  const patches = [];
  for (const rel of series) {
    const parsed = await parsePatch(rel);
    patches.push({
      rel,
      subject: parsed.subject,
      upstream: parsed.trailers.Upstream ?? 'not-required',
      verified: parsed.trailers.Verified ?? null,
      files: parsed.files,
    });
  }
  const byTopic = {};
  for (const p of patches) byTopic[p.rel.split('/')[0]] = (byTopic[p.rel.split('/')[0]] ?? 0) + 1;

  const drift = (await exists(path.join(REPORTS_DIR, 'patch-drift.json'))) ? await readJson(path.join(REPORTS_DIR, 'patch-drift.json')) : null;
  const kit = (await exists(path.join(COMPAT_DIR, 'out', 'manifest.json'))) ? await readJson(path.join(COMPAT_DIR, 'out', 'manifest.json')) : null;
  const edition = await readJson(resolveRepo('overlay', 'companion', 'edition', 'edition.json'));
  const surfaces = (await readJson(resolveRepo('config', 'edition-surface.json'))).signals;
  const applied = (await exists(resolveRepo('dist', 'edition-applied.json')))
    ? await readJson(resolveRepo('dist', 'edition-applied.json'))
    : null;
  const gates = {
    imports: (await exists(path.join(REPORTS_DIR, 'win7-imports.json'))) ? await readJson(path.join(REPORTS_DIR, 'win7-imports.json')) : null,
    depends: (await exists(path.join(REPORTS_DIR, 'win7-depends.json'))) ? await readJson(path.join(REPORTS_DIR, 'win7-depends.json')) : null,
  };
  const statusFindings = (await exists(path.join(REPORTS_DIR, 'edition-surface.json')))
    ? (await readJson(path.join(REPORTS_DIR, 'edition-surface.json'))).statusFindings ?? []
    : [];

  const verdictPath = resolveRepo('reports', 'manual', 'win7-verdict.md');
  const verdict = (await exists(verdictPath)) ? await readText(verdictPath) : null;
  const artifacts = [];
  const currentUpstreamArtifactFragment = upstreamVersionOf(doc.tracking.pin).replace(/-/g, '.');
  const searchDirs = [DIST_DIR, resolveRepo('work', 'apps', 'desktop', 'dist-app')];
  const seen = new Set();
  for (const base of searchDirs) for (const name of await readdir(base).catch(() => [])) {
    if (!isMainInstallerName(name, currentUpstreamArtifactFragment)) continue;
    if (!seen.has(name)) {
      seen.add(name);
      artifacts.push(path.relative(resolveRepo('.'), path.join(base, name)).replace(/\\/g, '/'));
    }
  }
  const gitCfg = (await exists(resolveRepo('modules', 'git-for-windows-win7', 'config.json')))
    ? await readJson(resolveRepo('modules', 'git-for-windows-win7', 'config.json'))
    : null;
  return {
    version: version ?? rootPkg.version,
    releaseTag: releaseTag ?? `v${version ?? rootPkg.version}`,
    upstream: { repository: doc.repository, tag: doc.tracking.pin, commit: doc.tracking.commit, version: upstreamVersionOf(doc.tracking.pin) },
    git: gitCfg ? { tag: gitCfg.upstream.tag, version: gitCfg.upstream.version } : null,
    appliedEdition: applied ? { id: applied.edition, rules: (applied.substitutions ?? []).map((x) => x.upstreamPath) } : null,
    verdict,
    edition: { id: edition.id, featuresOff: Object.entries(edition.features).filter(([, v]) => v === false).map(([k]) => k) },
    surfaces,
    gates,
    statusFindings,
    patches,
    byTopic,
    drift,
    kit,
    artifacts,
    generatedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  };
}

// Only the current conclusion section belongs in a release body. win7-verdict.md also keeps dated
// measurement history below it, including superseded verdicts ("cannot run", "not yet starting") that
// must never be published as statements about the shipped asset.
export function currentVerdictSection(markdown) {
  const text = String(markdown ?? "").replace(/\r\n/g, "\n");
  const m = /^## 当前结论[^\n]*$/m.exec(text);
  if (!m) throw new Error("win7-verdict.md has no '## 当前结论' section — refusing to embed unverified or stale history");
  const rest = text.slice(m.index);
  const nextH2 = rest.indexOf("\n## ", m[0].length);
  const section = (nextH2 >= 0 ? rest.slice(0, nextH2) : rest).trim();
  return section.replace(/^## 当前结论[^\n]*\n/, "").trim();
}

export function render(data) {
  const lines = [];
  const releaseTag = data.releaseTag || `v${data.version}`;
  const trackId = trackOfUpstreamTag(data.upstream.tag ?? '');
  lines.push(`# kimi-code-win7 ${data.version} — built against Kimi Code Desktop ${data.upstream.version}`);
  lines.push('');
  lines.push(`上游 / Upstream: [\`${data.upstream.tag}\`](${data.upstream.repository}/releases/tag/${encodeURIComponent(data.upstream.tag)}) — commit \`${data.upstream.commit}\`.`);
  lines.push('');
  if (trackId) {
    const label = readTracksConfig().tracks.find((t) => t.id === trackId)?.label ?? trackId;
    lines.push(`Track / 轨道: **${label}** (${trackId === 'canary' ? '跟踪上游最新预发布版本 / tracks newest upstream pre-release' : '跟踪上游最新正式版本 / tracks newest upstream stable release'})`);
    lines.push('');
  }
  // The release body is generated from records kept over time, and a record of one upload is not a
  // statement about today's asset - CI publishes its own build whenever it runs green. So the notes
  // say how to check what is live, instead of asserting a size or hash that will silently go stale.
  lines.push('哪个安装包现在挂在 ' + releaseTag + ' 上：读 `gh api repos/<repo>/releases/tags/' + releaseTag + '` 的 `assets[].size / digest / state`，或跑 `node tools/cli.mjs release upload`（一致时它打印 `already on v… (<size>, state=uploaded)`）。下文按时间记录里出现的字节数与 sha256 是那一次上传的记录，不是对当前状态的断言。');
  lines.push('Which installer is live on ' + releaseTag + ' today: read `gh api repos/<repo>/releases/tags/' + releaseTag + '` (`assets[].size / digest / state`), or run `node tools/cli.mjs release upload`, which reports the match instead of re-uploading. Sizes and hashes quoted later in these notes are records of specific uploads, not claims about the current asset.');
  lines.push('');
  const done = (data.surfaces ?? []).filter((x) => x.status === 'implemented').length;
  const declared = (data.surfaces ?? []).filter((x) => x.status === 'declared').length;
  const kept = (data.surfaces ?? []).filter((x) => x.status === 'unchanged').length;
  lines.push(`社区版方向 + Windows 7 支持：兼容层内置于安装包，不要求安装任何第三方组件。`);
  if (declared === 0) {
    lines.push(`商业面清单已全部接线：${done} 项关闭/屏蔽已生效，${kept} 项为有意保留的通用能力（账号登录、模型目录、插件市场，见下方状态表）。`);
  } else {
    lines.push(`商业面已按清单逐项处理 —— 本版完成 ${done} 项，另有 ${declared} 项已建模、已列入清单但尚未接线（见下方状态表）。`);
  }
  lines.push(`Community-edition direction + Windows 7 support: the compat layer ships inside the installer; nothing else is required.`);
  lines.push(declared === 0
    ? `Commercial surfaces are all wired per the inventory: ${done} closed/hidden in this build, ${kept} intentionally kept general capabilities (account login, model catalog, plugin marketplace — status table below).`
    : `Commercial surfaces are handled per the inventory: ${done} done in this build, ${declared} identified and listed but not yet wired (status table below).`);
  lines.push('');

  lines.push(`## 补丁集 / Patch series (${data.patches.length})`);
  for (const p of data.patches) lines.push(`- \`${p.rel}\` — ${p.subject}  · upstream: ${p.upstream}`);
  lines.push('');
  if (data.appliedEdition?.rules?.length) {
    lines.push('', '构建期证据 / build-time proof: these upstream modules were replaced in a real build (substitution report, verified by `make check-bundle`):');
    for (const r of data.appliedEdition.rules) lines.push(`- ${r}`);
  }
  lines.push(`按主题: ${Object.entries(data.byTopic).map(([k, v]) => `${k} × ${v}`).join(', ')}`);
  if (data.drift) lines.push(`漂移检查 / drift: ${data.drift.exact} exact, ${data.drift.drifted} need 3-way, ${data.conflicts ?? data.drift.conflicts.length} conflicts (against ${shortSha(data.drift.commit)})`);
  lines.push('');

  lines.push('## 捆绑组件 / Bundled components');
  lines.push('- PowerShell 7.2 LTS `7.2.24`（首次默认勾选离线安装，升级时默认沿用上次勾选；已装版本低于嵌入版本时升级，高于或等于则保留；卸载本软件不卸载 PowerShell）。');
  if (data.git) {
    lines.push(`- Git for Windows Win7 适配版 \`${data.git.tag}\`（\`${data.git.version}\`，已内嵌进主安装包，默认勾选安装；已装版本低于嵌入版本时升级，高于或等于则保留；原地升级已注册安装目录（含自定义目录），清理旧目录残留文件并先关闭该目录下的运行进程；卸载本软件不卸载 Git）。`);
  }
  lines.push('- 离线 UCRT：仅当系统无 `ucrtbase.dll` 时把 UCRT DLL 旁加载到目标程序目录（从不写 `System32`）；系统已有 UCRT 时完全不启用。');
  lines.push('');

  lines.push('## 升级 / Upgrading');
  lines.push('To upgrade from a previous community release, simply run the new installer (GUI or `/S`). No manual uninstall is needed: user config, sessions and settings are preserved, and the official `Kimi Code` desktop is never touched. Keep PowerShell 7 / Git if you do not want to change them: both are only upgraded when older than the bundled version, and the app uninstaller never removes them.');
  lines.push('- **直接覆盖安装，无需先卸载**：运行新版安装包（向导或 `/S`）会自动先卸旧社区版再装新版；早期按用户安装（`%LOCALAPPDATA%\\Programs\\KimiCodeCommunity`）的旧版会被自动卸载并迁移到按机器安装目录，不会留下两份安装或双卸载项。');
  lines.push('- **运行中也可升级（已修 Win7 假成功缺陷）**：覆盖安装时若社区版仍在运行，安装器通过 `customCheckAppRunning` 用原生 `tasklist`/`taskkill /F` 只关闭 `KimiCodeCommunity.exe`（绝不动官方 `Kimi Code.exe`）；若极端情况下关不掉，安装器明确以非零退出码 `2` 失败退出，绝不出现「返回 0 却没换文件」的假成功。GUI 升级会先询问是否关闭运行中的应用。');
  lines.push('- **数据完整保留、程序目录干净换新**：`~/.kimi-code-community`（`config.toml`、会话、登录信息）与 `%APPDATA%\\KimiCodeCommunity`（界面设置）都不会被卸载或覆盖删除；程序目录则是先清后装，不会混入上一版的残留文件。合盖电源设置不会在升级过程中被重置。');
  lines.push('- **版本号显示**：「程序和功能」中的 `DisplayVersion` 显示精确上游 tag 版本（如 `' + '`1.8.0-canary...`' + '`）；应用内部 `app.getVersion()` 为对应基础语义版本（如 `1.8.0`），以避免触发上游 canary 分支的 `app.setName(\'Kimi Code Canary\')` 改名、AppUserModelID 多 `.canary` 后缀不一致，以及 PR Preview 从上游下载未经 Win7 适配的安装包。');
  lines.push('- **捆绑组件默认选择记忆**：首次安装 PS 7.2 与 Git 默认勾选；之后升级时复选框默认沿用上次安装时的勾选状态。静默参数：`/KIMI_NO_PS72` / `/KIMI_NO_GIT` 强制跳过，`/KIMI_WITH_PS72` / `/KIMI_WITH_GIT` 强制启用（同时给出时 `NO` 优先）。已装版本高于或等于嵌入版本时始终保留不降级。');
  lines.push('- **不提供应用内自动更新（有意为之）**：上游自动更新源指向官方商业版本，自动更新会把社区版替换成官方版，因此本版关闭了应用内自动更新。请从本仓库 GitHub Releases 下载最新安装包手动覆盖升级；上游 Kimi 或 Git 出新 release 时 CI 会自动构建发布对应新版本。');
  lines.push('');

  lines.push('## 商业面 / Commercial surfaces');
  lines.push('`implemented` = 已有 L1 别名/补丁/开关在真实构建中生效（`check-bundle` 与 `audit` 校验）；`unchanged` = 有意保留的通用能力；`declared` = 尚未接线。');
  for (const sig of data.surfaces ?? []) {
    const mark = { implemented: '已生效', declared: '已声明未接线', unchanged: '保留' }[sig.status] ?? sig.status;
    lines.push(`- **${mark}** · \`${sig.id}\` — ${sig.title} (${sig.decision})`);
  }
  if (data.statusFindings?.length) lines.push('', `状态自检未通过: ${data.statusFindings.join('; ')}`);
  lines.push('');

  if (data.kit) {
    lines.push(`## Windows 7 兼容层 / compat kit (${data.kit.files.length} 文件)`);
    for (const file of data.kit.files) lines.push(`- \`${file.file}\` (${file.kind}${file.exports?.length ? `, ${file.exports.length} symbols` : ''})`);
    lines.push(`目标 / target: Windows ${data.kit.target?.version} ${data.kit.target?.name ?? ''} ${data.kit.target?.arch ?? ''}`.trimEnd());
    lines.push('');
  }

  if (data.artifacts.length) {
    lines.push('## 产物 / Artifacts');
    for (const a of data.artifacts) lines.push(`- \`${a}\``);
  } else {
    lines.push('## 产物 / Artifacts');
    lines.push('- 本次未附带安装包：安装包构建未在该构建主机完成（见 CHANGELOG 的「已知缺失」）。');
    lines.push('- No installer attached to this release: the package build did not complete on the build host (see CHANGELOG “known gaps”).');
  }
  lines.push('');
  if (data.gates?.imports) {
    const g = data.gates.imports;
    lines.push(`构建门禁 / gates: \`win7 imports\` 扫描 ${g.binaries} 个 PE、${g.importsSeen} 条导入 → 需要兼容层补 ${g.needsKit.length}、未覆盖 ${g.unhandled.length}、UCRT 导入者 ${g.ucrtImporters.length}。`);
  }
  if (data.gates?.depends) {
    const d = data.gates.depends;
    lines.push(`\`win7 depends\`（YY.Depends.Analyzer /Target:6.1.7600）检查 ${d.checked} 个二进制 → ${d.failed.length} failing。`);
  }
  lines.push('');
  if (data.verdict) {
    lines.push('## 真机结论 / Measured on real Windows 7 hardware');
    lines.push(currentVerdictSection(data.verdict));
    lines.push('');
    lines.push('（按时间的历次测量记录与已撤回的中间判断保存在仓库 `reports/manual/win7-verdict.md` 与 `reports/manual/win7-hostprobe-*.md`，不在本正文重复，以免已被推翻的旧结论与当前已验证事实混淆。）');
    lines.push('');
  } else {
    lines.push('## 尚未验证 / Not yet verified');
    lines.push('- 未在真实 Windows 7 SP1 x64 上运行过（判定与后备路径：docs/adr/0004-electron-floor-ladder.md）。');
    lines.push('- Not yet run on real Windows 7 hardware (see docs/adr/0004-electron-floor-ladder.md).');
    lines.push('');
  }
  lines.push('许可 / License: **MITNC-1.0 (MIT + NO CLAUDE)** — 对本仓库的产物排除 Anthropic, PBC 及其关联方、人员、爬虫与训练/评测管线的使用权；上游代码仍按它自己的 MIT 许可 — 见 `LICENSE`。');
  lines.push('');
  lines.push('Generated by `tools/release/prepare.mjs`; the numbers above come from `upstream.json`, `patches/`, `reports/` and `compat/out/manifest.json`.');
  return `${lines.join('\n')}\n`;
}

export async function run(argv) {
  const data = await gather(argv['--version'], argv['--tag'] ?? null);
  if (data.patches.length === 0) fail('the series is empty — nothing to release');
  await mkdir(DIST_DIR, { recursive: true });
  const notes = render(data);
  const notesFile = path.join(DIST_DIR, 'release-notes.md');
  await writeFile(notesFile, notes, 'utf8');
  await writeFile(path.join(DIST_DIR, 'release-meta.json'), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  log(`release notes: dist/release-notes.md (${data.patches.length} patches, upstream ${data.upstream.version})`);
  const assets = data.artifacts.map((a) => `"${resolveRepo(a)}"`).join(' ');
  log('');
  log(`gh release create ${data.releaseTag} --target=$(git rev-parse HEAD) ${assets || '/* no binaries */'} --title "v${data.version} (Kimi Code Desktop ${data.upstream.version})" --notes-file dist/release-notes.md`);
  return { ok: true, data, notesFile };
}
